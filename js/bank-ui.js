// Telas e ações de Bancos e integrações: Open Finance (Pluggy), importação de extrato OFX/CSV, chave do Google Sheets e fila de revisão.
import * as db from './db.js';
import { esc, brl, dBR, modal, toast, confirmBox } from './ui.js';
import { buildImport, parseOFX, parseCSV, uncatCategories, normDesc, sha256hex, UNCAT } from './bankmap.js';
import { todayISO } from './engine.js';

// ------------------------------------------------------------------ histórico da planilha antiga
/** importa lançamentos anteriores à data de início do controle + recorrentes, sem duplicar */
export async function importHistorico(data) {
  if (data?.tipo !== 'financas-historico') throw new Error('não é um arquivo de histórico.');
  const s = db.snapshot();
  const ini = s.settings?.dataInicio || '9999-12-31', hoje = todayISO();
  const ids = db.allIds('tx');
  const all = data.lancamentos || [];
  const tx = all.filter((t) => t.pag < ini && t.pag <= hoje && !ids.has(t.id));
  const depois = all.filter((t) => t.pag >= ini).length, ja = all.filter((t) => ids.has(t.id)).length;
  const recs = (data.recorrentes || []).filter((r) => !s.recurring.some((x) => (x.nome || '').trim().toLowerCase() === r.nome.toLowerCase()));
  const key = (c) => `${c.nome}|${c.tipo}|${c.origem}`;
  const have = new Set(s.category.map(key));
  const cats = [...(data.categorias || [])];
  for (const t of [...tx, ...recs]) {
    const c = { nome: t.cat, tipo: t.tipo, origem: t.origem || 'Pessoal' };
    if (c.nome && !cats.some((x) => key(x) === key(c))) cats.push(c);
  }
  const newCats = cats.filter((c) => !have.has(key(c)));
  const sum = (tipo) => tx.filter((t) => t.tipo === tipo).reduce((a, t) => a + t.real, 0);
  const meses = [...new Set(tx.map((t) => t.pag.slice(0, 7)))].sort();
  modal('Importar histórico da planilha antiga', `
    <p><b>${tx.length}</b> lançamento(s)${meses.length ? ` de ${dBR(meses[0] + '-01').slice(3)} a ${dBR(meses[meses.length - 1] + '-01').slice(3)}` : ''} — entradas ${brl(sum('Receita'))}, saídas ${brl(sum('Despesa'))}.</p>
    ${depois ? `<p class="mut small">${depois} lançamento(s) ficam de fora porque são a partir de ${dBR(ini)}, quando o app (e os bancos) já controlam tudo.</p>` : ''}
    ${ja ? `<p class="mut small">${ja} já tinham sido importados antes.</p>` : ''}
    <label class="chk"><input type="checkbox" name="rec" ${recs.length ? 'checked' : 'disabled'}> Criar ${recs.length} conta(s) recorrente(s) para a previsão: ${esc(recs.map((r) => r.nome).join(', ') || 'nenhuma nova')}</label>
    ${newCats.length ? `<p class="mut small">Categorias novas: ${esc(newCats.map((c) => c.nome).join(', '))}.</p>` : ''}
    <p class="note">Os lançamentos entram como pagos/recebidos, sem conta vinculada (não alteram o saldo das suas contas no app) e aparecem nas abas por ano da planilha.</p>`, {
    submitLabel: 'Importar',
    onSubmit: (f) => {
      if (!tx.length && !(f.rec.checked && recs.length)) return;
      if (newCats.length) db.putMany('category', newCats.map((c) => ({ ...c })));
      if (tx.length) db.putMany('tx', tx);
      if (f.rec.checked && recs.length) db.putMany('recurring', recs);
      toast(`Histórico importado: ${tx.length} lançamento(s)${f.rec.checked ? `, ${recs.length} recorrente(s)` : ''}.`, 'ok');
    },
  });
}

const LS_BANK = 'fin:lastBankSync';
const errMsg = (e) => e?.message || String(e);

export async function ensureUncat() {
  const have = db.allIds('category');
  const add = (await uncatCategories()).filter((c) => !have.has(c.id));
  if (add.length) db.putMany('category', add);
}

