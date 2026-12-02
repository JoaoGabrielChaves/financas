// Importação bancária: converte transações de banco (Open Finance/Pluggy, OFX, CSV) em lançamentos do app.
// Módulo puro (sem DOM): usado pelo app e copiado para a Edge Function do Supabase (supabase/functions/financas).
export const UNCAT = 'A classificar';
export const PAY_CAT = 'Pagamento de fatura';

export async function hashId(s) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const h = [...b.slice(0, 16)].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export async function sha256hex(s) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const deacc = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const PARC_RE = /\s*[-–]?\s*\bparc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\b.*$/i;
/** chave de comparação de descrições: sem acentos, números, parcelas e pontuação; 4 primeiras palavras */
export const normDesc = (s) => deacc(s).toLowerCase().replace(PARC_RE, '').replace(/\d+/g, ' ').replace(/[^a-z ]+/g, ' ')
  .split(/\s+/).filter((w) => w.length > 1).slice(0, 4).join(' ');
/** descrição legível: remove "parcela x/y", espaços extras e CAIXA ALTA */
export function cleanDesc(s) {
  let d = String(s || '').replace(PARC_RE, '').replace(/\s+/g, ' ').trim();
  if (d && d === d.toUpperCase() && /[A-Z]/.test(d)) d = d.toLowerCase().replace(/(^|[\s*\-/(.])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase());
  return d || 'Sem descrição';
}
// pagamento da fatura visto pelo lado do cartão (não é compra — o lado da conta registra a transferência)
const CARD_PAY_RE = /\b(pagamento|pgto|pagto|pag)\b.*\b(recebido|efetuado|fatura|online|on line|em dia|debito automatico)\b|^\s*(pagamento|pgto|pagto)\s*$/i;
// pagamento da fatura visto pelo lado da conta corrente
const BANK_PAY_RE = /\bfatura\b|\b(pag|pagto|pgto|pagamento)\.?\s*(de\s*)?cart(ao|oes)\b|\bcartao\s*(de\s*)?credito\b/i;
const formaFrom = (d) => (/\bpix\b/.test(d) ? 'Pix' : /\b(ted|doc|transf)/.test(d) ? 'Transferência (TED)' : /boleto|\btit\b|titulo/.test(d) ? 'Boleto'
  : /deb(ito)?\.?\s*aut/.test(d) ? 'Débito automático' : /saque|dinheiro/.test(d) ? 'Dinheiro' : 'Débito');
const addMonths = (iso, k) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 10); };
const days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const r2 = (x) => Math.round(x * 100) / 100;

/** Pluggy (Open Finance) → transação bruta */
export function fromPluggy(t) {
  const md = t.creditCardMetadata || {};
  const loc = (iso) => {
    if (!iso) return '';
    if (/T00:00:00(\.0+)?Z$/.test(iso) || iso.length === 10) return iso.slice(0, 10); // data sem hora
    return new Date(Date.parse(iso) - 3 * 3600e3).toISOString().slice(0, 10); // horário de Brasília
  };
  return {
    extId: t.id, date: loc(t.date), amount: +t.amount || 0, desc: t.description || t.descriptionRaw || '', pending: t.status === 'PENDING',
    inst: +md.totalInstallments > 1 ? { n: +md.totalInstallments, i: +md.installmentNumber || 1, total: +md.totalAmount || 0, purchaseDate: loc(md.purchaseDate) } : null,
  };
}

