// Telas do app. Cada função recebe ctx = { M (modelo calculado), D (dados), ui (filtros) } e devolve HTML.
import { esc, brl, brl0, pct, kpi, section, table, chart, hbars, bar, mLabel, mLong, dBR, sign, COLORS as C, MESES } from './ui.js';
import { VIEW_NAME, SCEN, H, isOpen, isPaid, mi, PL, DL, AP } from './engine.js';
import { state, getCfg, functionsUrl } from './db.js';

const ORIG = { P: 'Pessoal', E: 'Empresarial' };
const n = (x) => +x || 0;
const btnNew = (kind, label) => `<button class="btn primary sm" data-act="new" data-kind="${kind}">+ ${esc(label)}</button>`;
const viewTabs = (v) => `<div class="seg" role="tablist">${['P', 'E', 'C'].map((k) => `<button data-setui="v" data-val="${k}" class="${v === k ? 'on' : ''}">${{ P: 'Pessoal', E: 'Empresa', C: 'Consolidado' }[k]}</button>`).join('')}</div>`;
const monthNav = (m) => `<div class="mnav"><button class="icon" data-setui="m" data-val="${m - 1}" aria-label="Mês anterior">‹</button><button class="mlabel" data-act="pickmonth">${mLong(m)}</button><button class="icon" data-setui="m" data-val="${m + 1}" aria-label="Próximo mês">›</button></div>`;
export const toolbar = (ui, opts = {}) => `<div class="toolbar">${opts.month !== false ? monthNav(ui.m) : ''}${opts.view !== false ? viewTabs(ui.v) : ''}${opts.extra || ''}</div>`;

function catRows(M, D, origem, tipo, m) {
  const y0 = Math.floor(m / 12) * 12;
  const from = Math.max(y0, M.iniM), elapsed = Math.max(1, m - from + 1);
  return D.category.filter((c) => c.tipo === tipo && c.origem === origem).map((c) => {
    const real = M.catSpend(origem, tipo, c.nome, m, m);
    const ytd = M.catSpend(origem, tipo, c.nome, y0, m);
    const orc = n(c.orcamento);
    return { nome: c.nome, orc, real, dif: tipo === 'Receita' ? real - orc : orc - real, uso: orc ? real / orc : 0, ytd, orcAno: orc * elapsed, media: ytd / elapsed };
  });
}

// ======================================================================= PAINEL
export function painel({ M, D, ui }) {
  const { m, v } = ui, I = M.IND[v];
  const rec = M.at(v, 'recReal', m), desp = M.at(v, 'despReal', m), res = rec - desp;
  const recP = M.at(v, 'recReal', m - 1), despP = M.at(v, 'despReal', m - 1);
  const var_ = (a, b) => (b ? `${a >= b ? '+' : ''}${pct(a / b - 1, 1)} vs mês anterior` : 'sem mês anterior');
  const recPrev = M.at(v, 'recPrev', m), despPrev = M.at(v, 'despPrev', m);
  const orcDesp = m >= M.iniM ? I.orcDesp : 0;
  // categorias do mês
  const cats = [];
  for (const c of D.category) if (c.tipo === 'Despesa' && (v === 'C' || c.origem === ORIG[v])) {
    const val = M.catSpend(c.origem, 'Despesa', c.nome, m, m);
    if (val > 0.005) cats.push({ label: c.nome + (v === 'C' ? (c.origem === 'Empresarial' ? ' · PJ' : ' · PF') : ''), value: val, orc: n(c.orcamento) });
  }
  cats.sort((a, b) => b.value - a.value);
  const over = cats.filter((c) => c.orc > 0 && c.value > c.orc).length;
  const top = cats.slice(0, 8); const others = cats.slice(8).reduce((s, c) => s + c.value, 0);
  if (others > 0) top.push({ label: 'Outras', value: others });
  const ms = Array.from({ length: 12 }, (_, i) => m - 11 + i);
  const lab = ms.map(mLabel);
  const P = M.proj[v];
  const nRev = D.tx.filter((t) => t.revisar).length + D.installment.filter((p) => p.revisar).length;
  const alerts = [
    ['Importados do banco para revisar', nRev, 'confira categoria e tipo', 'amber', '#/lancamentos?f=revisar'],
    ['Contas vencidas', I.nVenc, `${brl0(I.aPagarVenc)} em aberto`, 'red', '#/lancamentos?f=alerta'],
    ['Recebimentos atrasados', I.nAtr, `${brl0(I.aReceberAtr)} a cobrar`, 'red', '#/lancamentos?f=alerta'],
    ['Categorias acima do orçamento no mês', over, v === 'E' ? 'veja Empresa' : 'veja Pessoal / Empresa', 'amber', v === 'E' ? '#/empresa' : '#/pessoal'],
    ['Excesso de gastos no mês', orcDesp && desp > orcDesp ? 1 : 0, `Uso do orçamento: ${pct(orcDesp ? desp / orcDesp : 0)}`, 'amber', '#/pessoal'],
    ['Meses com saldo projetado negativo (12m)', I.nNeg12, 'cenário realista', 'red', '#/projecao'],
    ['Metas atrasadas', I.nMetasAtr, '', 'amber', '#/metas'],
    ['Cartões próximos do limite', I.nCartoes, `alerta a partir de ${pct(n(M.S.alertaCartao || 0.8))}`, 'amber', '#/cartoes'],
    ['Reserva financeira insuficiente', I.cobertura < n(M.S.mesesReserva || 6) ? 1 : 0, `Cobre ${I.cobertura.toFixed(1).replace('.', ',')} de ${n(M.S.mesesReserva || 6)} meses`, 'red', '#/contas'],
    ['Saldo projetado abaixo do mínimo', I.min12 < n(M.S.saldoMin) ? 1 : 0, `Mínimo: ${brl0(M.S.saldoMin)}`, 'red', '#/projecao'],
    ['Possíveis lançamentos duplicados', Object.values(M.alerts).filter((a) => a === 'Possível duplicado').length, '', 'amber', '#/lancamentos?f=alerta'],
    ['Lançamentos com dados incompletos', Object.values(M.alerts).filter((a) => /^(Falta|Sem|Preencher|Origem)/.test(a)).length, '', 'amber', '#/lancamentos?f=alerta'],
  ];
  return `${toolbar(ui)}
  <div class="kgrid">
    ${kpi('Saldo atual', brl0(I.saldoAtual), `Disponível: ${brl0(I.disp)}`)}
    ${kpi('Disponível para uso', `<span class="${sign(I.dispUso)}">${brl0(I.dispUso)}</span>`, 'após contas do mês e saldo mínimo')}
    ${kpi('Reservas e investimentos', brl0(I.res + I.inv), `Reserva cobre ${I.cobertura.toFixed(1).replace('.', ',')} meses`)}
    ${kpi('Patrimônio líquido', brl0(I.pl), `Comprometido: ${brl0(I.comprometido)}`)}
  </div>
  <h3 class="sub">${mLong(m)}</h3>
  <div class="kgrid">
    ${kpi('Receitas do mês', brl0(rec), var_(rec, recP))}
    ${kpi('Despesas do mês', brl0(desp), var_(desp, despP))}
    ${kpi('Resultado do mês', `<span class="${sign(res)}">${brl0(res)}</span>`, `Mês anterior: ${brl0(recP - despP)}`)}
    ${kpi('Taxa de economia', `<span class="${sign(res)}">${pct(rec ? res / rec : 0, 1)}</span>`, 'resultado ÷ receitas')}
    ${kpi('Receitas previstas', brl0(recPrev), `Realizado: ${pct(recPrev ? rec / recPrev : 0)}`)}
    ${kpi('Despesas previstas', brl0(despPrev), `Orçamento: ${brl0(orcDesp)}`)}
    ${kpi('Contas a pagar', brl0(I.aPagar), `Vencidas: ${brl0(I.aPagarVenc)}`)}
    ${kpi('Contas a receber', brl0(I.aReceber), `Em atraso: ${brl0(I.aReceberAtr)}`)}
  </div>
  <h3 class="sub">Projeção (cenário realista, saldo disponível)</h3>
  <div class="kgrid">
    ${kpi('Fim do mês atual', `<span class="blue ${sign(I.proj0) === 'neg' ? 'neg' : ''}">${brl0(I.proj0)}</span>`, 'após compromissos do mês')}
    ${kpi('Saldo em 12 meses', `<span class="blue ${sign(I.proj11) === 'neg' ? 'neg' : ''}">${brl0(I.proj11)}</span>`, `em ${mLabel(M.cur + 11)}`)}
    ${kpi('Menor saldo em 12 meses', `<span class="blue ${sign(I.min12) === 'neg' ? 'neg' : ''}">${brl0(I.min12)}</span>`, `em ${mLabel(I.min12Mes)}`)}
    ${kpi('Resultado vs mês anterior', `<span class="${sign(res - (recP - despP))}">${brl0(res - (recP - despP))}</span>`, 'variação em R$')}
  </div>
  ${section('Alertas', `<ul class="alerts">${alerts.map(([l, c, d, col, href]) => `<li><a href="${href}"><i class="dot ${c > 0 ? col : 'ok'}"></i><span>${esc(l)}</span><b class="${c > 0 ? col : ''}">${c}</b><small>${esc(d)}</small></a></li>`).join('')}</ul>`)}
  <div class="g2">
    ${section('Receitas × despesas (12 meses)', chart({ labels: lab, series: [{ label: 'Receitas', color: C.green, values: ms.map((x) => M.at(v, 'recReal', x)) }, { label: 'Despesas', color: C.red, values: ms.map((x) => M.at(v, 'despReal', x)) }] }))}
    ${section('Evolução do saldo', chart({ type: 'line', zero: false, labels: lab, series: [{ label: 'Saldo final', color: C.blue, values: ms.map((x) => M.at(v, 'saldo', x)) }] }))}
    ${section('Despesas por categoria no mês', hbars(top))}
    ${section('Despesas: planejado × realizado', chart({ labels: lab, series: [{ label: 'Orçado', color: 'var(--line2)', values: ms.map((x) => (x >= M.iniM ? I.orcDesp : 0)) }, { label: 'Realizado', color: C.ink, values: ms.map((x) => M.at(v, 'despReal', x)) }] }))}
    ${section('Evolução patrimonial', chart({ type: 'line', zero: false, labels: lab, series: [{ label: 'Patrimônio líquido', color: C.ink, values: ms.map((x) => M.at(v, 'patr', x)) }] }))}
    ${section('Projeção do saldo disponível — 12 meses', chart({ type: 'line', labels: Array.from({ length: 12 }, (_, j) => mLabel(M.cur + j)), series: [
      { label: 'Conservador', color: C.amber, dash: 1, values: P[0][13].slice(0, 12) }, { label: 'Realista', color: C.blue, values: P[1][13].slice(0, 12) }, { label: 'Otimista', color: C.green, dash: 1, values: P[2][13].slice(0, 12) }] }))}
  </div>`;
}