// ------------------------------------------------------------------ fila de revisão
export async function reviewAll() {
  const s = db.snapshot();
  const tx = s.tx.filter((t) => t.revisar), ins = s.installment.filter((p) => p.revisar);
  const unc = tx.filter((t) => t.cat === UNCAT).length + ins.filter((p) => p.cat === UNCAT).length;
  if (!tx.length && !ins.length) return;
  if (!(await confirmBox(`Marcar ${tx.length + ins.length} lançamento(s) como revisados?${unc ? ` ${unc} continuam na categoria "${UNCAT}".` : ''}`))) return;
  if (tx.length) db.putMany('tx', tx.map((t) => ({ ...t, revisar: false })));
  if (ins.length) db.putMany('installment', ins.map((p) => ({ ...p, revisar: false })));
  toast('Fila de revisão limpa.', 'ok');
}
/** depois de revisar um lançamento importado, oferece aplicar a mesma classificação aos parecidos ainda na fila */
export async function applySimilar(saved) {
  const k = normDesc(saved.descBanco || saved.desc); if (!k) return;
  const same = db.snapshot().tx.filter((t) => t.revisar && t.id !== saved.id && normDesc(t.descBanco || t.desc) === k && (t.lado || 'out') === (saved.lado || 'out'));
  if (!same.length) return;
  if (!(await confirmBox(`Aplicar "${saved.cat}" (${saved.tipo}, ${saved.origem}) a mais ${same.length} lançamento(s) parecido(s) na fila de revisão?`))) return;
  const renamed = saved.descBanco && saved.desc !== saved.descBanco;
  db.putMany('tx', same.map((t) => ({ ...t, tipo: saved.tipo, cat: saved.cat, sub: saved.sub ?? null, origem: saved.origem, classe: saved.classe, recor: saved.recor,
    cli: saved.cli ?? null, desc: renamed ? saved.desc : t.desc, status: saved.tipo === 'Receita' ? 'Recebido' : 'Pago',
    ...(saved.tipo === 'Transferência' ? { conta: saved.conta, dest: saved.dest } : { dest: null }), revisar: false })));
  toast(`${same.length} lançamento(s) classificados.`, 'ok');
}

// ------------------------------------------------------------------ Open Finance (Pluggy)
export async function bankSync({ silent = false } = {}) {
  if (!db.snapshot().banklink.length) return;
  try {
    if (!silent) toast('Buscando transações nos bancos…');
    const r = await db.invoke('sync');
    localStorage.setItem(LS_BANK, String(Date.now()));
    await db.sync();
    const n = (r.novos || 0) + (r.parcelados || 0);
    if (r.erros?.length) toast(`Atenção: ${r.erros[0]}`, 'err');
    else if (n || !silent) toast(n ? `${n} transação(ões) nova(s) para revisar.` : 'Nenhuma transação nova.', 'ok');
  } catch (e) { if (!silent) toast(errMsg(e), 'err'); }
}
/** ao abrir o app: busca nos bancos se a última busca foi há mais de 6 horas */
export function autoBankSync() {
  const last = +localStorage.getItem(LS_BANK) || 0;
  if (Date.now() - last > 6 * 3600e3 && db.state.mode === 'cloud' && db.state.user && db.snapshot().banklink.length) bankSync({ silent: true });
}
export async function bankPing() {
  try {
    const r = await db.invoke('ping');
    const miss = [!r.pluggy && 'PLUGGY_CLIENT_ID / PLUGGY_CLIENT_SECRET', !r.cron && 'CRON_SECRET (só para a busca automática sem abrir o app)'].filter(Boolean);
    modal('Teste da configuração', `<p class="pos">✓ A função <b>financas</b> está no ar e reconheceu seu login.</p>
      ${miss.length ? `<p class="neg">Faltam os secrets: ${miss.map(esc).join(', ')}.</p>` : '<p class="pos">✓ Credenciais da Pluggy e agendamento configurados.</p>'}`);
  } catch (e) { modal('Teste da configuração', `<p class="neg">${esc(errMsg(e))}</p>`); }
}