/** OFX (extrato padrão dos bancos) → transações brutas */
export function parseOFX(text) {
  const acct = (text.match(/<ACCTID>\s*([^<\r\n]+)/i) || [])[1]?.trim() || 'ofx';
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]);
  const tag = (b, t) => { const m = b.match(new RegExp(`<${t}>\\s*([^<\\r\\n]*)`, 'i')); return m ? m[1].trim() : ''; };
  const seen = {};
  return blocks.map((b) => {
    const dt = tag(b, 'DTPOSTED'), amt = tag(b, 'TRNAMT').replace(',', '.');
    const date = dt ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}` : '';
    const desc = tag(b, 'MEMO') || tag(b, 'NAME') || tag(b, 'TRNTYPE');
    let id = tag(b, 'FITID');
    if (!id) { const k = `${date}|${amt}|${normDesc(desc)}`; seen[k] = (seen[k] || 0) + 1; id = `${k}|${seen[k]}`; }
    return { extId: `ofx:${acct}:${id}`, date, amount: +amt || 0, desc };
  }).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.amount);
}

/** número em formato brasileiro ou internacional: "R$ -1.234,56", "(12,30)", "-1234.56" */
export function parseNum(s) {
  if (typeof s === 'number') return s;
  let t = String(s || '').trim(); if (!t) return NaN;
  const neg = /^\(.*\)$/.test(t) || /-/.test(t) || /\bD$/i.test(t);
  t = t.replace(/[^\d.,]/g, '');
  const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
  if (lc > ld) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/,/g, '');
  const v = parseFloat(t); return isNaN(v) ? NaN : neg ? -v : v;
}
function parseDate(s) {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return '';
}
function splitCsv(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const head = lines.find((l) => /data|date/i.test(l)) || lines[0] || '';
  const delim = [';', ',', '\t'].map((d) => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const row = (l) => { const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) { const c = l[i];
      if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === delim) { out.push(cur); cur = ''; } else cur += c; }
    out.push(cur); return out.map((x) => x.trim()); };
  return { rows: lines.map(row), headIdx: Math.max(0, lines.indexOf(head)) };
}
/** CSV de banco/cartão (Nubank, Inter, Itaú, C6…) → transações brutas. Detecta as colunas pelo cabeçalho. */
export function parseCSV(text, prefix = 'csv') {
  const { rows, headIdx } = splitCsv(text);
  const H = (rows[headIdx] || []).map((h) => deacc(h).toLowerCase());
  const find = (re, not) => H.findIndex((h) => re.test(h) && !(not && not.test(h)));
  const iD = find(/^data|date|dt\b/, /compensa|vencimento/), iDesc = find(/descri|hist|title|titulo|lancamento|estabelecimento|memo|detalhe/);
  const iV = find(/^valor|amount|quantia|^vlr|valor \(r\$\)/), iCr = find(/credito|entrada/), iDb = find(/debito|saida/);
  if (iD < 0 || (iV < 0 && iCr < 0 && iDb < 0)) throw new Error('Não encontrei as colunas de data e valor no CSV. O arquivo precisa ter um cabeçalho (ex.: Data; Descrição; Valor).');
  const seen = {}, out = [];
  for (const r of rows.slice(headIdx + 1)) {
    const date = parseDate(r[iD]); if (!date) continue;
    let amount = iV >= 0 ? parseNum(r[iV]) : NaN;
    if (isNaN(amount)) { const c = iCr >= 0 ? parseNum(r[iCr]) : NaN, d = iDb >= 0 ? parseNum(r[iDb]) : NaN; amount = (isNaN(c) ? 0 : Math.abs(c)) - (isNaN(d) ? 0 : Math.abs(d)); }
    if (!amount) continue;
    const desc = iDesc >= 0 ? r[iDesc] : r.filter((x, j) => j !== iD && j !== iV).join(' ');
    const k = `${date}|${r2(amount)}|${normDesc(desc)}`; seen[k] = (seen[k] || 0) + 1;
    out.push({ extId: `${prefix}:${k}|${seen[k]}`, date, amount, desc });
  }
  return out;
}

/**
 * Converte transações brutas em lançamentos (tx) e compras parceladas (installment) do app.
 * ctx: { target:{nome, kind:'account'|'card', origem}, fonte, existingIds:Set, existingTx:[], cardForPayments, invert }
 * - existingIds: ids já usados (inclusive excluídos) — nada é importado duas vezes nem ressuscita o que você apagou
 * - existingTx: lançamentos atuais — servem para aprender a categoria pelo histórico e evitar duplicar o que você lançou à mão
 */
export async function buildImport(raws, ctx) {
  const { target, fonte = 'Extrato', existingIds = new Set(), existingTx = [], cardForPayments = '', invert = false } = ctx;
  const isCard = target.kind === 'card';
  const out = { tx: [], installment: [], skipped: { existing: 0, pay: 0, dup: 0, pending: 0 }, usesUncat: false };
  // sinal das despesas: conta corrente = negativo; cartão = sinal da maioria das linhas (os bancos variam)
  let expSign = -1;
  if (isCard) { let pos = 0, neg = 0; for (const r of raws) { if (CARD_PAY_RE.test(deacc(r.desc))) continue; if (r.amount > 0) pos++; else if (r.amount < 0) neg++; } expSign = pos >= neg ? 1 : -1; }
  if (invert) expSign = -expSign;
  // histórico: última classificação revisada para cada descrição, por direção (entrada/saída)
  const hist = new Map();
  const dirOf = (t) => t.lado || (t.tipo === 'Receita' ? 'in' : 'out');
  for (const t of [...existingTx].sort((a, b) => (a.pag || a.comp || '').localeCompare(b.pag || b.comp || ''))) {
    if (t.revisar) continue; const k = normDesc(t.descBanco || t.desc); if (k) hist.set(k + '|' + dirOf(t), t);
  }
  const used = new Set();
  const manualMatch = (val, date) => existingTx.find((t) => !used.has(t.id) && ((t.fonte || '') !== fonte || (t.tipo === 'Transferência' && t.dest === target.nome)) && (t.conta === target.nome || t.dest === target.nome)
    && Math.abs((+t.real || +t.prev || 0) - val) < 0.01 && days(t.pag || t.venc || t.comp || '1900-01-01', date) <= 3);
  const instKeys = new Set();
  const sorted = [...raws].sort((a, b) => a.date.localeCompare(b.date));
  for (const raw of sorted) {
    if (raw.pending) { out.skipped.pending++; continue; }
    const d0 = deacc(raw.desc).toLowerCase();
    if (isCard && CARD_PAY_RE.test(d0)) { out.skipped.pay++; continue; }
    const id = await hashId(`${fonte}:${raw.extId}`);
    if (existingIds.has(id)) { out.skipped.existing++; continue; }
    const val = r2(Math.abs(raw.amount));
    const isExp = Math.sign(raw.amount) === expSign;
    const k = normDesc(raw.desc);
    const h = hist.get(k + '|' + (isExp ? 'out' : 'in'));
    // compra parcelada no cartão → um registro em "Cartões e parcelas" (as parcelas caem nas faturas)
    let inst = raw.inst;
    if (!inst && isCard) { const m = raw.desc.match(PARC_RE); if (m && +m[2] > 1 && +m[1] <= +m[2]) inst = { n: +m[2], i: +m[1], total: 0, purchaseDate: '' }; }
    if (isCard && isExp && inst && inst.n > 1) {
      const purchase = inst.purchaseDate || addMonths(raw.date, -(inst.i - 1));
      const total = r2(inst.total || val * inst.n);
      // com data exata da compra (Open Finance) ela entra na chave; em extratos a data é estimada pela parcela, então fica de fora
      const key = await hashId(`inst:${target.nome}:${inst.purchaseDate || ''}:${k}:${inst.n}:${Math.round(total)}`);
      if (existingIds.has(key) || instKeys.has(key)) { out.skipped.existing++; continue; }
      instKeys.add(key);
      const cat = h && h.tipo === 'Despesa' ? h.cat : UNCAT; if (cat === UNCAT) out.usesUncat = true;
      out.installment.push({ id: key, desc: h && h.descBanco && h.desc !== cleanDesc(h.descBanco) ? h.desc : cleanDesc(raw.desc), descBanco: raw.desc, cat,
        origem: h?.origem || target.origem, cartao: target.nome, data: purchase, total, n: inst.n, revisar: true, fonte });
      continue;
    }
    const date = raw.date;
    const dupe = manualMatch(val, date);
    if (dupe) { used.add(dupe.id); out.skipped.dup++; continue; }
    const t = { id, desc: cleanDesc(raw.desc), descBanco: raw.desc, comp: date, venc: date, pag: date, prev: val, real: val, conta: target.nome, dest: null,
      origem: target.origem, classe: 'Variável', recor: 'Única', forma: isCard ? 'Cartão de crédito' : formaFrom(d0), revisar: true, fonte, extId: raw.extId, lado: isExp ? 'out' : 'in' };
    if (h) {
      Object.assign(t, { tipo: h.tipo, cat: h.cat, sub: h.sub || null, classe: h.classe || 'Variável', recor: h.recor || 'Única', cli: h.cli || null });
      if (h.descBanco && h.desc !== cleanDesc(h.descBanco)) t.desc = h.desc; // você renomeou antes → mesmo nome (recorrentes casam)
      if (h.forma && !isCard) t.forma = h.forma;
      if (h.tipo === 'Transferência') { t.origem = h.origem; if (isExp) t.dest = h.dest || null; else { t.dest = target.nome; t.conta = h.conta || null; } }
      else t.origem = target.origem;
    } else if (!isCard && isExp && cardForPayments && BANK_PAY_RE.test(d0)) {
      Object.assign(t, { tipo: 'Transferência', cat: PAY_CAT, dest: cardForPayments, classe: 'Fixo' });
    } else {
      Object.assign(t, { tipo: isExp ? 'Despesa' : 'Receita', cat: UNCAT }); out.usesUncat = true;
    }
    t.status = t.tipo === 'Receita' ? 'Recebido' : 'Pago';
    out.tx.push(t);
    existingTx.push(t); // transferência entre contas suas aparece nos dois extratos: o segundo lado vira duplicado
  }
  return out;
}

/** categorias "A classificar" (despesa/receita × pessoal/empresarial) que precisam existir */
export async function uncatCategories() {
  const out = [];
  for (const tipo of ['Despesa', 'Receita']) for (const origem of ['Pessoal', 'Empresarial'])
    out.push({ id: await hashId(`cat:${UNCAT}:${tipo}:${origem}`), nome: UNCAT, tipo, origem, obs: 'Lançamentos importados aguardando classificação' });
  return out;
}
