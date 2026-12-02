import * as db from './db.js';
import { compute, todayISO, mi, isOpen } from './engine.js';
import * as V from './views.js';
import { SCHEMA, TITLE } from './schema.js';
import { esc, modal, formHtml, readForm, bindDynamic, toast, confirmBox, MESES } from './ui.js';
import * as B from './bank-ui.js';

const ICON = {
  painel: 'M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z',
  lancamentos: 'M4 6h16M4 12h16M4 18h10',
  pessoal: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0',
  empresa: 'M3 21V7l9-4 9 4v14M9 21v-6h6v6',
  projetos: 'M4 4h16v16H4zM4 9h16M9 4v16',
  projecao: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  recorrentes: 'M4 12a8 8 0 0 1 14-5l2-2v6h-6l2-2a5 5 0 1 0 1 6',
  cartoes: 'M2 6h20v12H2zM2 10h20',
  contas: 'M3 10h18L12 4zM5 10v8M9 10v8M15 10v8M19 10v8M3 20h18',
  metas: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  fechamento: 'M5 3h14v18l-7-4-7 4z',
  anual: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  ajustes: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 1-2-2V4h-4v2L9 8 7 7 5 11l2 1v0l-2 1 2 4 2-1 2 2v2h4v-2l2-2 2 1 2-4z',
  ajuda: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h.01',
};
const ROUTES = [
  ['painel', 'Painel', V.painel], ['lancamentos', 'Lançamentos', V.lancamentos], ['pessoal', 'Pessoal', V.pessoal],
  ['empresa', 'Empresa', V.empresa], ['projetos', 'Projetos', V.projetos], ['projecao', 'Projeção', V.projecao],
  ['recorrentes', 'Recorrentes', V.recorrentes], ['cartoes', 'Cartões e parcelas', V.cartoes], ['contas', 'Contas e patrimônio', V.contas],
  ['metas', 'Metas', V.metas], ['fechamento', 'Fechamento mensal', V.fechamento], ['anual', 'Resumo anual', V.anual],
  ['ajustes', 'Ajustes', V.ajustes], ['ajuda', 'Comece aqui', V.ajuda],
];
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;

let ui = JSON.parse(localStorage.getItem('fin:ui') || '{}');
const saveUi = () => localStorage.setItem('fin:ui', JSON.stringify(ui));
let model = null, dirty = true;
db.onChange(() => { dirty = true; render(); });

function getModel() {
  if (dirty || !model) {
    const D = db.snapshot();
    D.settings = D.settings || defaultSettings();
    model = { D, M: compute(D) };
    dirty = false;
  }
  return model;
}
function defaultSettings() {
  return { id: 'settings', dataInicio: todayISO().slice(0, 8) + '01', aliquota: 0.06, saldoMin: 5000, mesesReserva: 6, alertaCartao: 0.8, alertaOrc: 0.9, mesesHist: 3,
    premissas: { pot: [0, 1, 1.3], ajr: [-0.1, 0, 0.05], ajf: [0.05, 0, -0.03], fv: [1.15, 1, 0.9] }, invPlan: {} };
}
const settings = () => ({ ...defaultSettings(), ...(db.snapshot().settings || {}) });
const saveSettings = (patch) => db.put('settings', { ...settings(), ...patch, id: 'settings' });

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, qs] = h.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  return { name: ROUTES.some((r) => r[0] === name) ? name : 'painel', query };
}