export function bankForm(link = null) {
  const L = link ? JSON.parse(JSON.stringify(link)) : { nome: '', itemId: '', origem: 'Pessoal', contas: {} };
  let accounts = null;
  const m = modal(link ? 'Editar conexão bancária' : 'Nova conexão bancária', `<div class="grid-form one">
      <label class="fld"><span>Nome da conexão</span><input name="nome" value="${esc(L.nome)}" placeholder="ex.: Nubank, Itaú PJ" required></label>
      <label class="fld"><span>Item ID</span><input name="itemId" value="${esc(L.itemId)}" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" required>
        <small>No painel da Pluggy: Aplicações → sua aplicação → Demo → Itens conectados (um por banco).</small></label>
      <label class="fld"><span>Origem das contas criadas a partir daqui</span><select name="origem">${['Pessoal', 'Empresarial'].map((o) => `<option ${o === L.origem ? 'selected' : ''}>${o}</option>`).join('')}</select></label>
      <button type="button" class="btn" data-x="load">Buscar contas desta conexão</button>
      <div data-x="map">${link ? '<p class="mut small">Clique em “Buscar contas” para rever o vínculo das contas.</p>' : ''}</div></div>`, {
    extraButtons: link ? '<button type="button" class="btn danger ghost" data-x="del">Excluir conexão</button>' : '',
    onSubmit: async (f) => {
      const nome = f.nome.value.trim(), itemId = f.itemId.value.trim(), origem = f.origem.value;
      if (!nome || !itemId) throw new Error('Preencha nome e Item ID.');
      let contas = L.contas || {};
      if (accounts) {
        contas = {};
        const s = db.snapshot();
        for (const a of accounts) {
          const v = f[`m_${a.id}`]?.value || '';
          if (v === '__new') {
            const isCard = a.type === 'CREDIT';
            let nm = `${a.name}${a.number ? ' ' + String(a.number).slice(-4) : ''}`.trim();
            if ([...s.account, ...s.card].some((x) => x.nome === nm)) nm += ` (${nome})`;
            if (isCard) db.put('card', { nome: nm, origem, limite: a.limit ?? null, fechamento: a.closeDay || 1, vencimento: a.dueDay || 10, faturaInicial: 0 });
            else db.put('account', { nome: nm, origem, tipo: /SAVINGS|INVEST/i.test(a.subtype || '') ? 'Reserva' : 'Conta corrente', saldoInicial: 0 });
            contas[a.id] = nm;
          } else contas[a.id] = v;
        }
      }
      if (!Object.values(contas).some(Boolean)) throw new Error('Vincule pelo menos uma conta (clique em “Buscar contas”).');
      db.put('banklink', { ...L, nome, itemId, origem, contas, id: link?.id });
      toast('Conexão salva.', 'ok');
      const novas = accounts && accounts.some((a) => f[`m_${a.id}`]?.value === '__new');
      setTimeout(async () => {
        if (novas) toast('Contas criadas com saldo inicial 0 — ajuste o saldo na data de início em Ajustes → Contas.');
        if (await confirmBox('Buscar as transações desta conexão agora?')) bankSync();
      }, 400);
    },
  });
  const f = m.el.querySelector('form');
  m.el.querySelector('[data-x="del"]')?.addEventListener('click', async () => {
    if (await confirmBox('Excluir esta conexão? Os lançamentos já importados continuam no app.')) { db.remove('banklink', link.id); m.close(); toast('Conexão excluída.'); }
  });
  m.el.querySelector('[data-x="load"]').addEventListener('click', async (e) => {
    const box = m.el.querySelector('[data-x="map"]'), btn = e.currentTarget;
    btn.disabled = true; box.innerHTML = '<p class="mut">Consultando a Pluggy…</p>';
    try {
      const r = await db.invoke('accounts', { itemId: f.itemId.value.trim() });
      accounts = r.accounts || [];
      const s = db.snapshot();
      const it = r.item;
      const warn = it && it.status && it.status !== 'UPDATED' ? `<p class="neg small">Status da conexão na Pluggy: ${esc(it.status)}. Se for erro de login/consentimento, refaça a conexão no Meu Pluggy.</p>` : '';
      box.innerHTML = `${it ? `<p class="mut small">${esc(it.connector || 'Conexão')} · atualizada em ${it.lastUpdatedAt ? dBR(it.lastUpdatedAt.slice(0, 10)) : '—'}${it.consentExpiresAt ? ` · autorização válida até ${dBR(it.consentExpiresAt.slice(0, 10))}` : ''}</p>` : ''}${warn}
        ${accounts.length ? accounts.map((a) => {
          const isCard = a.type === 'CREDIT', cur = L.contas?.[a.id];
          const opts = isCard ? s.card.map((c) => c.nome) : s.account.map((x) => x.nome);
          return `<div class="map-row"><div><b>${esc(a.name)}</b><small>${isCard ? 'Cartão de crédito' : 'Conta'}${a.number ? ' · final ' + esc(String(a.number).slice(-4)) : ''}${a.balance != null ? ' · ' + (isCard ? 'fatura ' : 'saldo ') + brl(a.balance) : ''}</small></div>
            <select name="m_${a.id}"><option value="">Não importar</option>${opts.map((o) => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}<option value="__new" ${!cur && !opts.length ? 'selected' : ''}>+ Criar ${isCard ? 'cartão' : 'conta'} no app</option></select></div>`;
        }).join('') : '<p class="neg">Nenhuma conta encontrada nesta conexão.</p>'}
        <p class="note">Escolha em qual conta/cartão do app cada conta do banco deve cair.</p>`;
    } catch (err) { accounts = null; box.innerHTML = `<p class="neg">${esc(errMsg(err))}</p>`; }
    btn.disabled = false;
  });
}

// ------------------------------------------------------------------ extrato OFX / CSV
async function readText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}
export async function importStatement(file, targetName) {
  const s = db.snapshot();
  const card = s.card.find((c) => c.nome === targetName), acc = s.account.find((a) => a.nome === targetName);
  if (!card && !acc) return toast('Escolha a conta do extrato.', 'err');
  const target = { nome: targetName, kind: card ? 'card' : 'account', origem: (card || acc).origem || 'Pessoal' };
  let raws;
  try {
    const text = await readText(file);
    raws = /<OFX>|OFXHEADER/i.test(text) ? parseOFX(text) : parseCSV(text, `csv:${targetName}`);
  } catch (e) { return toast(errMsg(e), 'err'); }
  if (!raws.length) return toast('Não encontrei transações neste arquivo.', 'err');
  const cardForPayments = target.kind === 'account' ? (s.card.find((c) => c.contaPagamento === targetName)?.nome || '') : '';
  const build = (invert) => buildImport(raws, { target, fonte: 'Extrato', existingIds: new Set([...db.allIds('tx'), ...db.allIds('installment')]), existingTx: [...s.tx], cardForPayments, invert });
  let invert = false, r = await build(false);
  const body = () => {
    const desp = r.tx.filter((t) => t.tipo === 'Despesa').reduce((a, t) => a + t.prev, 0), rec = r.tx.filter((t) => t.tipo === 'Receita').reduce((a, t) => a + t.prev, 0);
    const sk = r.skipped;
    return `<p><b>${r.tx.length}</b> lançamento(s) novo(s)${r.installment.length ? ` e <b>${r.installment.length}</b> compra(s) parcelada(s)` : ''} para <b>${esc(targetName)}</b>.</p>
      <p class="mut small">Despesas ${brl(desp)} · Receitas ${brl(rec)}${sk.existing ? ` · ${sk.existing} já importado(s)` : ''}${sk.dup ? ` · ${sk.dup} já lançado(s) à mão` : ''}${sk.pay ? ` · ${sk.pay} pagamento(s) de fatura ignorado(s)` : ''}</p>
      <div class="tw prev-t"><table><thead><tr><th>Data</th><th>Descrição</th><th>Tipo</th><th>Categoria</th><th class="num">Valor</th></tr></thead><tbody>
      ${[...r.tx.map((t) => [t.pag, t.desc, t.tipo, t.cat, t.prev]), ...r.installment.map((p) => [p.data, `${p.desc} (${p.n}x)`, 'Parcelada', p.cat, p.total])].slice(0, 30)
        .map(([d, de, ti, c, v]) => `<tr><td>${dBR(d)}</td><td>${esc(de)}</td><td>${esc(ti)}</td><td>${esc(c)}</td><td class="num ${ti === 'Receita' ? 'pos' : ''}">${brl(v)}</td></tr>`).join('')}</tbody></table></div>
      <label class="chk"><input type="checkbox" data-x="inv" ${invert ? 'checked' : ''}> As despesas aparecem como receitas? Inverter sinais</label>`;
  };
  const m = modal('Importar extrato', body(), {
    submitLabel: 'Importar',
    onSubmit: async () => {
      if (!r.tx.length && !r.installment.length) return;
      if (r.usesUncat) await ensureUncat();
      if (r.tx.length) db.putMany('tx', r.tx);
      if (r.installment.length) db.putMany('installment', r.installment);
      toast(`${r.tx.length + r.installment.length} lançamento(s) importado(s). Revise as categorias.`, 'ok');
      location.hash = '#/lancamentos?f=revisar';
    },
  });
  const bind = () => m.el.querySelector('[data-x="inv"]').addEventListener('change', async (e) => {
    invert = e.target.checked; r = await build(invert); m.el.querySelector('.modal-b').innerHTML = body(); bind();
  });
  bind();
}