// ======================================================================= LANÇAMENTOS
export function lancamentos({ M, D, ui, query }) {
  const f = { per: ui.lperiod || 'mes', tipo: ui.ltipo || '', status: query.f === 'revisar' ? 'revisar' : ui.lstatus || '', q: ui.lq || '', alerta: query.f === 'alerta' || ui.lalerta };
  const nRev = D.tx.filter((t) => t.revisar).length, nRevP = D.installment.filter((p) => p.revisar).length;
  const { m, v } = ui;
  let rows = D.tx.filter((t) => t.desc);
  if (f.alerta) rows = rows.filter((t) => M.alerts[t.id]);
  else if (f.status === 'revisar') rows = rows.filter((t) => t.revisar);
  else if (f.per === 'mes') rows = rows.filter((t) => [t.comp, t.venc, t.pag].some((d) => d && mi(d) === m));
  if (v !== 'C') rows = rows.filter((t) => t.origem === ORIG[v] || (t.tipo === 'Transferência' && [PL, DL, AP].includes(t.cat)));
  if (f.tipo) rows = rows.filter((t) => t.tipo === f.tipo);
  if (f.status === 'revisar') { /* já filtrado */ } else if (f.status === 'aberto') rows = rows.filter((t) => isOpen(t.status)); else if (f.status) rows = rows.filter((t) => t.status === f.status);
  if (f.q) { const q = f.q.toLowerCase(); rows = rows.filter((t) => [t.desc, t.cat, t.cli, t.proj, t.conta, t.obs].some((x) => x && String(x).toLowerCase().includes(q))); }
  const dateOf = (t) => (isPaid(t.status) ? t.pag : t.venc) || t.comp || '';
  rows.sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  let rec = 0, desp = 0;
  for (const t of rows) { if (t.status === 'Cancelado') continue; const a = isPaid(t.status) ? n(t.real) : n(t.prev); if (t.tipo === 'Receita') rec += a; if (t.tipo === 'Despesa') desp += a; }
  const limit = ui.llimit || 150;
  const sel = (k, opts, val) => `<select data-setui="${k}">${opts.map(([v2, l]) => `<option value="${v2}" ${v2 === val ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const list = rows.slice(0, limit).map((t) => {
    const paid = isPaid(t.status), amt = paid ? n(t.real) : n(t.prev);
    const sg = t.tipo === 'Receita' ? 'pos' : t.tipo === 'Despesa' ? 'neg' : 'tr';
    const al = M.alerts[t.id];
    return `<div class="tx ${t.status === 'Cancelado' ? 'cancel' : ''} ${al === 'Possível duplicado' ? 'dup' : ''}" data-act="edit" data-kind="tx" data-id="${t.id}">
      <div class="tx-d">${dBR(dateOf(t)).slice(0, 5)}<small>${dateOf(t).slice(0, 4)}</small></div>
      <div class="tx-m"><b>${esc(t.desc)}</b><small>${esc(t.cat || '')}${t.conta ? ' · ' + esc(t.conta) : ''}${t.tipo === 'Transferência' && t.dest ? ' → ' + esc(t.dest) : ''}${t.proj ? ' · ' + esc(t.proj) : ''}</small>${al ? `<span class="chip ${/atras|Venc|Falta|Origem/.test(al) ? 'red' : 'amber'}">${esc(al)}</span>` : ''}${t.revisar ? `<span class="chip blue">Revisar · ${esc(t.fonte || 'importado')}</span>` : ''}</div>
      <div class="tx-s"><span class="st st-${(t.status || '').toLowerCase()}">${esc(t.status || '')}</span><small>${t.origem === 'Empresarial' ? 'PJ' : 'PF'}</small></div>
      <div class="tx-v ${sg}">${t.tipo === 'Despesa' ? '−' : t.tipo === 'Receita' ? '+' : '⇄'} ${brl(amt)}</div>
      <div class="tx-a">${isOpen(t.status) ? `<button class="btn sm ok" data-act="pay" data-id="${t.id}" title="Marcar como ${t.tipo === 'Receita' ? 'recebido' : 'pago'}">✓</button>` : ''}<button class="icon sm" data-act="dup" data-id="${t.id}" title="Duplicar">⧉</button></div>
    </div>`;
  }).join('');
  return `${toolbar(ui, { extra: btnNew('tx', 'Lançamento') })}
  <div class="filters">
    <input type="search" placeholder="Buscar descrição, categoria, cliente…" value="${esc(f.q)}" data-setui="lq">
    ${sel('lperiod', [['mes', 'Só o mês selecionado'], ['todos', 'Todos os períodos']], f.per)}
    ${sel('ltipo', [['', 'Todos os tipos'], ['Receita', 'Receitas'], ['Despesa', 'Despesas'], ['Transferência', 'Transferências']], f.tipo)}
    ${sel('lstatus', [['', 'Todos os status'], ['aberto', 'Em aberto'], ['Pago', 'Pago'], ['Recebido', 'Recebido'], ['Cancelado', 'Cancelado'], ['revisar', `A revisar (${nRev})`]], f.status)}
    <label class="chk"><input type="checkbox" data-setui="lalerta" ${f.alerta ? 'checked' : ''}> Só com alerta</label>
  </div>
  ${f.status === 'revisar' ? `<div class="note revbox"><span>Lançamentos trazidos do banco. Toque em cada um para conferir tipo, categoria e origem — ao salvar, ele sai da fila e o app aprende a classificação para as próximas importações.${nRevP ? ` Há também <a href="#/cartoes">${nRevP} compra(s) parcelada(s)</a> para revisar.` : ''}</span>${rows.length ? '<button class="btn sm" data-act="reviewall">Marcar todos como revisados</button>' : ''}</div>` : ''}
  <div class="sumline"><span>${rows.length} lançamentos</span><span class="pos">Receitas ${brl(rec)}</span><span class="neg">Despesas ${brl(desp)}</span><span>Saldo ${brl(rec - desp)}</span></div>
  <div class="txlist">${list || '<p class="empty">Nenhum lançamento para estes filtros.</p>'}</div>
  ${rows.length > limit ? `<button class="btn ghost wide" data-setui="llimit" data-val="${limit + 300}">Mostrar mais (${rows.length - limit})</button>` : ''}`;
}

// ======================================================================= PESSOAL / EMPRESA (orçamento)
function budgetTable(M, D, origem, tipo, m, internal = []) {
  const rows = catRows(M, D, origem, tipo, m);
  const y0 = Math.floor(m / 12) * 12, elapsed = Math.max(1, m - Math.max(y0, M.iniM) + 1);
  for (const [label, cat] of internal) {
    const real = M.internalFlow(cat, m, m), ytd = M.internalFlow(cat, y0, m);
    rows.push({ nome: label, orc: 0, real, dif: tipo === 'Receita' ? real : -real, uso: 0, ytd, orcAno: 0, media: ytd / elapsed, internal: true });
  }
  const tot = rows.reduce((a, r) => ({ orc: a.orc + r.orc, real: a.real + r.real, dif: a.dif + r.dif, ytd: a.ytd + r.ytd, orcAno: a.orcAno + r.orcAno, media: a.media + r.media }), { orc: 0, real: 0, dif: 0, ytd: 0, orcAno: 0, media: 0 });
  const alertaOrc = n(M.S.alertaOrc || 0.9);
  const cls = (r) => (tipo === 'Despesa' && r.orc > 0 ? (r.real > r.orc ? 'red' : r.real >= r.orc * alertaOrc ? 'amber' : 'green') : 'blue');
  return table([
    { label: 'Categoria', get: (r) => r.nome, cls: (r) => (r.internal ? 'blue' : '') },
    { label: 'Orçado', get: (r) => r.orc, fmt: brl, num: 1 },
    { label: 'Realizado', get: (r) => r.real, fmt: brl, num: 1 },
    { label: tipo === 'Receita' ? 'Diferença' : 'Disponível', get: (r) => r.dif, fmt: brl, num: 1, cls: (r) => (r.dif < -0.005 ? 'neg' : '') },
    { label: tipo === 'Receita' ? '% atingido' : '% usado', get: (r) => r.uso, fmt: (x) => pct(x), num: 1, cls: (r) => (tipo === 'Despesa' ? cls(r) : '') },
    { label: '', get: (r) => (r.orc ? bar(r.uso, cls(r)) : ''), html: 1 },
    { label: 'No ano', get: (r) => r.ytd, fmt: brl, num: 1 },
    { label: 'Orçado no ano', get: (r) => r.orcAno, fmt: brl, num: 1 },
    { label: 'Média mensal', get: (r) => r.media, fmt: brl, num: 1 },
  ], rows, { foot: ['Total', tot.orc, tot.real, tot.dif, tot.orc ? tot.real / tot.orc : 0, '', tot.ytd, tot.orcAno, tot.media].map((x, i) => (i === 4 ? pct(x) : x)) });
}
export function pessoal({ M, D, ui }) {
  const m = ui.m, I = M.IND.P;
  const rec = M.at('P', 'recReal', m), desp = M.at('P', 'despReal', m);
  return `${toolbar(ui, { view: false })}
  <div class="kgrid">
    ${kpi('Receitas do mês', brl0(rec), 'inclui pró-labore e lucros recebidos')}
    ${kpi('Despesas do mês', brl0(desp), '')}
    ${kpi('Resultado', `<span class="${sign(rec - desp)}">${brl0(rec - desp)}</span>`, `Taxa de economia ${pct(rec ? (rec - desp) / rec : 0, 1)}`)}
    ${kpi('Saldo disponível hoje', brl0(I.disp), `Reservas ${brl0(I.res)} · Investido ${brl0(I.inv)}`)}
  </div>
  ${section('Receitas pessoais', budgetTable(M, D, 'Pessoal', 'Receita', m, [['Pró-labore (da empresa)', PL], ['Distribuição de lucros (da empresa)', DL]]))}
  ${section('Despesas pessoais por categoria', budgetTable(M, D, 'Pessoal', 'Despesa', m, [['Aporte na empresa (saída para PJ)', AP]]))}
  <p class="note">Regime de caixa: valores pela data de pagamento. Parcelas de cartão entram no mês da fatura. Orçamentos são editados em Ajustes → Categorias.</p>`;
}
export function empresa({ M, D, ui }) {
  const m = ui.m, I = M.IND.E, y0 = Math.floor(m / 12) * 12;
  const fat = M.atE('fat', m), receb = M.atE('recebOp', m);
  const resOp = (x) => M.atE('fat', x) - M.atE('despComp', x) - M.atE('proLab', x);
  const months = Array.from({ length: 12 }, (_, k) => y0 + k);
  const R = [
    ['Faturamento (serviços vendidos)', (x) => M.atE('fat', x), 1],
    ['Recebimentos efetivos', (x) => M.atE('recebOp', x)],
    ['Receitas recorrentes recebidas', (x) => M.atE('recRecorr', x)],
    ['Custos e despesas operacionais (exc. impostos)', (x) => M.atE('despComp', x) - M.atE('impComp', x)],
    ['Impostos', (x) => M.atE('impComp', x)],
    ['Pró-labore', (x) => M.atE('proLab', x)],
    ['Resultado operacional', resOp, 1],
    ['Margem operacional', (x) => (M.atE('fat', x) ? resOp(x) / M.atE('fat', x) : 0), 0, 'pct'],
    ['Distribuição de lucros', (x) => M.atE('distrib', x)],
    ['Aportes do sócio', (x) => M.atE('aporte', x)],
    ['Fluxo de caixa líquido', (x) => M.at('E', 'recReal', x) - M.at('E', 'despReal', x)],
    ['Saldo financeiro PJ (fim do mês)', (x) => M.at('E', 'saldo', x), 1, 'last'],
  ];
  const yt = `<div class="tw"><table class="wide"><thead><tr><th>Indicador</th>${months.map((x) => `<th class="r">${MESES[x % 12]}</th>`).join('')}<th class="r">Ano</th></tr></thead><tbody>${R.map(([l, f, b, kind]) => {
    const vals = months.map(f);
    const tot = kind === 'pct' ? (months.reduce((s, x) => s + M.atE('fat', x), 0) ? months.reduce((s, x) => s + resOp(x), 0) / months.reduce((s, x) => s + M.atE('fat', x), 0) : 0)
      : kind === 'last' ? f(Math.min(y0 + 11, M.cur)) : vals.reduce((a, b2) => a + b2, 0);
    const fm = kind === 'pct' ? (x) => pct(x) : brl0;
    return `<tr class="${b ? 'b' : ''}"><td>${l}</td>${vals.map((x) => `<td class="r ${x < -0.5 ? 'neg' : ''}">${fm(x)}</td>`).join('')}<td class="r b ${tot < -0.5 ? 'neg' : ''}">${fm(tot)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
  // clientes do ano
  const ys = `${Math.floor(m / 12)}-01-01`, ye = `${Math.floor(m / 12) + 1}-01-01`;
  const cl = D.client.filter((c) => c.tipo === 'Cliente').map((c) => {
    let fatA = 0, rec = 0, open = 0;
    for (const t of D.tx) if (t.cli === c.nome && t.tipo === 'Receita' && t.status !== 'Cancelado') {
      const paid = isPaid(t.status);
      if (t.comp >= ys && t.comp < ye) fatA += paid ? n(t.real) : n(t.prev);
      if (paid && t.pag >= ys && t.pag < ye) rec += n(t.real);
      if (isOpen(t.status) && !t.proj) open += n(t.prev);
    }
    const pj = M.projects.filter((p) => p.cliente === c.nome && p.classe === 'Confirmada');
    return { nome: c.nome, fat: fatA, rec, open: open + pj.reduce((s, p) => s + p.pend, 0), nproj: pj.length, ticket: pj.length ? pj.reduce((s, p) => s + n(p.total), 0) / pj.length : 0 };
  }).sort((a, b) => b.fat - a.fat);
  const topP = M.projects.filter((p) => p.classe !== 'Cancelada').sort((a, b) => b.retorno - a.retorno).slice(0, 10);
  return `${toolbar(ui, { view: false })}
  <div class="kgrid">
    ${kpi('Faturamento (competência)', brl0(fat), 'serviços vendidos no mês')}
    ${kpi('Recebimentos (caixa)', brl0(receb), 'dinheiro que entrou')}
    ${kpi('Resultado operacional', `<span class="${sign(resOp(m))}">${brl0(resOp(m))}</span>`, `Margem ${pct(fat ? resOp(m) / fat : 0, 1)}`)}
    ${kpi('Saldo de caixa PJ (hoje)', brl0(I.disp), `Reserva: ${brl0(I.res)}`)}
    ${kpi('A receber', brl0(I.aReceber), `Em atraso: ${brl0(I.aReceberAtr)}`)}
    ${kpi('A pagar', brl0(I.aPagar + I.cart), 'contas + faturas de cartão')}
    ${kpi('Capital de giro', brl0(I.disp + I.res + I.aReceber - I.aPagar - I.cart - I.parcFut), 'caixa + a receber − compromissos')}
    ${kpi('Pró-labore no mês', brl0(M.atE('proLab', m)), `Lucros distribuídos: ${brl0(M.atE('distrib', m))}`)}
  </div>
  <p class="note">Faturamento ≠ recebimento ≠ lucro ≠ caixa: faturamento é o que foi vendido (competência), recebimento é o que entrou, resultado operacional desconta custos e pró-labore, e caixa é o saldo nas contas.</p>
  ${section(`Evolução mensal — ${Math.floor(m / 12)}`, yt)}
  <div class="g2">
    ${section('Faturamento × resultado operacional', chart({ labels: months.map((x) => MESES[x % 12]), series: [{ label: 'Faturamento', color: C.ink, values: months.map((x) => M.atE('fat', x)) }, { label: 'Recebimentos', color: 'var(--line2)', values: months.map((x) => M.atE('recebOp', x)) }, { label: 'Resultado operacional', color: C.green, values: months.map(resOp) }] }))}
    ${section('Projetos com maior retorno estimado', table([
      { label: 'Projeto', get: (p) => p.nome }, { label: 'Contrato', get: (p) => n(p.total), fmt: brl0, num: 1 },
      { label: 'Retorno', get: (p) => p.retorno, fmt: brl0, num: 1 }, { label: 'Margem', get: (p) => p.margem, fmt: (x) => pct(x), num: 1 },
      { label: 'Status', get: (p) => p.status }], topP))}
  </div>
  ${section('Receitas por categoria (mês, caixa)', budgetTable(M, D, 'Empresarial', 'Receita', m))}
  ${section('Custos e despesas por categoria (mês, caixa)', budgetTable(M, D, 'Empresarial', 'Despesa', m, [['Pró-labore (saída para PF)', PL], ['Distribuição de lucros (saída para PF)', DL]]))}
  ${section(`Clientes que mais geram receita — ${Math.floor(m / 12)}`, table([
    { label: 'Cliente', get: (c) => c.nome, cls: (c) => (cl.indexOf(c) < 3 && c.fat > 0 ? 'b green' : '') },
    { label: 'Faturado no ano', get: (c) => c.fat, fmt: brl, num: 1 }, { label: 'Recebido no ano', get: (c) => c.rec, fmt: brl, num: 1 },
    { label: 'A receber', get: (c) => c.open, fmt: brl, num: 1 }, { label: 'Projetos', get: (c) => c.nproj, num: 1 },
    { label: 'Ticket médio', get: (c) => c.ticket, fmt: brl, num: 1 }], cl, { empty: 'Cadastre clientes em Ajustes.' }))}`;
}

// ======================================================================= PROJETOS
export function projetos({ M, ui }) {
  const P = M.projects;
  const conf = P.filter((p) => p.classe === 'Confirmada'), pot = P.filter((p) => p.classe === 'Potencial');
  const cols = [
    { label: 'Projeto', get: (p) => `<b>${esc(p.nome)}</b><small>${esc(p.cliente || '')}</small>`, html: 1 },
    { label: 'Status', get: (p) => `<span class="chip ${p.classe === 'Confirmada' ? 'green' : p.classe === 'Potencial' ? 'blue' : 'gray'}">${esc(p.status)}</span>`, html: 1 },
    { label: 'Contrato', get: (p) => n(p.total), fmt: brl0, num: 1 },
    { label: 'Recebido', get: (p) => p.recebido, fmt: brl0, num: 1 },
    { label: 'Pendente', get: (p) => p.pend, fmt: brl0, num: 1 },
    { label: 'Prob.', get: (p) => p.probEf, fmt: (x) => pct(x), num: 1 },
    { label: 'Ponderado', get: (p) => p.pendW, fmt: brl0, num: 1 },
    { label: 'Custos', get: (p) => Math.max(n(p.custosEst), p.custos), fmt: brl0, num: 1 },
    { label: 'Retorno', get: (p) => p.retorno, fmt: brl0, num: 1 },
    { label: 'Margem', get: (p) => p.margem, fmt: (x) => pct(x), num: 1, cls: (p) => (p.margem < 0.3 ? 'amber' : '') },
    { label: 'Em atraso', get: (p) => p.atraso, fmt: brl0, num: 1, cls: (p) => (p.atraso > 0 ? 'neg b' : '') },
    { label: 'Parcelas', get: (p) => (n(p.nParc) ? `${p.nParc}× ${brl0(p.parcela)} · ${dBR(p.primeiro)} → ${dBR(p.ultimo)}` : ''), },
  ];
  const months = Array.from({ length: 12 }, (_, j) => j);
  const sched = `<div class="tw"><table class="wide"><thead><tr><th>Projeto</th>${months.map((j) => `<th class="r">${mLabel(M.cur + j)}</th>`).join('')}</tr></thead><tbody>${
    P.filter((p) => p.classe !== 'Cancelada' && p.grid.some((x) => x > 0)).map((p) => `<tr><td>${esc(p.nome)} <small class="${p.classe === 'Potencial' ? 'blue' : ''}">${p.classe === 'Potencial' ? '(potencial ' + pct(p.probEf) + ')' : ''}</small></td>${months.map((j) => `<td class="r ${p.classe === 'Potencial' ? 'blue' : ''}">${brl0(p.grid[j])}</td>`).join('')}</tr>`).join('')
  }<tr class="b"><td>Confirmado</td>${months.map((j) => `<td class="r">${brl0(M.grid.pconf[j])}</td>`).join('')}</tr><tr class="b blue"><td>Potencial ponderado</td>${months.map((j) => `<td class="r">${brl0(M.grid.ppot[j])}</td>`).join('')}</tr></tbody></table></div>`;
  return `${toolbar(ui, { month: false, view: false, extra: btnNew('project', 'Projeto') })}
  <div class="kgrid">
    ${kpi('Receita contratada a receber', brl0(conf.reduce((s, p) => s + p.pend, 0)), `${conf.length} projetos confirmados`)}
    ${kpi('Receita potencial ponderada', `<span class="blue">${brl0(pot.reduce((s, p) => s + p.pendW, 0))}</span>`, `de ${brl0(pot.reduce((s, p) => s + p.pend, 0))} em propostas`)}
    ${kpi('Recebimentos em atraso', `<span class="${P.some((p) => p.atraso > 0) ? 'neg' : ''}">${brl0(P.reduce((s, p) => s + p.atraso, 0))}</span>`, '')}
    ${kpi('Margem média (confirmados)', pct(conf.reduce((s, p) => s + n(p.total), 0) ? conf.reduce((s, p) => s + p.retorno, 0) / conf.reduce((s, p) => s + n(p.total), 0) : 0, 1), '')}
  </div>
  ${section('Projetos', table(cols, P, { onRow: (p) => p.id, empty: 'Cadastre o primeiro projeto.' }))}
  ${section('Cronograma previsto de recebimentos (pendente)', sched)}
  <p class="note">Ao receber, lance a receita com o campo <b>Projeto relacionado</b> preenchido: o recebido e o pendente se atualizam e a previsão não duplica. Propostas entram na projeção só ponderadas pela probabilidade.</p>`;
}

// ======================================================================= PROJEÇÃO
export function projecao({ M, ui }) {
  const v = ui.v, hz = ui.hz || 12, sh = ui.scen ?? 1;
  const P = M.proj[v];
  const sumr = (s) => {
    const sf = P[s][13].slice(0, hz), mn = Math.min(...sf);
    return { fim: sf[hz - 1], min: mn, mes: mLabel(M.cur + sf.indexOf(mn)), neg: sf.filter((x) => x < 0).length,
      abaixo: sf.filter((x) => x < n(M.S.saldoMin)).length, res: P[s][12].slice(0, hz).reduce((a, b) => a + b, 0) };
  };
  const ss = [0, 1, 2].map(sumr);
  const prem = M.prem;
  const pin = (k, s, isPct = true) => `<input class="cell" type="number" step="${isPct ? 1 : 0.01}" data-prem="${k}:${s}" value="${(n(prem[k][s]) * 100).toFixed(0)}">`;
  const scBtns = SCEN.map((s, i) => `<button data-setui="scen" data-val="${i}" class="${sh === i ? 'on' : ''}">${s}</button>`).join('');
  const hzBtns = [12, 24, 36].map((h) => `<button data-setui="hz" data-val="${h}" class="${hz === h ? 'on' : ''}">${h} meses</button>`).join('');
  const js = Array.from({ length: hz }, (_, j) => j);
  const inv = M.S.invPlan || {};
  const rowsHtml = M.PROWS.map((lab, ri) => {
    const bold = [0, 10, 11, 12, 13].includes(ri);
    return `<tr class="${bold ? 'b' : 'mut'}"><td>${lab}</td>${js.map((j) => {
      const x = P[sh][ri][j];
      const cls = ri === 13 ? (x < 0 ? 'negbg' : x < n(M.S.saldoMin) ? 'ambbg' : '') : ri === 12 && x < 0 ? 'neg' : '';
      return `<td class="r ${cls}">${brl0(x)}</td>`;
    }).join('')}</tr>`;
  }).join('');
  const invRow = (k, label) => `<tr><td>${label}</td>${js.map((j) => { const key = new Date(Date.UTC(Math.floor((M.cur + j) / 12), (M.cur + j) % 12, 1)).toISOString().slice(0, 7); return `<td><input class="cell" type="number" step="100" data-inv="${key}:${k}" value="${inv[key]?.[k] || ''}"></td>`; }).join('')}</tr>`;
  return `${toolbar(ui, { month: false, extra: `<div class="seg">${hzBtns}</div>` })}
  <div class="g2">
    ${section(`Resumo em ${hz} meses`, table([{ label: '', get: (r) => r[0] }, ...SCEN.map((s, i) => ({ label: s, get: (r) => r[1][i], num: 1, html: 1 }))], [
      ['Saldo final', ss.map((x) => `<span class="${sign(x.fim)}">${brl0(x.fim)}</span>`)],
      ['Menor saldo', ss.map((x) => `<span class="${x.min < 0 ? 'neg' : ''}">${brl0(x.min)}</span>`)],
      ['Mês do menor saldo', ss.map((x) => x.mes)],
      ['Meses com saldo negativo', ss.map((x) => `<span class="${x.neg ? 'neg b' : ''}">${x.neg}</span>`)],
      ['Meses abaixo do saldo mínimo', ss.map((x) => `<span class="${x.abaixo ? 'amber b' : ''}">${x.abaixo}</span>`)],
      ['Resultado acumulado', ss.map((x) => `<span class="${sign(x.res)}">${brl0(x.res)}</span>`)],
    ]) + `<p class="note">Receitas potenciais nunca entram como dinheiro garantido. Mês 1 inclui vencidos em aberto e faturas de cartão. Saldo inicial = saldo disponível.</p>`)}
    ${section('Saldo disponível projetado', chart({ type: 'line', labels: js.map((j) => mLabel(M.cur + j)), series: [
    { label: 'Conservador', color: C.amber, dash: 1, values: P[0][13].slice(0, hz) }, { label: 'Realista', color: C.blue, values: P[1][13].slice(0, hz) }, { label: 'Otimista', color: C.green, dash: 1, values: P[2][13].slice(0, hz) }] }))}
  </div>
  ${section('Premissas por cenário', `<div class="tw"><table><thead><tr><th>Premissa (%)</th>${SCEN.map((s) => `<th class="r">${s}</th>`).join('')}</tr></thead><tbody>
      <tr><td>Receitas potenciais consideradas (% do valor ponderado)</td>${[0, 1, 2].map((s) => `<td class="r">${pin('pot', s)}</td>`).join('')}</tr>
      <tr><td>Ajuste nas receitas recorrentes</td>${[0, 1, 2].map((s) => `<td class="r">${pin('ajr', s)}</td>`).join('')}</tr>
      <tr><td>Ajuste nas despesas fixas</td>${[0, 1, 2].map((s) => `<td class="r">${pin('ajf', s)}</td>`).join('')}</tr>
      <tr><td>Fator sobre a média de despesas variáveis</td>${[0, 1, 2].map((s) => `<td class="r">${pin('fv', s)}</td>`).join('')}</tr>
    </tbody></table></div>
    <div class="row2"><label class="fld"><span>Despesa variável mensal PF (vazio = média: ${brl0(M.IND.P.varHist)})</span><input type="number" step="50" data-setting="varManualP" value="${M.S.varManualP ?? ''}"></label>
    <label class="fld"><span>Despesa variável mensal PJ (vazio = média: ${brl0(M.IND.E.varHist)})</span><input type="number" step="50" data-setting="varManualE" value="${M.S.varManualE ?? ''}"></label></div>`)}
  ${section('Detalhamento mês a mês', `<div class="seg mb">${scBtns}</div><div class="tw"><table class="wide proj"><thead><tr><th>${SCEN[sh]}</th>${js.map((j) => `<th class="r">${mLabel(M.cur + j)}</th>`).join('')}</tr></thead><tbody>${rowsHtml}
    <tr class="sep"><td colspan="${hz + 1}">Investimentos planejados (editável, vale para todos os cenários)</td></tr>${invRow('P', 'Pessoal')}${invRow('E', 'Empresarial')}</tbody></table></div>`)}`;
}

// ======================================================================= RECORRENTES
export function recorrentes({ M, ui }) {
  const R = M.recurring;
  const tot = (o, t) => R.filter((r) => r.status === 'Ativa' && r.origem === o && r.tipo === t).reduce((s, r) => s + r.mensal, 0);
  const js = Array.from({ length: 12 }, (_, j) => j);
  return `${toolbar(ui, { month: false, view: false, extra: btnNew('recurring', 'Recorrente') })}
  <div class="kgrid">
    ${kpi('Despesas fixas PF / mês', brl0(tot('Pessoal', 'Despesa')), 'equivalente mensal')}
    ${kpi('Despesas fixas PJ / mês', brl0(tot('Empresarial', 'Despesa')), 'equivalente mensal')}
    ${kpi('Receitas recorrentes PJ / mês', brl0(tot('Empresarial', 'Receita')), 'retainers e contratos')}
    ${kpi('Transferências PJ → PF / mês', brl0(R.filter((r) => r.status === 'Ativa' && r.tipo === 'Transferência').reduce((s, r) => s + r.mensal, 0)), 'pró-labore e lucros')}
  </div>
  ${section('Compromissos e receitas recorrentes', table([
    { label: 'Nome', get: (r) => `<b>${esc(r.nome)}</b><small>${esc(r.cat || '')} · ${r.origem === 'Empresarial' ? 'PJ' : 'PF'}</small>`, html: 1 },
    { label: 'Tipo', get: (r) => r.tipo }, { label: 'Valor', get: (r) => n(r.valor), fmt: brl, num: 1 },
    { label: 'Frequência', get: (r) => r.freq }, { label: 'Dia', get: (r) => r.dia || '', num: 1 },
    { label: 'Reajuste', get: (r) => n(r.reajuste), fmt: (x) => pct(x, 1), num: 1 },
    { label: 'Próxima', get: (r) => dBR(r.proxima) }, { label: 'Mensal equiv.', get: (r) => r.mensal, fmt: brl, num: 1 },
    { label: 'Lançado no mês?', get: (r) => (r.lancadoMes ? '<span class="chip green">Sim</span>' : '<span class="chip gray">Não</span>'), html: 1 },
    { label: 'Status', get: (r) => r.status },
  ], R, { onRow: (r) => r.id }))}
  ${section('Previsão automática (ainda não lançado)', `<div class="tw"><table class="wide"><thead><tr><th>Nome</th>${js.map((j) => `<th class="r">${mLabel(M.cur + j)}</th>`).join('')}</tr></thead><tbody>${R.filter((r) => r.grid.some((x) => x)).map((r) => `<tr><td>${esc(r.nome)}</td>${js.map((j) => `<td class="r blue">${brl0(r.grid[j])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)}
  <p class="note">Para não duplicar: ao pagar, lance com a <b>mesma descrição</b> do nome acima e a competência no mês — a previsão daquele mês some sozinha.</p>`;
}

// ======================================================================= CARTÕES
export function cartoes({ M, ui }) {
  const alert = n(M.S.alertaCartao || 0.8);
  const cards = M.cards.map((c) => `<div class="ccard"><div class="cc-h"><b>${esc(c.nome)}</b><small>${c.origem === 'Empresarial' ? 'PJ' : 'PF'} · fecha dia ${c.fechamento} · vence dia ${c.vencimento}</small><button class="icon sm" data-act="edit" data-kind="card" data-id="${c.id}">✎</button></div>
    ${bar(c.uso, c.uso >= 1 ? 'red' : c.uso >= alert ? 'amber' : 'blue')}
    <div class="cc-g"><span>Fatura em aberto<b>${brl(c.devedor)}</b></span><span>Parcelas futuras<b>${brl(c.futuras)}</b></span><span>Limite disponível<b class="${c.disponivel < 0 ? 'neg' : ''}">${brl(c.disponivel)}</b></span><span>Uso do limite<b>${pct(c.uso)}</b></span></div></div>`).join('');
  const js = Array.from({ length: 6 }, (_, j) => j);
  return `${toolbar(ui, { month: false, view: false, extra: btnNew('installment', 'Compra parcelada') + btnNew('card', 'Cartão') })}
  <div class="ccards">${cards || '<p class="empty">Cadastre seus cartões.</p>'}</div>
  ${section('Previsão das próximas faturas', table([{ label: 'Cartão', get: (c) => c.nome }, ...js.map((j) => ({ label: mLabel(M.cur + j), get: (c) => c.faturas[j], fmt: brl0, num: 1 })), { label: 'Total', get: (c) => c.faturas.reduce((a, b) => a + b, 0), fmt: brl0, num: 1, cls: 'b' }], M.cards))}
  ${section('Compras parceladas', table([
    { label: 'Compra', get: (p) => `<b>${esc(p.desc)}</b><small>${esc(p.cat)} · ${esc(p.cartao)}</small>${p.revisar ? '<span class="chip blue">Revisar</span>' : ''}`, html: 1 },
    { label: 'Data', get: (p) => dBR(p.data) }, { label: 'Total', get: (p) => n(p.total), fmt: brl, num: 1 },
    { label: 'Parcela', get: (p) => p.parc, fmt: brl, num: 1 }, { label: 'Pagas', get: (p) => `${p.billed}/${p.n}`, num: 1 },
    { label: 'Restantes', get: (p) => p.remaining, num: 1 }, { label: 'Pendente', get: (p) => p.pend, fmt: brl, num: 1 },
    { label: '1ª → última', get: (p) => `${mLabel(p.first)} → ${mLabel(p.last)}` },
    { label: 'Situação', get: (p) => p.situacao, cls: (p) => (p.situacao === 'Quitada' ? 'green' : '') },
  ], M.parcels, { onRow: (p) => p.id, empty: 'Nenhuma compra parcelada.' }))}
  <p class="note">Compras parceladas ficam só aqui (não em Lançamentos). Cada parcela vira despesa no mês da fatura. O pagamento da fatura é uma transferência (conta → cartão), nunca uma despesa nova.</p>`;
}

// ======================================================================= CONTAS E PATRIMÔNIO
export function contas({ M, D, ui }) {
  const I = M.IND;
  const lines = [['Disponível (contas, carteiras, espécie)', 'disp'], ['Reservado', 'res'], ['Investido', 'inv'], ['(−) Faturas de cartão', 'cart'],
    ['Saldo financeiro líquido', 'saldoAtual', 1], ['(+) Outros ativos', 'outAt'], ['(−) Dívidas e passivos', 'div'], ['Patrimônio líquido', 'pl', 1],
    ['Valores comprometidos', 'comprometido'], ['Livre após compromissos', 'livre']];
  const ms = Array.from({ length: 24 }, (_, k) => M.cur - 23 + k);
  return `${toolbar(ui, { month: false, view: false, extra: btnNew('account', 'Conta') + btnNew('asset', 'Ativo / dívida') })}
  <div class="g2">
    ${section('Resumo patrimonial', `<div class="tw"><table><thead><tr><th></th><th class="r">Pessoal</th><th class="r">Empresarial</th><th class="r">Consolidado</th></tr></thead><tbody>${lines.map(([l, k, b]) => `<tr class="${b ? 'b' : ''}"><td>${l}</td>${['P', 'E', 'C'].map((v) => `<td class="r ${I[v][k] < -0.5 ? 'neg' : ''}">${brl(I[v][k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)}
    ${section('Evolução patrimonial — 24 meses', chart({ type: 'line', zero: false, labels: ms.map(mLabel), series: [{ label: 'Pessoal', color: C.green, dash: 1, values: ms.map((x) => M.at('P', 'patr', x)) }, { label: 'Empresarial', color: C.blue, dash: 1, values: ms.map((x) => M.at('E', 'patr', x)) }, { label: 'Consolidado', color: C.ink, values: ms.map((x) => M.at('C', 'patr', x)) }] }))}
  </div>
  ${section('Contas, carteiras, investimentos e reservas', table([
    { label: 'Conta', get: (a) => `<b>${esc(a.nome)}</b><small>${esc(a.tipo)} · ${a.origem === 'Empresarial' ? 'PJ' : 'PF'}</small>`, html: 1 },
    { label: 'Classe', get: (a) => a.classe }, { label: 'Saldo inicial', get: (a) => n(a.saldoInicial), fmt: brl, num: 1 },
    { label: 'Receitas', get: (a) => a.rec, fmt: brl, num: 1 }, { label: 'Despesas', get: (a) => a.desp, fmt: brl, num: 1 },
    { label: 'Transf. recebidas', get: (a) => a.tin, fmt: brl, num: 1 }, { label: 'Transf. enviadas', get: (a) => a.tout, fmt: brl, num: 1 },
    { label: 'Saldo atual', get: (a) => a.saldo, fmt: brl, num: 1, cls: (a) => 'b ' + (a.saldo < 0 ? 'neg' : '') },
    { label: 'Part.', get: (a) => a.part, fmt: (x) => pct(x, 1), num: 1 },
  ], M.accounts, { onRow: (a) => a.id, foot: ['Total', '', '', '', '', '', '', M.accounts.reduce((s, a) => s + a.saldo, 0), ''] }))}
  ${section('Outros ativos, dívidas e passivos', table([
    { label: 'Descrição', get: (a) => a.desc }, { label: 'Tipo', get: (a) => a.tipo, cls: (a) => (a.tipo === 'Passivo' ? 'neg' : '') },
    { label: 'Origem', get: (a) => a.origem }, { label: 'Valor atual', get: (a) => n(a.valor), fmt: brl, num: 1 }, { label: 'Registro', get: (a) => dBR(a.data) },
  ], D.asset, { onRow: (a) => a.id, empty: 'Imóveis, veículos, equipamentos, financiamentos…' }))}`;
}

// ======================================================================= METAS
export function metas({ M, ui }) {
  const G = M.goals;
  const cards = G.map((g) => `<div class="goal click" data-act="edit" data-kind="goal" data-id="${g.id}">
    <div class="g-h"><b>${esc(g.nome)}</b><span class="chip ${g.status === 'Atrasada' ? 'red' : g.status === 'Concluída' ? 'green' : 'gray'}">${g.status}</span></div>
    <small>${esc(g.categoria || '')} · ${g.tipo === 'Empresarial' ? 'PJ' : 'PF'} · prioridade ${esc(g.prioridade || '—')}${g.prazo ? ' · até ' + dBR(g.prazo) : ''}</small>
    ${bar(g.pct, g.status === 'Atrasada' ? 'red' : g.status === 'Concluída' ? 'green' : 'blue')}
    <div class="cc-g"><span>Acumulado<b>${brl0(g.acum)}</b></span><span>Necessário<b>${brl0(g.alvo)}</b></span><span>Falta<b>${brl0(g.rest)}</b></span><span>Aporte/mês<b>${brl0(g.aporte)}</b></span><span>Concluído<b>${pct(g.pct)}</b></span></div></div>`).join('');
  const tot = G.reduce((s, g) => s + n(g.alvo), 0), acc = G.reduce((s, g) => s + g.acum, 0);
  return `${toolbar(ui, { month: false, view: false, extra: btnNew('goal', 'Meta') })}
  <div class="kgrid">
    ${kpi('Total necessário', brl0(tot), `${G.length} metas`)}
    ${kpi('Total acumulado', brl0(acc), pct(tot ? acc / tot : 0) + ' do total')}
    ${kpi('Aporte mensal necessário', brl0(G.filter((g) => g.status !== 'Concluída').reduce((s, g) => s + g.aporte, 0)), 'para cumprir os prazos')}
    ${kpi('Metas atrasadas', `<span class="${G.some((g) => g.status === 'Atrasada') ? 'neg' : ''}">${G.filter((g) => g.status === 'Atrasada').length}</span>`, '')}
  </div>
  <div class="goals">${cards || '<p class="empty">Crie sua primeira meta.</p>'}</div>
  <p class="note">Metas com "Incluir aportes na projeção = Sim" entram como saída mensal na projeção até o prazo.</p>`;
}

// ======================================================================= FECHAMENTO
export function fechamento({ M, D, ui }) {
  const v = ui.v;
  const notes = Object.fromEntries(D.note.map((x) => [x.month, x]));
  const months = []; for (let m = M.cur; m >= M.iniM; m--) months.push(m);
  const row = (m) => {
    const rec = M.at(v, 'recReal', m), desp = M.at(v, 'despReal', m), res = rec - desp, orc = m >= M.iniM ? M.IND[v].orcDesp : 0;
    return { m, ini: M.at(v, 'saldo', m) - res, recPrev: M.at(v, 'recPrev', m), rec, despPrev: M.at(v, 'despPrev', m), desp, res, orc, eco: orc ? orc - desp : 0, tx: rec ? res / rec : 0, fim: M.at(v, 'saldo', m), varRes: res - (M.at(v, 'recReal', m - 1) - M.at(v, 'despReal', m - 1)) };
  };
  const A = ui.cmpA ?? M.cur - 12, B = ui.cmpB ?? M.cur - 1;
  const ra = row(A), rb = row(B);
  const opts = (sel) => { let o = ''; for (let m = M.cur + 12; m >= M.iniM - 12; m--) o += `<option value="${m}" ${m === sel ? 'selected' : ''}>${mLabel(m)}</option>`; return o; };
  const cmpRows = [['Receitas realizadas', 'rec'], ['Despesas realizadas', 'desp'], ['Resultado', 'res'], ['Taxa de economia', 'tx', 1], ['Orçamento de despesas', 'orc'], ['Economia vs orçamento', 'eco'], ['Saldo final', 'fim']];
  return `${toolbar(ui, { month: false })}
  ${section('Comparar dois meses', `<div class="row2"><label class="fld"><span>Mês A</span><select data-setui="cmpA">${opts(A)}</select></label><label class="fld"><span>Mês B</span><select data-setui="cmpB">${opts(B)}</select></label></div>
   <div class="tw"><table><thead><tr><th></th><th class="r">${mLabel(A)}</th><th class="r">${mLabel(B)}</th><th class="r">Variação</th><th class="r">Var. %</th></tr></thead><tbody>${cmpRows.map(([l, k, p]) => {
     const f = p ? (x) => pct(x, 1) : brl; const d = rb[k] - ra[k];
     return `<tr><td>${l}</td><td class="r">${f(ra[k])}</td><td class="r">${f(rb[k])}</td><td class="r ${sign(d)}">${p ? pct(d, 1) : brl(d)}</td><td class="r">${!p && ra[k] ? pct(d / Math.abs(ra[k]), 1) : ''}</td></tr>`;
   }).join('')}</tbody></table></div>`)}
  ${section('Resumo de cada mês', `<div class="tw"><table class="wide"><thead><tr><th>Mês</th><th class="r">Saldo inicial</th><th class="r">Rec. previstas</th><th class="r">Rec. realizadas</th><th class="r">Desp. previstas</th><th class="r">Desp. realizadas</th><th class="r">Resultado</th><th class="r">Dif. planejado</th><th class="r">Economia vs orç.</th><th class="r">Taxa econ.</th><th class="r">Saldo final</th><th>Observações sobre o mês</th></tr></thead><tbody>${months.map((m) => {
    const r = row(m);
    return `<tr class="${m === M.cur ? 'curm' : ''}"><td class="b">${mLabel(m)}${m === M.cur ? ' <small>em curso</small>' : ''}</td><td class="r">${brl0(r.ini)}</td><td class="r">${brl0(r.recPrev)}</td><td class="r">${brl0(r.rec)}</td><td class="r">${brl0(r.despPrev)}</td><td class="r">${brl0(r.desp)}</td><td class="r b ${sign(r.res)}">${brl0(r.res)}</td><td class="r ${sign((r.rec - r.recPrev) + (r.despPrev - r.desp))}">${brl0((r.rec - r.recPrev) + (r.despPrev - r.desp))}</td><td class="r ${sign(r.eco)}">${brl0(r.eco)}</td><td class="r">${pct(r.tx, 1)}</td><td class="r b">${brl0(r.fim)}</td><td><input class="cell note-in" data-note="${m}" value="${esc(notes[m]?.texto || '')}" placeholder="Anotar…"></td></tr>`;
  }).join('')}</tbody></table></div>`)}
  <p class="note">Rotina de fechamento: confira se os itens do mês estão Pago/Recebido, trate os alertas e registre uma observação.</p>`;
}

// ======================================================================= RESUMO ANUAL
export function anual({ M, D, ui }) {
  const v = ui.v, y = ui.ano || Math.floor(M.cur / 12), yc = ui.anoCmp || y - 1;
  const ms = (yy) => Array.from({ length: 12 }, (_, k) => yy * 12 + k);
  const A = ms(y), B = ms(yc);
  const lastIdx = (yy) => (yy < Math.floor(M.cur / 12) ? 11 : yy === Math.floor(M.cur / 12) ? M.cur % 12 : 11);
  const elapsed = Math.max(1, (y === Math.floor(M.cur / 12) ? (M.cur % 12) + 1 : 12) - (Math.floor(M.iniM / 12) === y ? M.iniM % 12 : 0));
  const resOp = (x) => M.atE('fat', x) - M.atE('despComp', x) - M.atE('proLab', x);
  const defs = [
    ['Receitas', (x) => M.at(v, 'recReal', x)], ['Despesas', (x) => M.at(v, 'despReal', x)],
    ['Resultado', (x) => M.at(v, 'recReal', x) - M.at(v, 'despReal', x), 'b'],
    ['Saldo final', (x) => M.at(v, 'saldo', x), 'b', 'last'], ['Patrimônio líquido', (x) => M.at(v, 'patr', x), '', 'last'],
    ['Faturamento empresarial', (x) => M.atE('fat', x)], ['Resultado operacional (PJ)', resOp], ['Pró-labore', (x) => M.atE('proLab', x)],
    ['Economia pessoal (resultado PF)', (x) => M.at('P', 'recReal', x) - M.at('P', 'despReal', x)],
    ['Orçamento de despesas', (x) => (x >= M.iniM ? M.IND[v].orcDesp : 0)],
  ];
  const agg = (f, months, kind, yy) => (kind === 'last' ? f(months[lastIdx(yy)]) : months.reduce((s, x) => s + f(x), 0));
  const body = defs.map(([l, f, cls, kind]) => {
    const vals = A.map(f), tot = agg(f, A, kind, y), cmp = agg(f, B, kind, yc);
    const g = cmp ? (tot - cmp) / Math.abs(cmp) : null;
    return `<tr class="${cls || ''}"><td>${l}</td>${vals.map((x) => `<td class="r ${x < -0.5 ? 'neg' : ''}">${brl0(x)}</td>`).join('')}<td class="r b">${brl0(tot)}</td><td class="r">${kind === 'last' ? '' : brl0(tot / elapsed)}</td><td class="r mut">${brl0(cmp)}</td><td class="r ${g === null ? '' : g < 0 ? 'neg' : 'pos'}">${g === null ? '' : pct(g, 1)}</td></tr>`;
  }).join('');
  const recT = A.reduce((s, x) => s + M.at(v, 'recReal', x), 0), despT = A.reduce((s, x) => s + M.at(v, 'despReal', x), 0);
  const cats = [];
  for (const c of D.category) if (c.tipo === 'Despesa' && (v === 'C' || c.origem === ORIG[v])) {
    const val = M.catSpend(c.origem, 'Despesa', c.nome, y * 12, y * 12 + 11);
    if (val > 0.5) cats.push({ label: c.nome + (v === 'C' ? (c.origem === 'Empresarial' ? ' · PJ' : ' · PF') : ''), value: val });
  }
  cats.sort((a, b) => b.value - a.value);
  const years = []; for (let yy = Math.floor(M.iniM / 12) - 1; yy <= Math.floor(M.cur / 12) + 2; yy++) years.push(yy);
  const ysel = (k, val) => `<select data-setui="${k}">${years.map((yy) => `<option ${yy === val ? 'selected' : ''}>${yy}</option>`).join('')}</select>`;
  return `${toolbar(ui, { month: false, extra: `<label class="inl">Ano ${ysel('ano', y)}</label><label class="inl">comparar com ${ysel('anoCmp', yc)}</label>` })}
  <div class="kgrid">
    ${kpi(`Receitas ${y}`, brl0(recT), `média ${brl0(recT / elapsed)}/mês`)}
    ${kpi(`Despesas ${y}`, brl0(despT), `média ${brl0(despT / elapsed)}/mês`)}
    ${kpi('Resultado acumulado', `<span class="${sign(recT - despT)}">${brl0(recT - despT)}</span>`, `Taxa de economia ${pct(recT ? (recT - despT) / recT : 0, 1)}`)}
    ${kpi('Patrimônio líquido', brl0(M.at(v, 'patr', A[lastIdx(y)])), `fim de ${y} (ou mês atual)`)}
  </div>
  ${section(`${y} mês a mês`, `<div class="tw"><table class="wide"><thead><tr><th>Indicador</th>${MESES.map((x) => `<th class="r">${x}</th>`).join('')}<th class="r">Total</th><th class="r">Média</th><th class="r">${yc}</th><th class="r">Cresc.</th></tr></thead><tbody>${body}</tbody></table></div>`)}
  <div class="g2">
    ${section('Receitas × despesas', chart({ labels: MESES, series: [{ label: 'Receitas', color: C.green, values: A.map((x) => M.at(v, 'recReal', x)) }, { label: 'Despesas', color: C.red, values: A.map((x) => M.at(v, 'despReal', x)) }] }))}
    ${section(`Resultado: ${y} × ${yc}`, chart({ labels: MESES, series: [{ label: String(yc), color: 'var(--line2)', values: B.map((x) => M.at(v, 'recReal', x) - M.at(v, 'despReal', x)) }, { label: String(y), color: C.ink, values: A.map((x) => M.at(v, 'recReal', x) - M.at(v, 'despReal', x)) }] }))}
    ${section('Categorias com maiores gastos no ano', hbars(cats.slice(0, 10)))}
  </div>`;
}

// ======================================================================= AJUSTES
export function ajustes({ M, D, ui }) {
  const tab = ui.atab || 'params';
  const tabs = [['params', 'Parâmetros'], ['account', 'Contas'], ['card', 'Cartões'], ['category', 'Categorias'], ['subcategory', 'Subcategorias'], ['client', 'Clientes'], ['bancos', 'Bancos e integrações'], ['sync', 'Conexão e backup']];
  const S = M.S;
  const cfg = getCfg();
  let body = '';
  if (tab === 'params') {
    const p = (k, label, type, hint = '', step = 'any') => `<label class="fld"><span>${label}</span><input data-setting="${k}" data-type="${type}" type="${type === 'date' ? 'date' : 'number'}" step="${step}" value="${type === 'pct' ? (n(S[k]) * 100) : S[k] ?? ''}">${hint ? `<small>${hint}</small>` : ''}</label>`;
    body = `<div class="grid-form">
      ${p('dataInicio', 'Data de início do controle', 'date', 'Os saldos iniciais das contas valem para esta data.')}
      ${p('refDate', 'Data de referência (vazio = hoje)', 'date', 'Só para simular outra data.')}
      ${p('aliquota', 'Alíquota média de impostos PJ (%)', 'pct', 'Usada na projeção. Não cadastre o DAS como recorrente.')}
      ${p('saldoMin', 'Saldo mínimo de segurança (R$)', 'num')}
      ${p('mesesReserva', 'Meses de despesas desejados na reserva', 'num', '', '1')}
      ${p('alertaCartao', 'Alerta de uso do cartão a partir de (%)', 'pct')}
      ${p('alertaOrc', 'Alerta de orçamento a partir de (%)', 'pct')}
      ${p('mesesHist', 'Meses de histórico para média de variáveis', 'num', '', '1')}
      <label class="fld full"><span>Formas de pagamento (uma por linha)</span><textarea rows="4" data-setting="formas" data-type="lines">${esc((S.formas?.length ? S.formas : ['Pix', 'Débito', 'Cartão de crédito', 'Boleto', 'Débito automático', 'Transferência (TED)', 'Dinheiro']).join('\n'))}</textarea></label>
    </div><p class="note">As alterações são salvas automaticamente.</p>`;
  } else if (tab === 'bancos') {
    body = bancosTab(D);
  } else if (tab === 'sync') {
    const st = state.mode === 'cloud' ? (state.user ? `Conectado ao Supabase como <b>${esc(state.user.email)}</b>` : 'Supabase configurado — faça login.') : state.mode === 'local' ? 'Modo local: os dados ficam só neste navegador.' : 'Não configurado';
    body = `<p>${st}</p>${state.lastError ? `<p class="neg">${esc(state.lastError)}</p>` : ''}
    <p class="mut">Alterações aguardando envio: ${state.pending()}</p>
    <div class="btns">
      ${state.mode === 'cloud' && state.user ? '<button class="btn" data-act="syncnow">Sincronizar agora</button><button class="btn ghost" data-act="logout">Sair</button>' : ''}
      <button class="btn ghost" data-act="setup">${state.mode === 'cloud' ? 'Trocar projeto Supabase' : 'Conectar ao Supabase'}</button>
    </div>
    <h3 class="sub">Backup</h3>
    <div class="btns"><button class="btn" data-act="export">Exportar backup (JSON)</button><button class="btn" data-act="exportcsv">Exportar lançamentos (CSV/Excel)</button><label class="btn ghost">Importar backup<input type="file" accept=".json" data-act="import" hidden></label></div>
    <h3 class="sub">Dados</h3>
    <div class="btns"><button class="btn ghost" data-act="demo">Carregar dados de exemplo</button><button class="btn danger" data-act="wipe">Apagar todos os dados</button></div>
    <p class="note">Projeto Supabase: ${esc(cfg.url || '—')}</p>`;
  } else {
    const k = tab;
    const colsBy = {
      account: [{ label: 'Nome', get: (r) => r.nome }, { label: 'Origem', get: (r) => r.origem }, { label: 'Tipo', get: (r) => r.tipo }, { label: 'Saldo inicial', get: (r) => n(r.saldoInicial), fmt: brl, num: 1 }],
      card: [{ label: 'Cartão', get: (r) => r.nome }, { label: 'Origem', get: (r) => r.origem }, { label: 'Limite', get: (r) => n(r.limite), fmt: brl, num: 1 }, { label: 'Fecha', get: (r) => r.fechamento, num: 1 }, { label: 'Vence', get: (r) => r.vencimento, num: 1 }, { label: 'Conta de pagamento', get: (r) => r.contaPagamento || '' }],
      category: [{ label: 'Categoria', get: (r) => r.nome }, { label: 'Tipo', get: (r) => r.tipo }, { label: 'Origem', get: (r) => r.origem }, { label: 'Orçamento mensal', get: (r) => n(r.orcamento), fmt: brl, num: 1 }, { label: 'Obs.', get: (r) => r.obs || '' }],
      subcategory: [{ label: 'Categoria', get: (r) => r.categoria }, { label: 'Subcategoria', get: (r) => r.nome }],
      client: [{ label: 'Nome', get: (r) => r.nome }, { label: 'Tipo', get: (r) => r.tipo }],
    };
    const rows = [...D[k]].sort((a, b) => (a.tipo || '').localeCompare(b.tipo || '') || (a.origem || '').localeCompare(b.origem || '') || (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
    body = `<div class="btns">${btnNew(k, { account: 'Conta', card: 'Cartão', category: 'Categoria', subcategory: 'Subcategoria', client: 'Cliente / fornecedor' }[k])}</div>${table(colsBy[k], rows, { onRow: (r) => r.id })}
    ${k === 'category' ? '<p class="note">As categorias internas (Pró-labore, Distribuição de lucros, Aporte na empresa, Transferência entre contas, Pagamento de fatura) não devem ser renomeadas.</p>' : ''}`;
  }
  return `<div class="tabs">${tabs.map(([k, l]) => `<button data-setui="atab" data-val="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>${section(tabs.find((t) => t[0] === tab)[1], body)}`;
}

function bancosTab(D) {
  const cloud = state.mode === 'cloud' && state.user;
  const when = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  const links = D.banklink.map((l) => {
    const u = l.ultimo;
    const res = !u ? 'Ainda não sincronizado' : u.erros?.length ? `<span class="neg">${esc(u.erros.join(' · '))}</span>` : `${u.novos} novo(s)${u.parcelados ? `, ${u.parcelados} parcelada(s)` : ''}${u.duplicados ? `, ${u.duplicados} já lançado(s)` : ''}`;
    const contas = Object.values(l.contas || {}).filter(Boolean);
    return `<div class="bank" data-act="bankedit" data-id="${l.id}"><div><b>${esc(l.nome)}</b><small>${contas.length ? esc(contas.join(' · ')) : '<span class="neg">nenhuma conta vinculada</span>'}</small></div>
      <div class="r"><small>Última busca: ${when(u?.em)}</small><small>${res}</small></div></div>`;
  }).join('');
  const targets = [...D.account.map((a) => a.nome), ...D.card.map((c) => c.nome)].filter(Boolean);
  const tok = D.exporttoken[0];
  const off = '<p class="note">Disponível com o app conectado ao Supabase e logado.</p>';
  return `<h3 class="sub">Open Finance — busca automática nos bancos</h3>
    <p class="mut">Pelo <b>Meu Pluggy</b> (gratuito para uso pessoal, até 5 conexões), o app busca as transações das suas contas e cartões automaticamente. Elas entram como <b>“A revisar”</b>: você confere a categoria e o app aprende para as próximas.</p>
    ${cloud ? `${links ? `<div class="banks">${links}</div>` : '<p class="empty">Nenhuma conexão bancária ainda.</p>'}
    <div class="btns"><button class="btn primary" data-act="banknew">+ Conexão bancária</button>${links ? '<button class="btn" data-act="banksync">Buscar transações agora</button>' : ''}<button class="btn ghost" data-act="bankping">Testar configuração</button><button class="btn ghost" data-act="bankcron">Busca automática (agendamento)</button></div>` : off}
    <h3 class="sub">Importar extrato (OFX ou CSV)</h3>
    <p class="mut">Funciona com qualquer banco, sem configurar nada: baixe o extrato no app/site do banco (OFX ou CSV) e importe aqui. Nada é importado duas vezes, mesmo que os arquivos se sobreponham.</p>
    ${targets.length ? `<div class="btns"><select id="stmtTarget" aria-label="Conta do extrato">${targets.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
      <label class="btn">Escolher arquivo…<input type="file" accept=".ofx,.csv,.txt,.qfx" data-act="stmt" hidden></label></div>` : '<p class="note">Cadastre primeiro a conta ou o cartão (abas Contas e Cartões).</p>'}
    <h3 class="sub">Histórico da planilha antiga</h3>
    <p class="mut">Traz os lançamentos que você registrou na sua planilha pessoal antes de começar a usar o app, e cria as contas fixas (salário, plano de saúde, assinaturas…) como recorrentes para a previsão.</p>
    <div class="btns"><label class="btn">Importar histórico (.json)…<input type="file" accept=".json" data-act="hist" hidden></label></div>
    <h3 class="sub">Google Sheets</h3>
    <p class="mut">A planilha copia automaticamente os dados do app (a cada 15 minutos). Gere uma chave e cole no script da planilha — passo a passo no guia <b>BANCOS-E-PLANILHA.md</b>.</p>
    ${cloud ? `<p>${tok ? `Chave ativa, criada em ${when(tok.criado)}.` : 'Nenhuma chave gerada.'}</p>
    <div class="btns"><button class="btn" data-act="sheettoken">${tok ? 'Gerar nova chave (a antiga para de funcionar)' : 'Gerar chave da planilha'}</button>${tok ? '<button class="btn ghost danger" data-act="sheetrevoke">Revogar</button>' : ''}</div>
    <p class="note">Endereço da função: <code>${esc(functionsUrl() || '—')}</code></p>` : off}`;
}

// ======================================================================= AJUDA
export function ajuda() {
  const b = (t, items) => `<section class="card"><h2>${t}</h2><ul class="help">${items.map((i) => `<li>${i}</li>`).join('')}</ul></section>`;
  return `<div class="help-grid">
  ${b('Como funciona', ['Tudo nasce em <b>Lançamentos</b>; os demais painéis são calculados a partir deles, para qualquer mês e ano.', 'Use os botões <b>Pessoal / Empresa / Consolidado</b> e as setas de mês no topo de cada tela.', 'Os dados ficam no seu Supabase e sincronizam entre computador e celular. Sem internet, o app continua funcionando e envia as alterações depois.'])}
  ${b('1. Configure (Ajustes)', ['Defina a <b>data de início do controle</b>.', 'Cadastre contas, carteiras, investimentos e reservas com o <b>saldo inicial</b> naquela data.', 'Cadastre cartões com dia de fechamento e vencimento.', 'Revise categorias e o orçamento mensal de cada uma.'])}
  ${b('2. Registre o dia a dia', ['Toque em <b>+</b> para lançar. Ao pagar/receber, use o botão ✓ — data e valor realizados são preenchidos sozinhos.', 'Compras no cartão à vista: tipo Despesa, conta = o cartão, status Pago.', 'A etiqueta de alerta avisa: vencido, atrasado, possível duplicado, dados faltando.'])}
  ${b('3. Transferências internas (sem duplicar)', ['<b>Pró-labore</b> e <b>distribuição de lucros</b>: uma linha só, tipo Transferência, conta PJ → conta PF. Vira receita no Pessoal, saída na Empresa e some do Consolidado.', '<b>Aporte na empresa</b>: transferência PF → PJ.', 'Aplicar na reserva ou investir: categoria Transferência entre contas.', '<b>Pagar a fatura</b>: categoria Pagamento de fatura, conta corrente → cartão. Não é despesa nova.'])}
  ${b('4. Recorrentes, parcelas e projetos', ['Recorrentes alimentam a previsão de 36 meses; lance o pagamento com a <b>mesma descrição</b> e a previsão do mês sai.', 'Compras parceladas ficam só em <b>Cartões</b>; cada parcela vira despesa no mês da fatura.', 'Em <b>Projetos</b>, contratos viram receita confirmada e propostas entram ponderadas pela probabilidade. Ao receber, lance com o campo Projeto preenchido.'])}
  ${b('5. Acompanhe e feche o mês', ['<b>Projeção</b>: 3 cenários com premissas editáveis, 12/24/36 meses; saldo negativo em vermelho.', '<b>Fechamento</b>: confira o mês, trate os alertas e anote o que aconteceu. Compare quaisquer dois meses.', '<b>Anual</b>: 12 meses lado a lado e comparação entre anos. Não é preciso criar nada novo a cada ano.'])}
  ${b('Instalar no computador e no celular', ['<b>Computador</b> (Chrome/Edge): ícone de instalar na barra de endereço, ou menu ⋮ → Instalar app.', '<b>Android</b> (Chrome): menu ⋮ → Adicionar à tela inicial / Instalar app.', '<b>iPhone</b> (Safari): botão Compartilhar → Adicionar à Tela de Início.'])}
  </div>`;
}