// ------------------------------------------------------------------ render
const app = document.getElementById('app');
function render() {
  const hasData = Object.keys(db.snapshot()).some((k) => k !== 'settings' && db.snapshot()[k]?.length);
  if (db.state.mode === 'none' && !hasData) return renderWelcome();
  if (db.state.mode === 'cloud' && !db.state.user) return renderLogin();
  const { D, M } = getModel();
  if (ui.m === undefined || ui._cur !== M.cur) { ui.m = M.cur; ui._cur = M.cur; }
  ui.v ||= 'C';
  const r = route();
  const [, title, view] = ROUTES.find((x) => x[0] === r.name);
  const nav = ROUTES.map(([k, t]) => `<a href="#/${k}" class="${k === r.name ? 'on' : ''}">${svg(k)}<span>${t}</span></a>`).join('');
  const st = db.state;
  const sync = st.mode === 'local' ? ['gray', 'Modo local'] : !st.online ? ['amber', 'Offline'] : st.lastError ? ['red', 'Erro de sincronização'] : st.pending() ? ['amber', 'Enviando…'] : ['green', 'Sincronizado'];
  const scrollY = window.scrollY;
  const focusSel = document.activeElement?.dataset?.setui === 'lq' ? document.activeElement.selectionStart : null;
  let body;
  try { body = view({ M, D, ui, query: r.query }); } catch (e) { console.error(e); body = `<p class="neg">Erro ao montar a tela: ${esc(e.message)}</p>`; }
  app.innerHTML = `
  <aside class="side ${ui.menu ? 'open' : ''}"><div class="brand"><span class="logo">◐</span><div><b>Finanças</b><small>Pessoal + Empresa</small></div></div><nav>${nav}</nav>
    <div class="sync"><i class="dot ${sync[0]}"></i>${sync[1]}${st.user ? `<small>${esc(st.user.email)}</small>` : ''}</div></aside>
  <div class="scrim" data-act="menu"></div>
  <main><header class="top"><button class="icon only-m" data-act="menu" aria-label="Menu">☰</button><h1>${title}</h1><span class="sp"></span><span class="sync-m"><i class="dot ${sync[0]}" title="${sync[1]}"></i></span><button class="btn primary add-d" data-act="new" data-kind="tx">+ Lançamento</button></header>
  <div class="content">${body}</div></main>
  <nav class="tabbar">${['painel', 'lancamentos'].map((k) => `<a href="#/${k}" class="${k === r.name ? 'on' : ''}">${svg(k)}<span>${k === 'painel' ? 'Painel' : 'Lançar'}</span></a>`).join('')}
    <button class="fab" data-act="new" data-kind="tx" aria-label="Novo lançamento">+</button>
    <a href="#/projecao" class="${r.name === 'projecao' ? 'on' : ''}">${svg('projecao')}<span>Projeção</span></a><button data-act="menu" class="${ui.menu ? 'on' : ''}">${svg('ajustes')}<span>Mais</span></button></nav>`;
  if (focusSel !== null) { const el = app.querySelector('[data-setui="lq"]'); el.focus(); el.setSelectionRange(focusSel, focusSel); }
  window.scrollTo(0, scrollY);
  if (r.query.novo) { history.replaceState(null, '', '#/lancamentos'); openForm('tx'); }
}

function renderWelcome() {
  app.innerHTML = `<div class="welcome"><div class="wcard"><span class="logo big">◐</span><h1>Finanças Pessoal + Empresa</h1>
    <p>Controle de receitas, despesas, projetos e projeções — no computador e no celular, com os dados sincronizados no seu Supabase.</p>
    <form id="sbform" class="grid-form one">
      <label class="fld"><span>URL do projeto Supabase</span><input name="url" placeholder="https://xxxx.supabase.co" required></label>
      <label class="fld"><span>Chave pública (Publishable key)</span><input name="key" placeholder="sb_publishable_…" required></label>
      <button class="btn primary wide">Conectar</button></form>
    <p class="mut small">Veja o passo a passo em <b>SUPABASE.md</b> (≈5 minutos).</p>
    <div class="or"><span>ou</span></div>
    <button class="btn ghost wide" data-act="trylocal">Experimentar com dados de exemplo (só neste navegador)</button></div></div>`;
  app.querySelector('#sbform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const url = f.url.value.trim().replace(/\/$/, ''), key = f.key.value.trim();
    db.setCfg({ url, key }); await db.initBackend(); render();
  });
}
function renderLogin() {
  app.innerHTML = `<div class="welcome"><div class="wcard"><span class="logo big">◐</span><h1>Entrar</h1>
    ${db.state.lastError ? `<p class="neg small">${esc(db.state.lastError)}</p>` : ''}
    <form id="login" class="grid-form one">
      <label class="fld"><span>E-mail</span><input name="email" type="email" autocomplete="email" required></label>
      <label class="fld"><span>Senha</span><input name="pw" type="password" autocomplete="current-password" minlength="6" required></label>
      <button class="btn primary wide" name="in">Entrar</button>
      <button class="btn ghost wide" type="button" data-act="signup">Criar conta</button></form>
    <p class="mut small"><a href="#" data-act="setup">Trocar projeto Supabase</a></p></div></div>`;
  const f = app.querySelector('#login');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await db.signIn(f.email.value.trim(), f.pw.value); await afterLogin(); } catch (err) { toast(traduz(err.message), 'err'); }
  });
}
const traduz = (m) => ({ 'Invalid login credentials': 'E-mail ou senha incorretos.', 'Email not confirmed': 'Confirme o e-mail pelo link que enviamos e tente de novo.', 'User already registered': 'Este e-mail já tem conta. Use Entrar.',
  'Failed to fetch': 'Não foi possível falar com o Supabase. Confira a URL do projeto e a internet.' }[m] || m);