// ------------------------------------------------------------------ Google Sheets
export async function sheetToken() {
  const old = db.snapshot().exporttoken[0];
  if (old && !(await confirmBox('Gerar uma nova chave? A planilha vai precisar da chave nova (a antiga para de funcionar).'))) return;
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = 'fin_' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  db.put('exporttoken', { id: 'sheet-token', hash: await sha256hex(token), criado: new Date().toISOString() });
  modal('Chave da planilha', `<p>Copie e cole no script da planilha (menu <b>Finanças → Configurar</b>). Ela aparece <b>só agora</b>; se perder, gere outra.</p>
    <p class="mut small">Endereço da função</p><div class="secret">${esc(db.functionsUrl())}</div>
    <p class="mut small">Chave</p><div class="secret">${esc(token)}</div>
    <div class="btns"><button type="button" class="btn" data-x="cp">Copiar chave</button></div>
    <p class="note">Quem tiver esta chave consegue ler seus dados financeiros. Guarde-a só no script da planilha.</p>`, {
    onMount: (el) => el.querySelector('[data-x="cp"]').onclick = () => navigator.clipboard.writeText(token).then(() => toast('Chave copiada.', 'ok')),
  });
}
export async function sheetRevoke() {
  if (await confirmBox('Revogar a chave? A planilha para de receber atualizações até você gerar outra.')) { db.remove('exporttoken', 'sheet-token'); toast('Chave revogada.'); }
}

