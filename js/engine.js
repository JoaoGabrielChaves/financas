// Motor de cálculo — mesma lógica validada na planilha (regime de caixa, eliminação de transferências
// internas no consolidado, recorrentes e projetos sem duplicidade, parcelas na fatura).
export const PL = 'Pró-labore', DL = 'Distribuição de lucros', AP = 'Aporte na empresa';
export const VIEWS = ['P', 'E', 'C'];
export const VIEW_NAME = { P: 'Pessoal', E: 'Empresarial', C: 'Consolidado' };
export const SCEN = ['Conservador', 'Realista', 'Otimista'];
export const H = 36; // meses de projeção
const ORIG = { P: 'Pessoal', E: 'Empresarial' };
export const isPaid = (s) => s === 'Pago' || s === 'Recebido';
export const isOpen = (s) => !(s === 'Pago' || s === 'Recebido' || s === 'Cancelado');
const n = (x) => (x === null || x === undefined || x === '' || isNaN(+x) ? 0 : +x);
export const mi = (d) => (+d.slice(0, 4)) * 12 + (+d.slice(5, 7)) - 1;      // índice de mês
export const miDate = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`;
export const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const origOk = (v, o) => v === 'C' || o === ORIG[v];
const FREQ = { Mensal: 1, Bimestral: 2, Trimestral: 3, Semestral: 6, Anual: 12 };
const PROJ_CONF = ['Contratado', 'Em andamento', 'Concluído'];

/** efeito de caixa de um lançamento numa visão: +entrada, −saída, 0 */
export function effect(t, v, amount) {
  const a = amount;
  if (t.tipo === 'Receita') return origOk(v, t.origem) ? a : 0;
  if (t.tipo === 'Despesa') return origOk(v, t.origem) ? -a : 0;
  if (t.tipo === 'Transferência') {
    if (t.cat === PL || t.cat === DL) return v === 'P' ? a : v === 'E' ? -a : 0;
    if (t.cat === AP) return v === 'P' ? -a : v === 'E' ? a : 0;
  }
  return 0;
}
const isInternalFix = (t) => t.tipo === 'Transferência' && (t.cat === PL || t.cat === DL || t.cat === AP);

export function compute(db) {
  const S = db.settings || {};
  const prem = S.premissas || { pot: [0, 1, 1.3], ajr: [-0.1, 0, 0.05], ajf: [0.05, 0, -0.03], fv: [1.15, 1, 0.9] };
  const hoje = S.refDate || todayISO();
  const cur = mi(hoje);
  const ini = S.dataInicio || hoje.slice(0, 8) + '01';
  const iniM = mi(ini);
  const mesesHist = n(S.mesesHist) || 3;
  const txs = (db.tx || []).filter((t) => t.desc);
  const cardsBy = Object.fromEntries((db.card || []).map((c) => [c.nome, c]));
  const accBy = Object.fromEntries((db.account || []).map((a) => [a.nome, a]));

  // ---------------- faixa de meses da base
  let maxM = cur + H;
  for (const t of txs) for (const d of [t.comp, t.venc, t.pag]) if (d) maxM = Math.max(maxM, mi(d));
  const m0 = Math.floor(Math.min(iniM, cur) / 12) * 12;
  const N = maxM - m0 + 13;
  const arr = () => new Float64Array(N);
  const per = () => ({ P: arr(), E: arr(), C: arr() });
  const K = (m) => m - m0;

  // ---------------- parcelas
  const parcels = (db.installment || []).filter((p) => p.desc && n(p.n) > 0 && p.data).map((p) => {
    const c = cardsBy[p.cartao] || { fechamento: 1, vencimento: 10 };
    const fech = n(c.fechamento) || 1, venc = n(c.vencimento) || 10;
    const day = +p.data.slice(8, 10);
    const first = mi(p.data) + (day >= fech ? 1 : 0) + (venc <= fech ? 1 : 0);
    const cnt = n(p.n), parc = n(p.total) / cnt, last = first + cnt - 1;
    const billed = Math.max(0, Math.min(cnt, cur - first + 1));
    const ctrl = parc * Math.max(0, Math.min(cnt - 1, cur - first) - Math.max(0, iniM - first) + 1);
    return { ...p, first, last, parc, billed, remaining: cnt - billed, pend: (cnt - billed) * parc, ctrl,
      situacao: cnt - billed === 0 ? 'Quitada' : billed === 0 ? 'A iniciar' : 'Em andamento' };
  });

  // ---------------- séries mensais
  const recReal = per(), despReal = per(), recAb = per(), despAb = per(), despVar = per(), parcM = per();
  const E1 = { fat: arr(), despComp: arr(), impComp: arr(), proLab: arr(), distrib: arr(), aporte: arr(), recebOp: arr(), recRecorr: arr() };
  const catCash = {}; // `${origem}|${tipo}|${cat}` -> Float64Array (caixa)
  const addCat = (key, m, val) => { (catCash[key] ||= arr())[K(m)] += val; };
  const dupKey = {};
  for (const t of txs) {
    const paid = isPaid(t.status), open = isOpen(t.status);
    const k = [t.desc, t.comp, n(t.real), n(t.prev), t.conta || ''].join('|');
    dupKey[k] = (dupKey[k] || 0) + 1;
    if (paid && t.pag && t.pag >= ini) {
      const m = mi(t.pag), a = n(t.real);
      for (const v of VIEWS) {
        const e = effect(t, v, a);
        if (e > 0) recReal[v][K(m)] += e; else if (e < 0) despReal[v][K(m)] -= e;
        if (t.tipo === 'Despesa' && t.classe === 'Variável' && origOk(v, t.origem)) despVar[v][K(m)] += a;
      }
      if (t.tipo === 'Transferência') {
        if (t.cat === PL) E1.proLab[K(m)] += a;
        if (t.cat === DL) E1.distrib[K(m)] += a;
        if (t.cat === AP) E1.aporte[K(m)] += a;
      }
      if (t.tipo === 'Receita' && t.origem === 'Empresarial') {
        E1.recebOp[K(m)] += a;
        if (t.recor && t.recor !== 'Única' && t.recor !== 'Parcelada') E1.recRecorr[K(m)] += a;
      }
      if (t.tipo === 'Receita' || t.tipo === 'Despesa') addCat(`${t.origem}|${t.tipo}|${t.cat}`, m, a);
    }
    if (t.status !== 'Cancelado' && t.comp && t.origem === 'Empresarial') {
      const val = paid ? n(t.real) : n(t.prev), m = mi(t.comp);
      if (t.tipo === 'Receita') E1.fat[K(m)] += val;
      if (t.tipo === 'Despesa') { E1.despComp[K(m)] += val; if (t.cat === 'Impostos') E1.impComp[K(m)] += val; }
    }
    if (open && t.venc) {
      const m = mi(t.venc), a = n(t.prev);
      for (const v of VIEWS) {
        const e = effect(t, v, a);
        if (e > 0 && !(t.tipo === 'Receita' && t.proj)) recAb[v][K(m)] += e;
        else if (e < 0) despAb[v][K(m)] -= e;
      }
    }
  }
  for (const p of parcels) for (let m = p.first; m <= p.last; m++) {
    if (K(m) < 0 || K(m) >= N) continue;
    for (const v of VIEWS) if (origOk(v, p.origem)) parcM[v][K(m)] += p.parc;
    if (m >= iniM && m <= cur) {
      addCat(`${p.origem}|Despesa|${p.cat}`, m, p.parc);
      if (p.origem === 'Empresarial') E1.despComp[K(m)] += p.parc;
    }
  }
  for (const v of VIEWS) for (let m = iniM; m <= cur; m++) if (K(m) >= 0) despReal[v][K(m)] += parcM[v][K(m)];

  // ---------------- contas, cartões, ativos
  const accFlow = {}; // nome -> {rec, desp, tin, tout}
  const fl = (nm) => (accFlow[nm] ||= { rec: 0, desp: 0, tin: 0, tout: 0 });
  for (const t of txs) {
    if (!isPaid(t.status) || !t.pag || t.pag < ini) continue;
    const a = n(t.real);
    if (t.tipo === 'Receita' && t.conta) fl(t.conta).rec += a;
    if (t.tipo === 'Despesa' && t.conta) fl(t.conta).desp += a;
    if (t.tipo === 'Transferência') { if (t.conta) fl(t.conta).tout += a; if (t.dest) fl(t.dest).tin += a; }
  }
  const classe = (tipo) => (tipo === 'Investimento' ? 'Investido' : tipo === 'Reserva' ? 'Reservado' : 'Disponível');
  const accounts = (db.account || []).filter((a) => a.nome).map((a) => {
    const f = accFlow[a.nome] || { rec: 0, desp: 0, tin: 0, tout: 0 };
    return { ...a, classe: classe(a.tipo), ...f, saldo: n(a.saldoInicial) + f.rec - f.desp + f.tin - f.tout };
  });
  const totalAcc = accounts.reduce((s, a) => s + a.saldo, 0);
  accounts.forEach((a) => (a.part = totalAcc ? a.saldo / totalAcc : 0));
  const cards = (db.card || []).filter((c) => c.nome).map((c) => {
    const f = accFlow[c.nome] || { rec: 0, desp: 0, tin: 0, tout: 0 };
    const pc = parcels.filter((p) => p.cartao === c.nome);
    const devedor = n(c.faturaInicial) + f.desp - f.rec - f.tin + f.tout + pc.reduce((s, p) => s + p.ctrl, 0);
    const futuras = pc.reduce((s, p) => s + p.pend, 0);
    const usado = Math.max(0, devedor) + futuras, lim = n(c.limite);
    // faturas dos próximos 6 meses
    const fech = n(c.fechamento) || 1, venc = n(c.vencimento) || 10;
    const faturas = [];
    for (let j = 0; j < 6; j++) {
      const m = cur + j, closeM = m - (venc <= fech ? 1 : 0);
      const close = `${miDate(closeM).slice(0, 8)}${String(fech).padStart(2, '0')}`;
      const prevClose = `${miDate(closeM - 1).slice(0, 8)}${String(fech).padStart(2, '0')}`;
      let v = 0;
      for (const t of txs) if (t.conta === c.nome && t.tipo === 'Despesa' && t.status !== 'Cancelado' && t.comp >= prevClose && t.comp < close) v += n(t.real);
      for (const p of pc) if (p.first <= m && p.last >= m) v += p.parc;
      faturas.push(v);
    }
    return { ...c, devedor, futuras, usado, disponivel: lim - usado, uso: lim ? usado / lim : 0, faturas };
  });
  const assets = (db.asset || []).filter((a) => a.desc);

  // ---------------- recorrentes (36 meses a partir do mês atual)
  const launched = new Set(txs.filter((t) => t.status !== 'Cancelado' && t.comp).map((t) => `${t.desc}|${mi(t.comp)}`));
  const recurring = (db.recurring || []).filter((r) => r.nome).map((r) => {
    const step = FREQ[r.freq] || 1;
    const base = r.inicio ? mi(r.inicio) : cur;
    const fimM = r.fim ? mi(r.fim) : Infinity;
    const ef = {};
    for (const v of VIEWS) ef[v] = effect({ tipo: r.tipo, origem: r.origem, cat: r.cat }, v, 1);
    const grid = [];
    let next = null;
    for (let j = 0; j < H; j++) {
      const m = cur + j;
      let val = 0;
      if (r.status === 'Ativa' && m >= base && m <= fimM && (m - base) % step === 0) {
        if (next === null) next = m;
        if (!launched.has(`${r.nome}|${m}`)) val = n(r.valor) * Math.pow(1 + n(r.reajuste), Math.floor((m - base) / 12));
      }
      grid.push(val);
    }
    let proxima = '';
    if (next !== null) { const d = Math.min(Math.max(1, n(r.dia) || 1), 28); proxima = miDate(next).slice(0, 8) + String(d).padStart(2, '0'); }
    return { ...r, step, ef, grid, mensal: n(r.valor) / step, proxima, lancadoMes: launched.has(`${r.nome}|${cur}`) };
  });

  // ---------------- projetos
  const recByProj = {}, costByProj = {};
  for (const t of txs) if (t.proj && isPaid(t.status)) {
    if (t.tipo === 'Receita') recByProj[t.proj] = (recByProj[t.proj] || 0) + n(t.real);
    if (t.tipo === 'Despesa') costByProj[t.proj] = (costByProj[t.proj] || 0) + n(t.real);
  }
  const projects = (db.project || []).filter((p) => p.nome).map((p) => {
    const nP = n(p.nParc), total = n(p.total);
    const parc = nP > 0 ? (total - n(p.entrada)) / nP : 0;
    const firstV = nP > 0 ? (p.primeiroVenc || (p.contratacao ? addMonthsISO(p.contratacao, 1) : miDate(cur))) : null;
    const entDate = p.dataEntrada || p.contratacao || null;
    const entVal = nP > 0 ? n(p.entrada) : total;
    const cum = (m) => (entDate && mi(entDate) <= m ? entVal : 0) + (firstV ? parc * Math.max(0, Math.min(nP, m - mi(firstV) + 1)) : 0);
    const recebido = recByProj[p.nome] || 0;
    const classe = PROJ_CONF.includes(p.status) ? 'Confirmada' : p.status === 'Cancelado' ? 'Cancelada' : 'Potencial';
    const prob = classe === 'Confirmada' ? 1 : classe === 'Cancelada' ? 0 : n(p.prob);
    const pend = classe === 'Cancelada' ? 0 : Math.max(0, total - recebido);
    const custos = costByProj[p.nome] || 0;
    const retorno = total - Math.max(n(p.custosEst), custos);
    const grid = [];
    for (let j = 0; j < H; j++) {
      const m = cur + j;
      grid.push(classe === 'Cancelada' ? 0 : j === 0 ? Math.max(0, cum(m) - recebido) : Math.max(0, cum(m) - Math.max(recebido, cum(m - 1))));
    }
    const ultimo = nP > 0 ? addMonthsISO(firstV, nP - 1) : entDate;
    return { ...p, parcela: parc, primeiro: firstV, ultimo, recebido, pend, custos, retorno, margem: total ? retorno / total : 0,
      probEf: prob, classe, pendW: pend * prob, atraso: classe === 'Confirmada' ? Math.max(0, cum(cur - 1) - recebido) : 0, grid };
  });

  // ---------------- metas
  const accSaldo = Object.fromEntries(accounts.map((a) => [a.nome, a.saldo]));
  const goals = (db.goal || []).filter((g) => g.nome).map((g) => {
    const acum = g.conta ? accSaldo[g.conta] || 0 : n(g.acumManual);
    const rest = Math.max(0, n(g.alvo) - acum);
    const meses = g.prazo ? Math.max(0, mi(g.prazo) - cur) : 0;
    const aporte = rest === 0 ? 0 : meses <= 0 ? rest : rest / meses;
    const pct = n(g.alvo) > 0 ? Math.min(1, acum / n(g.alvo)) : 0;
    const status = pct >= 1 ? 'Concluída' : g.prazo && g.prazo < hoje ? 'Atrasada' : 'Em andamento';
    return { ...g, acum, rest, meses, aporte, pct, status };
  });

  // ---------------- grades de previsão por mês futuro j
  const G = {};
  const grid = (key) => (G[key] ||= new Array(H).fill(0));
  for (const r of recurring) r.grid.forEach((val, j) => {
    for (const v of VIEWS) { if (r.ef[v] === 1) grid('rr' + v)[j] += val; if (r.ef[v] === -1) grid('rd' + v)[j] += val; }
    if (r.tipo === 'Receita' && r.origem === 'Empresarial') grid('rremp')[j] += val;
  });
  for (const p of projects) p.grid.forEach((val, j) => {
    if (p.classe === 'Confirmada') grid('pconf')[j] += val;
    if (p.classe === 'Potencial') grid('ppot')[j] += val * p.probEf;
  });
  for (let j = 0; j < H; j++) for (const v of VIEWS) grid('pa' + v)[j] = parcM[v][K(cur + j)] || 0;
  for (const t of txs) {
    if (!isOpen(t.status) || !t.venc) continue;
    const j = Math.max(0, mi(t.venc) - cur);
    if (j >= H) continue;
    const a = n(t.prev);
    for (const v of VIEWS) {
      const e = effect(t, v, a);
      if (e > 0 && !(t.tipo === 'Receita' && t.proj)) grid('or' + v)[j] += e;
      if (e < 0) {
        if (t.classe === 'Fixo' || isInternalFix(t)) grid('of' + v)[j] -= e;
        else grid('ov' + v)[j] -= e;
      }
    }
    if (t.tipo === 'Receita' && t.origem === 'Empresarial' && !t.proj) grid('oremp')[j] += a;
  }
  for (const g of goals) if (g.incluir === 'Sim' && g.status === 'Em andamento' && g.prazo)
    for (let j = 0; j < H; j++) if (mi(g.prazo) >= cur + j) for (const v of VIEWS) if (origOk(v, g.tipo)) grid('ap' + v)[j] += g.aporte;

  // ---------------- indicadores por visão
  const sumBy = (list, f, v, field) => list.filter((x) => origOk(v, x.origem) && (!f || f(x))).reduce((s, x) => s + n(x[field]), 0);
  const avgWindow = (series, v, months) => {
    let s = 0; for (let m = cur - months; m < cur; m++) if (K(m) >= 0) s += series[v][K(m)];
    return s / Math.max(1, Math.min(months, cur - iniM));
  };
  const IND = {};
  const openSum = (v, kind, untilM, beforeDate) => {
    let s = 0;
    for (const t of txs) {
      if (!isOpen(t.status) || !t.venc) continue;
      if (untilM !== undefined && mi(t.venc) > untilM) continue;
      if (beforeDate && !(t.venc < beforeDate)) continue;
      const e = effect(t, v, n(t.prev));
      if (kind === 'rec' && e > 0 && !(t.tipo === 'Receita' && t.proj)) s += e;
      if (kind === 'desp' && e < 0) s -= e;
    }
    return s;
  };
  const countOpen = (v, tipo) => txs.filter((t) => t.tipo === tipo && origOk(v, t.origem) && isOpen(t.status) && t.venc && t.venc < hoje).length;
  for (const v of VIEWS) {
    const I = {};
    const pv = v !== 'P';
    I.saldoIni = sumBy(db.account || [], null, v, 'saldoInicial') - sumBy(db.card || [], null, v, 'faturaInicial');
    I.disp = accounts.filter((a) => origOk(v, a.origem) && a.classe === 'Disponível').reduce((s, a) => s + a.saldo, 0);
    I.res = accounts.filter((a) => origOk(v, a.origem) && a.classe === 'Reservado').reduce((s, a) => s + a.saldo, 0);
    I.inv = accounts.filter((a) => origOk(v, a.origem) && a.classe === 'Investido').reduce((s, a) => s + a.saldo, 0);
    I.cart = cards.filter((c) => origOk(v, c.origem)).reduce((s, c) => s + c.devedor, 0);
    I.saldoAtual = I.disp + I.res + I.inv - I.cart;
    I.outAt = sumBy(assets, (a) => a.tipo === 'Ativo', v, 'valor');
    I.div = sumBy(assets, (a) => a.tipo === 'Passivo', v, 'valor');
    I.pl = I.saldoAtual + I.outAt - I.div;
    I.parcFut = parcels.filter((p) => origOk(v, p.origem)).reduce((s, p) => s + p.pend, 0);
    I.aPagar = openSum(v, 'desp');
    I.aPagarVenc = openSum(v, 'desp', undefined, hoje);
    I.aReceber = openSum(v, 'rec') + (pv ? projects.filter((p) => p.classe === 'Confirmada').reduce((s, p) => s + p.pend, 0) : 0);
    I.aReceberAtr = openSum(v, 'rec', undefined, hoje) + (pv ? projects.reduce((s, p) => s + p.atraso, 0) : 0);
    I.aPagarMes = openSum(v, 'desp', cur);
    I.aReceberMes = openSum(v, 'rec', cur) + (pv ? grid('pconf')[0] : 0);
    I.recorrRec0 = grid('rr' + v)[0];
    I.recorrDesp0 = grid('rd' + v)[0];
    I.comprometido = I.aPagar + I.parcFut + I.cart;
    I.dispUso = I.disp + I.aReceberMes + I.recorrRec0 - I.aPagarMes - I.recorrDesp0 - I.cart - n(S.saldoMin);
    I.livre = I.disp - I.aPagar - I.cart;
    I.orcDesp = (db.category || []).filter((c) => c.tipo === 'Despesa' && origOk(v, c.origem)).reduce((s, c) => s + n(c.orcamento), 0);
    I.orcRec = (db.category || []).filter((c) => c.tipo === 'Receita' && origOk(v, c.origem)).reduce((s, c) => s + n(c.orcamento), 0);
    I.varHist = avgWindow(despVar, v, mesesHist);
    I.despMed6 = avgWindow(despReal, v, 6);
    I.cobertura = I.despMed6 > 0 ? I.res / I.despMed6 : 0;
    I.varMesAtual = despVar[v][K(cur)];
    I.nVenc = countOpen(v, 'Despesa');
    I.nAtr = countOpen(v, 'Receita') + (pv ? projects.filter((p) => p.atraso > 0).length : 0);
    I.nMetasAtr = goals.filter((g) => g.status === 'Atrasada' && origOk(v, g.tipo)).length;
    I.nCartoes = cards.filter((c) => c.uso >= n(S.alertaCartao || 0.8) && origOk(v, c.origem)).length;
    IND[v] = I;
  }
  const manual = { P: S.varManualP, E: S.varManualE };
  IND.P.varBase = manual.P !== null && manual.P !== undefined && manual.P !== '' ? n(manual.P) : IND.P.varHist;
  IND.E.varBase = manual.E !== null && manual.E !== undefined && manual.E !== '' ? n(manual.E) : IND.E.varHist;
  IND.C.varBase = IND.P.varBase + IND.E.varBase;

  // ---------------- projeção (3 visões × 3 cenários)
  const PROWS = ['Saldo inicial', 'Receitas confirmadas', 'Receitas potenciais (ponderadas)', 'Receitas recorrentes',
    'Despesas fixas', 'Despesas variáveis estimadas', 'Despesas parceladas e faturas', 'Investimentos planejados',
    'Impostos previstos', 'Aportes para reservas e metas', 'Total de entradas', 'Total de saídas',
    'Resultado mensal projetado', 'Saldo final acumulado'];
  const proj = {};
  const inv = S.invPlan || {};
  for (const v of VIEWS) {
    proj[v] = [];
    for (let s = 0; s < 3; s++) {
      const rows = PROWS.map(() => new Array(H).fill(0));
      const pot = n(prem.pot[s]), ajr = n(prem.ajr[s]), ajf = n(prem.ajf[s]), fv = n(prem.fv[s]);
      for (let j = 0; j < H; j++) {
        const pv = v !== 'P';
        const ip = inv[miDate(cur + j).slice(0, 7)] || {};
        rows[0][j] = j === 0 ? IND[v].disp : rows[13][j - 1];
        rows[1][j] = grid('or' + v)[j] + (pv ? grid('pconf')[j] : 0);
        rows[2][j] = pv ? grid('ppot')[j] * pot : 0;
        rows[3][j] = grid('rr' + v)[j] * (1 + ajr);
        rows[4][j] = grid('rd' + v)[j] * (1 + ajf) + grid('of' + v)[j];
        rows[5][j] = j === 0 ? Math.max(grid('ov' + v)[0], Math.max(0, IND[v].varBase * fv - IND[v].varMesAtual))
          : Math.max(grid('ov' + v)[j], IND[v].varBase * fv);
        rows[6][j] = j === 0 ? IND[v].cart : grid('pa' + v)[j];
        rows[7][j] = v === 'P' ? n(ip.P) : v === 'E' ? n(ip.E) : n(ip.P) + n(ip.E);
        rows[8][j] = pv ? n(S.aliquota) * (grid('pconf')[j] + grid('ppot')[j] * pot + grid('rremp')[j] * (1 + ajr) + grid('oremp')[j]) : 0;
        rows[9][j] = grid('ap' + v)[j];
        rows[10][j] = rows[1][j] + rows[2][j] + rows[3][j];
        rows[11][j] = rows[4][j] + rows[5][j] + rows[6][j] + rows[7][j] + rows[8][j] + rows[9][j];
        rows[12][j] = rows[10][j] - rows[11][j];
        rows[13][j] = rows[0][j] + rows[12][j];
      }
      proj[v].push(rows);
    }
    const sf = proj[v][1][13].slice(0, 12);
    const mn = Math.min(...sf);
    Object.assign(IND[v], { nNeg12: sf.filter((x) => x < 0).length, proj0: sf[0], proj11: sf[11], min12: mn, min12Mes: cur + sf.indexOf(mn) });
  }

  // ---------------- série mensal completa (saldo, previsto, patrimônio)
  const series = {};
  for (const v of VIEWS) {
    const saldo = arr(), recPrev = arr(), despPrev = arr(), patr = arr();
    let acc = IND[v].saldoIni;
    for (let k = 0; k < N; k++) {
      const m = m0 + k, j = m - cur;
      acc += recReal[v][k] - despReal[v][k];
      saldo[k] = acc;
      const inW = j >= 0 && j < H;
      recPrev[k] = recReal[v][k] + recAb[v][k] + (inW ? grid('rr' + v)[j] + (v !== 'P' ? grid('pconf')[j] : 0) : 0);
      despPrev[k] = despReal[v][k] + despAb[v][k] + (inW ? grid('rd' + v)[j] : 0) + (j > 0 ? parcM[v][k] : 0);
      const endD = miDate(m + 1);
      patr[k] = acc + assets.filter((a) => origOk(v, a.origem) && a.data && a.data < endD).reduce((s, a) => s + (a.tipo === 'Ativo' ? 1 : -1) * n(a.valor), 0);
    }
    series[v] = { recReal: recReal[v], despReal: despReal[v], recAb: recAb[v], despAb: despAb[v], despVar: despVar[v], saldo, recPrev, despPrev, patr };
  }

  // ---------------- alertas por lançamento
  const accOrig = Object.fromEntries([...(db.account || []), ...(db.card || [])].map((a) => [a.nome, a.origem]));
  const alertOf = (t) => {
    if (!t.tipo || !t.origem || !t.cat) return 'Preencher tipo/origem/categoria';
    if (isPaid(t.status) && (!t.pag || t.real === undefined || t.real === null || t.real === '')) return 'Falta data/valor pago';
    if (isOpen(t.status) && !t.venc) return 'Sem vencimento';
    if (isOpen(t.status) && t.venc < hoje) return t.tipo === 'Receita' ? 'Recebimento atrasado' : 'Vencido';
    if (t.tipo === 'Transferência' && !t.dest) return 'Falta conta destino';
    if (t.tipo !== 'Transferência' && t.conta && accOrig[t.conta] && accOrig[t.conta] !== t.origem) return 'Origem difere da conta';
    if (dupKey[[t.desc, t.comp, n(t.real), n(t.prev), t.conta || ''].join('|')] > 1) return 'Possível duplicado';
    return '';
  };
  const alerts = {};
  for (const t of txs) { const a = alertOf(t); if (a) alerts[t.id] = a; }

  // ---------------- gasto por categoria numa janela (caixa + parcelas)
  function catSpend(origem, tipo, cat, fromM, toM) {
    const a = catCash[`${origem}|${tipo}|${cat}`]; if (!a) return 0;
    let s = 0; for (let m = fromM; m <= toM; m++) if (K(m) >= 0 && K(m) < N) s += a[K(m)];
    return s;
  }
  const internalFlow = (cat, fromM, toM) => {
    let s = 0;
    for (const t of txs) if (t.tipo === 'Transferência' && t.cat === cat && isPaid(t.status) && t.pag && t.pag >= ini) { const m = mi(t.pag); if (m >= fromM && m <= toM) s += n(t.real); }
    return s;
  };

  const at = (v, key, m) => { const s = series[v][key]; return K(m) >= 0 && K(m) < N ? s[K(m)] : 0; };
  const atE = (key, m) => (K(m) >= 0 && K(m) < N ? E1[key][K(m)] : 0);
  return { S, hoje, cur, ini, iniM, m0, N, parcels, accounts, cards, assets, recurring, projects, goals, IND, proj, PROWS, series,
    E1, alerts, grid: G, catSpend, internalFlow, at, atE, dupKey, prem };
}

export function addMonthsISO(d, k) {
  const i = mi(d) + k; const day = +d.slice(8, 10);
  const y = Math.floor(i / 12), m = (i % 12) + 1;
  const dim = new Date(y, m, 0).getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, dim)).padStart(2, '0')}`;
}