async function afterLogin() {
  await db.sync();
  const s = db.snapshot();
  if (!s.settings && !s.tx.length && !s.account.length) {
    const m = modal('Primeiro acesso', `<p>Sua base está vazia. Como quer começar?</p>`, { onSubmit: () => seedBlank(), submitLabel: 'Começar do zero (com categorias sugeridas)',
      extraButtons: '<button type="button" class="btn ghost" data-x="demo">Carregar exemplo</button>' });
    m.el.querySelector('[data-x="demo"]').onclick = async () => { m.close(); await loadDemo(); };
  }
  render();
  B.autoBankSync();
}
async function demoData() { return (await fetch('./demo-data.json')).json(); }
async function seedBlank() {
  const d = await demoData();
  db.importAll({ category: d.category, subcategory: d.subcategory, settings: [defaultSettings()] });
  toast('Pronto! Agora cadastre suas contas em Ajustes.');
  location.hash = '#/ajustes'; ui.atab = 'account'; saveUi();
}
async function loadDemo() {
  const d = await demoData();
  db.importAll(d, { replace: true });
  ui.m = undefined; saveUi();
  toast('Dados de exemplo carregados.');
}

// ------------------------------------------------------------------ formulários
function openForm(kind, rec = null, preset = {}) {
  const fields = SCHEMA[kind];
  const isNew = !rec?.id;
  const base = { ...(rec || {}), ...preset };
  if (kind === 'tx' && isNew) { const t = todayISO(); base.comp ||= t; base.venc ||= base.comp; }
  const del = !isNew ? '<button type="button" class="btn danger ghost" data-x="del">Excluir</button>' : '';
  const dup = !isNew && kind === 'tx' ? '<button type="button" class="btn ghost" data-x="dup">Duplicar</button>' : '';
  const revNote = rec?.revisar ? `<p class="note">Importado (${esc(rec.fonte || 'banco')})${rec.descBanco ? ` — no extrato: <b>${esc(rec.descBanco)}</b>` : ''}. Confira tipo, categoria e origem; ao salvar, sai da fila de revisão e o app aprende esta classificação.</p>` : '';
  const m = modal(`${isNew ? 'Novo' : rec?.revisar ? 'Revisar' : 'Editar'} ${TITLE[kind]}`, revNote + formHtml(fields, base) + (kind === 'tx' ? txHint() : ''), {
    submitLabel: rec?.revisar ? 'Salvar e marcar revisado' : 'Salvar',
    extraButtons: del + dup,
    onSubmit: (form) => {
      const data = readForm(form, fields);
      if (kind === 'tx') normalizeTx(data);
      if (kind === 'category' && rec?.nome && rec.nome !== data.nome) renameCategory(rec.nome, data.nome);
      if (['account', 'card'].includes(kind) && rec?.nome && rec.nome !== data.nome) renameAccount(rec.nome, data.nome);
      if (rec?.revisar) data.revisar = false;
      const saved = db.put(kind, { ...(rec || {}), ...data, id: rec?.id });
      toast(isNew ? 'Salvo.' : 'Atualizado.');
      if (rec?.revisar && kind === 'tx') setTimeout(() => B.applySimilar(saved), 300);
    },
  });
  const form = m.el.querySelector('form');
  if (kind === 'tx') bindDynamic(form, fields, txAuto);
  else if (['recurring'].includes(kind)) bindDynamic(form, fields);
  m.el.querySelector('[data-x="del"]')?.addEventListener('click', async () => {
    if (await confirmBox(`Excluir este ${TITLE[kind]}? Não dá para desfazer.`)) { db.remove(kind, rec.id); m.close(); toast('Excluído.'); }
  });
  m.el.querySelector('[data-x="dup"]')?.addEventListener('click', () => { m.close(); const { id, pag, real, ...c } = rec; openForm('tx', null, { ...c, status: isOpen(c.status) ? c.status : undefined, comp: todayISO(), venc: todayISO() }); });
}
const txHint = () => `<p class="note">Pró-labore, distribuição de lucros, aportes, aplicações e pagamento de fatura: use o tipo <b>Transferência</b> (conta de origem → conta destino). Compras parceladas no cartão: cadastre em <b>Cartões</b>.</p>`;
function txAuto(k, cur) {
  const patch = {};
  const s = db.snapshot();
  if (k === 'conta' && cur.conta) {
    const acc = [...s.account, ...s.card].find((a) => a.nome === cur.conta);
    if (acc && cur.tipo !== 'Transferência') patch.origem = acc.origem;
    if (s.card.some((c) => c.nome === cur.conta)) patch.forma = 'Cartão de crédito';
  }
  if (k === 'tipo') {
    if (['Pago', 'Recebido', ''].includes(cur.status)) patch.status = cur.tipo === 'Receita' ? 'Recebido' : 'Pago';
    if (cur.tipo === 'Transferência') patch.classe = 'Fixo';
  }
  if (k === 'cat' && [ 'Pró-labore', 'Distribuição de lucros'].includes(cur.cat)) patch.origem = 'Empresarial';
  if (k === 'cat' && cur.cat === 'Aporte na empresa') patch.origem = 'Pessoal';
  if (k === 'comp' && !cur.venc) patch.venc = cur.comp;
  return patch;
}
function normalizeTx(t) {
  const today = todayISO();
  t.venc ||= t.comp;
  if (t.status === 'Pago' || t.status === 'Recebido') {
    if (!t.pag) { const d = t.venc || t.comp; t.pag = d && d <= today ? d : today; }
    if (t.real === null || t.real === undefined) t.real = t.prev;
  }
  if (t.tipo !== 'Transferência') t.dest = null;
}
function renameCategory(from, to) {
  const s = db.snapshot();
  for (const k of ['tx', 'recurring']) { const ch = s[k].filter((r) => r.cat === from).map((r) => ({ ...r, cat: to })); if (ch.length) db.putMany(k, ch); }
  const ins = s.installment.filter((r) => r.cat === from).map((r) => ({ ...r, cat: to })); if (ins.length) db.putMany('installment', ins);
}
function renameAccount(from, to) {
  const s = db.snapshot();
  const fix = (r) => ({ ...r, conta: r.conta === from ? to : r.conta, dest: r.dest === from ? to : r.dest, cartao: r.cartao === from ? to : r.cartao, contaPagamento: r.contaPagamento === from ? to : r.contaPagamento });
  for (const k of ['tx', 'recurring', 'installment', 'goal', 'card']) { const ch = s[k].filter((r) => [r.conta, r.dest, r.cartao, r.contaPagamento].includes(from)).map(fix); if (ch.length) db.putMany(k, ch); }
}
function markPaid(id) {
  const t = db.snapshot().tx.find((x) => x.id === id); if (!t) return;
  db.put('tx', { ...t, status: t.tipo === 'Receita' ? 'Recebido' : 'Pago', pag: todayISO(), real: t.real ?? t.prev });
  toast(t.tipo === 'Receita' ? 'Marcado como recebido.' : 'Marcado como pago.', 'ok');
}