// ------------------------------------------------------------------ agendamento (busca nos bancos com o app fechado)
export function cronSetup() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const secret = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, '').slice(0, 24);
  const sql = `-- Busca nos bancos às 6h, 12h e 18h (horário de Brasília), mesmo com o app fechado.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'financas-bancos';
select cron.schedule('financas-bancos', '0 9,15,21 * * *', $job$
  select net.http_post(
    url := '${db.functionsUrl()}',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "${secret}"}'::jsonb,
    body := '{"action": "cron"}'::jsonb,
    timeout_milliseconds := 120000);
$job$);`;
  modal('Busca automática nos bancos', `<p>Opcional: o app já busca sozinho sempre que você o abre (se passaram 6 horas). Com o agendamento, a busca acontece 3 vezes ao dia mesmo com o app fechado — e a planilha também fica em dia.</p>
    <p><b>1.</b> No Supabase, em <b>Edge Functions → Secrets</b>, crie o secret <code>CRON_SECRET</code> com este valor:</p><div class="secret">${esc(secret)}</div>
    <p><b>2.</b> Em <b>SQL Editor → New query</b>, cole e rode:</p><div class="secret" style="white-space:pre-wrap">${esc(sql)}</div>
    <div class="btns"><button type="button" class="btn" data-x="c1">Copiar valor do secret</button><button type="button" class="btn" data-x="c2">Copiar SQL</button></div>
    <p class="note">Se rodar este passo de novo, um valor novo é gerado — atualize o secret também.</p>`, {
    onMount: (el) => {
      el.querySelector('[data-x="c1"]').onclick = () => navigator.clipboard.writeText(secret).then(() => toast('Copiado.', 'ok'));
      el.querySelector('[data-x="c2"]').onclick = () => navigator.clipboard.writeText(sql).then(() => toast('SQL copiado.', 'ok'));
    },
  });
}