// ------------------------------------------------------------------ eventos
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act],[data-setui],[data-row]');
  if (!a || a.tagName === 'SELECT' || a.tagName === 'INPUT') return;
  if (a.dataset.setui !== undefined && a.dataset.val !== undefined) {
    const v = a.dataset.val; ui[a.dataset.setui] = isNaN(+v) || v === '' ? v : +v;
    if (a.dataset.setui === 'atab' || a.dataset.setui === 'v') ui.llimit = 150;
    saveUi(); render(); return;
  }
  if (a.dataset.row) {
    const r = route().name;
    const kind = { projetos: 'project', recorrentes: 'recurring', cartoes: 'installment', contas: a.closest('section')?.querySelector('h2')?.textContent.startsWith('Outros') ? 'asset' : 'account', ajustes: ui.atab }[r];
    const rec = kind && db.snapshot()[kind].find((x) => x.id === a.dataset.row);
    if (rec) openForm(kind, rec);
    return;
  }
  const act = a.dataset.act;
  if (act === 'new') { e.stopPropagation(); return openForm(a.dataset.kind); }
  if (act === 'edit') { const rec = db.snapshot()[a.dataset.kind].find((x) => x.id === a.dataset.id); if (rec) openForm(a.dataset.kind, rec); return; }
  if (act === 'pay') { e.stopPropagation(); return markPaid(a.dataset.id); }
  if (act === 'dup') { e.stopPropagation(); const t = db.snapshot().tx.find((x) => x.id === a.dataset.id); const { id, pag, real, ...c } = t; return openForm('tx', null, { ...c, status: undefined, comp: todayISO(), venc: todayISO() }); }
  if (act === 'menu') { ui.menu = !ui.menu; render(); return; }
  if (act === 'pickmonth') {
    const cur = ui.m; const val = `${Math.floor(cur / 12)}-${String((cur % 12) + 1).padStart(2, '0')}`;
    modal('Escolher mês', `<label class="fld"><span>Mês</span><input type="month" name="m" value="${val}"></label><button type="button" class="btn ghost" data-x="hoje">Mês atual</button>`, {
      onSubmit: (f) => { if (f.m.value) { ui.m = mi(f.m.value + '-01'); saveUi(); render(); } }, submitLabel: 'Ir',
      onMount: (el) => el.querySelector('[data-x="hoje"]').onclick = () => { ui.m = getModel().M.cur; saveUi(); el.remove(); render(); } });
    return;
  }
  if (act === 'trylocal') { db.useLocalMode(); await loadDemo(); location.hash = '#/painel'; return render(); }
  if (act === 'signup') {
    const f = app.querySelector('#login');
    if (!f.email.value || f.pw.value.length < 6) return toast('Informe e-mail e uma senha com 6+ caracteres.', 'err');
    try { const r = await db.signUp(f.email.value.trim(), f.pw.value); if (r.session) await afterLogin(); else toast('Conta criada! Confirme pelo link enviado ao seu e-mail e depois entre.'); } catch (err) { toast(traduz(err.message), 'err'); }
    return;
  }
  if (act === 'setup') { e.preventDefault(); db.disconnect(); return renderWelcome(); }
  if (act === 'logout') { if (await confirmBox('Sair desta conta neste aparelho? Os dados continuam salvos no Supabase.')) { await db.signOut(); render(); } return; }
  if (act === 'syncnow') { await db.sync(); toast(db.state.lastError || 'Sincronizado.'); return; }
  if (act === 'export') return download(`financas-backup-${todayISO()}.json`, JSON.stringify(db.exportAll(), null, 1), 'application/json');
  if (act === 'exportcsv') return exportCsv();
  if (act === 'demo') { if (await confirmBox('Substituir TODOS os dados atuais pelos dados de exemplo?')) await loadDemo(); return; }
  if (act === 'reviewall') return B.reviewAll();
  if (act === 'banknew') return B.bankForm();
  if (act === 'bankedit') { const l = db.snapshot().banklink.find((x) => x.id === a.dataset.id); if (l) B.bankForm(l); return; }
  if (act === 'banksync') return B.bankSync();
  if (act === 'bankping') return B.bankPing();
  if (act === 'bankcron') return B.cronSetup();
  if (act === 'sheettoken') return B.sheetToken();
  if (act === 'sheetrevoke') return B.sheetRevoke();
  if (act === 'wipe') { if (await confirmBox('Apagar TODOS os dados (inclusive na nuvem)? Faça um backup antes. Não dá para desfazer.')) { await db.wipe(); toast('Dados apagados.'); } return; }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.setui !== undefined && el.dataset.val === undefined) {
    const v = el.type === 'checkbox' ? el.checked : el.value;
    ui[el.dataset.setui] = typeof v === 'string' && v !== '' && !isNaN(+v) && el.tagName === 'SELECT' && /^(cmpA|cmpB|ano|anoCmp)$/.test(el.dataset.setui) ? +v : v;
    if (el.dataset.setui === 'lstatus' && location.hash.includes('f=revisar')) location.hash = '#/lancamentos';
    if (el.dataset.setui === 'lperiod' || el.dataset.setui === 'lalerta') { ui.llimit = 150; if (el.dataset.setui === 'lalerta' && !el.checked && location.hash.includes('f=alerta')) location.hash = '#/lancamentos'; }
    saveUi(); render(); return;
  }
  if (el.dataset.setting) {
    const t = el.dataset.type; let v = el.value;
    if (t === 'pct') v = v === '' ? null : +v / 100; else if (t === 'num') v = v === '' ? null : +v; else if (t === 'lines') v = v.split('\n').map((x) => x.trim()).filter(Boolean);
    else if (el.type === 'number') v = v === '' ? null : +v;
    saveSettings({ [el.dataset.setting]: v }); toast('Salvo.'); return;
  }
  if (el.dataset.prem) {
    const [k, s] = el.dataset.prem.split(':'); const S = settings(); const p = JSON.parse(JSON.stringify(S.premissas));
    p[k][+s] = (+el.value || 0) / 100; saveSettings({ premissas: p }); return;
  }
  if (el.dataset.inv) {
    const [m, k] = el.dataset.inv.split(':'); const S = settings(); const inv = { ...(S.invPlan || {}) };
    inv[m] = { ...(inv[m] || {}), [k]: +el.value || 0 }; saveSettings({ invPlan: inv }); return;
  }
  if (el.dataset.note) { db.put('note', { id: 'note-' + el.dataset.note, month: +el.dataset.note, texto: el.value }); toast('Observação salva.'); return; }
  if (el.dataset.act === 'hist' && el.files[0]) {
    const f = el.files[0]; el.value = '';
    return f.text().then((t) => B.importHistorico(JSON.parse(t))).catch((e) => toast('Arquivo inválido: ' + e.message, 'err'));
  }
  if (el.dataset.act === 'stmt' && el.files[0]) {
    const f = el.files[0]; el.value = '';
    return B.importStatement(f, document.getElementById('stmtTarget')?.value);
  }
  if (el.dataset.act === 'import' && el.files[0]) {
    const r = new FileReader();
    r.onload = async () => { try { const data = JSON.parse(r.result); if (await confirmBox('Importar este backup substituindo os dados atuais?')) { db.importAll(data, { replace: true }); toast('Backup importado.'); } } catch { toast('Arquivo inválido.', 'err'); } };
    r.readAsText(el.files[0]);
  }
});
let qTimer;
document.addEventListener('input', (e) => {
  if (e.target.dataset.setui === 'lq') { clearTimeout(qTimer); qTimer = setTimeout(() => { ui.lq = e.target.value; saveUi(); render(); }, 250); }
});
window.addEventListener('hashchange', () => { ui.menu = false; render(); window.scrollTo(0, 0); });

function download(name, content, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function exportCsv() {
  const cols = SCHEMA.tx.map((f) => f.k), head = SCHEMA.tx.map((f) => f.label);
  const q = (v) => { if (v === null || v === undefined) return ''; const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [head.join(';'), ...db.snapshot().tx.map((t) => cols.map((k) => q(t[k])).join(';'))];
  download(`lancamentos-${todayISO()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
}

// ------------------------------------------------------------------ início
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js');
db.initBackend().then(() => { render(); B.autoBankSync(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') B.autoBankSync(); });
