// Utilidades de interface: formatação, componentes, gráficos SVG, modal e formulários por esquema.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf2 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const nf0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const nfn = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
export const brl = (x) => (Math.abs(+x || 0) < 0.005 ? '–' : nf2.format(+x));
export const brl0 = (x) => (Math.abs(+x || 0) < 0.5 ? '–' : nf0.format(+x));
export const num = (x) => (Math.abs(+x || 0) < 0.5 ? '–' : nfn.format(+x));
export const pct = (x, d = 0) => (!isFinite(x) || Math.abs(x) < 1e-9 ? '–' : (x * 100).toFixed(d).replace('.', ',') + '%');
export const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const MESES_L = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const mLabel = (m) => `${MESES[m % 12]}/${String(Math.floor(m / 12)).slice(2)}`;
export const mLong = (m) => `${MESES_L[m % 12]} de ${Math.floor(m / 12)}`;
export const dBR = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
export const sign = (x) => (x < -0.005 ? 'neg' : x > 0.005 ? 'pos' : '');

export function kpi(label, value, sub = '', cls = '') {
  return `<div class="kpi ${cls}"><div class="kpi-l">${esc(label)}</div><div class="kpi-v">${value}</div><div class="kpi-s">${sub}</div></div>`;
}
export const section = (title, body, extra = '') => `<section class="card"><div class="card-h"><h2>${esc(title)}</h2>${extra}</div>${body}</section>`;
export const bar = (p, cls = '') => `<div class="pbar ${cls}"><i style="width:${Math.max(0, Math.min(100, p * 100)).toFixed(1)}%"></i></div>`;

/** tabela simples: cols = [{label, get(row), cls?, fmt?}] */
export function table(cols, rows, { foot = null, onRow = null, empty = 'Nada por aqui ainda.' } = {}) {
  if (!rows.length) return `<p class="empty">${empty}</p>`;
  const th = cols.map((c) => `<th class="${c.num ? 'r' : ''}">${esc(c.label)}</th>`).join('');
  const tr = rows.map((r, i) => `<tr ${onRow ? `data-row="${esc(onRow(r, i))}" class="click"` : ''}>${cols.map((c) => {
    const v = c.get(r);
    const cls = [c.num ? 'r' : '', typeof c.cls === 'function' ? c.cls(r, v) : c.cls || ''].join(' ');
    return `<td class="${cls}">${c.html ? v : esc(c.fmt ? c.fmt(v, r) : v)}</td>`;
  }).join('')}</tr>`).join('');
  const tf = foot ? `<tfoot><tr>${cols.map((c, i) => { const v = foot[i]; return `<td class="${c.num ? 'r' : ''}">${v === undefined ? '' : esc(c.fmt && typeof v === 'number' ? c.fmt(v) : v)}</td>`; }).join('')}</tr></tfoot>` : '';
  return `<div class="tw"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody>${tf}</table></div>`;
}

// ------------------------------------------------------------------ gráficos SVG
const C = { green: 'var(--green)', red: 'var(--red)', blue: 'var(--blue)', amber: 'var(--amber)', ink: 'var(--ink)', gray: 'var(--gray)', line: 'var(--line)' };
export const COLORS = C;
function niceScale(min, max) {
  if (min === max) { max = min + 1; }
  const span = max - min, step0 = Math.pow(10, Math.floor(Math.log10(span / 4)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * step0).find((s) => span / s <= 5) || step0 * 10;
  return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step };
}
const short = (v) => { const a = Math.abs(v); return (a >= 1e6 ? (v / 1e6).toFixed(1).replace('.', ',') + 'mi' : a >= 1e3 ? Math.round(v / 1e3) + 'k' : Math.round(v)); };
export function chart({ type = 'bar', labels, series, height = 220, zero = true }) {
  const W = 640, Hh = height, pl = 44, pr = 10, pt = 12, pb = 26;
  const all = series.flatMap((s) => s.values);
  let mn = Math.min(...all, zero ? 0 : Infinity), mx = Math.max(...all, zero ? 0 : -Infinity);
  if (!isFinite(mn)) { mn = 0; mx = 1; }
  const sc = niceScale(mn, mx), y = (v) => pt + (Hh - pt - pb) * (1 - (v - sc.lo) / (sc.hi - sc.lo || 1));
  const n = labels.length, bw = (W - pl - pr) / n;
  let g = '';
  for (let v = sc.lo; v <= sc.hi + 1e-9; v += sc.step) g += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${pl - 6}" y="${y(v) + 3}" class="ax" text-anchor="end">${short(v)}</text>`;
  const every = Math.ceil(n / 12);
  labels.forEach((l, i) => { if (i % every === 0) g += `<text x="${pl + bw * i + bw / 2}" y="${Hh - 8}" class="ax" text-anchor="middle">${esc(l)}</text>`; });
  let body = '';
  if (type === 'bar') {
    const k = series.length, inner = bw * 0.72, w = inner / k;
    series.forEach((s, si) => s.values.forEach((v, i) => {
      const x = pl + bw * i + (bw - inner) / 2 + si * w, y0 = y(0), y1 = y(v);
      body += `<rect x="${x.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${Math.max(1, w - 2).toFixed(1)}" height="${Math.abs(y1 - y0).toFixed(1)}" rx="2" fill="${s.color}"><title>${esc(s.label)} · ${esc(labels[i])}: ${brl0(v)}</title></rect>`;
    }));
  } else {
    series.forEach((s) => {
      const pts = s.values.map((v, i) => `${(pl + bw * i + bw / 2).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
      body += `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.2" ${s.dash ? 'stroke-dasharray="6 4"' : ''} stroke-linejoin="round"/>`;
      s.values.forEach((v, i) => (body += `<circle cx="${pl + bw * i + bw / 2}" cy="${y(v)}" r="7" fill="transparent"><title>${esc(s.label)} · ${esc(labels[i])}: ${brl0(v)}</title></circle>`));
    });
    if (sc.lo < 0) body += `<line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" class="zero"/>`;
  }
  const legend = series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${Hh}" role="img">${g}${body}</svg><div class="legend">${legend}</div></div>`;
}
export function hbars(items, color = 'var(--gray)') {
  if (!items.length) return '<p class="empty">Sem despesas no período.</p>';
  const mx = Math.max(...items.map((i) => i.value), 1);
  return `<div class="hbars">${items.map((i) => `<div class="hb"><span class="hb-l">${esc(i.label)}</span><span class="hb-b"><i style="width:${(i.value / mx * 100).toFixed(1)}%;background:${color}"></i></span><span class="hb-v">${brl0(i.value)}</span></div>`).join('')}</div>`;
}

// ------------------------------------------------------------------ modal
export function modal(title, bodyHtml, { onSubmit, submitLabel = 'Salvar', extraButtons = '', onMount } = {}) {
  const el = document.createElement('div');
  el.className = 'modal-bg';
  el.innerHTML = `<form class="modal" novalidate><div class="modal-h"><h3>${esc(title)}</h3><button type="button" class="icon x" aria-label="Fechar">✕</button></div>
    <div class="modal-b">${bodyHtml}</div>
    <div class="modal-f">${extraButtons}<span class="sp"></span><button type="button" class="btn ghost x">Cancelar</button>${onSubmit ? `<button class="btn primary" type="submit">${esc(submitLabel)}</button>` : ''}</div></form>`;
  const close = () => el.remove();
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('.x')) close(); });
  el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { if ((await onSubmit(el.querySelector('form'))) !== false) close(); } catch (err) { toast(err.message || String(err), 'err'); }
  });
  document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
  document.body.appendChild(el);
  onMount && onMount(el);
  setTimeout(() => el.querySelector('input,select,textarea')?.focus(), 30);
  return { el, close };
}
export function confirmBox(msg) {
  return new Promise((res) => {
    const m = modal('Confirmar', `<p>${esc(msg)}</p>`, { onSubmit: () => res(true), submitLabel: 'Confirmar' });
    m.el.addEventListener('click', (e) => { if (e.target.closest('.x')) res(false); });
  });
}
export function toast(msg, cls = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + cls; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('on'), 10);
  setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 300); }, 2600);
}

// ------------------------------------------------------------------ formulário por esquema
// campo: {k, label, type: text|money|num|int|pct|date|select|textarea|check, opts: [] | (rec)=>[], req, half, hint, dyn}
export function formHtml(fields, rec = {}) {
  const r = { ...rec };
  for (const f of fields) if ((r[f.k] === undefined || r[f.k] === null) && f.def !== undefined) r[f.k] = typeof f.def === 'function' ? f.def(r) : f.def;
  return `<div class="grid-form">${fields.map((f) => fieldHtml(f, r)).join('')}</div>`;
}
function fieldHtml(f, rec) {
  let v = rec[f.k];
  if ((v === undefined || v === null) && f.def !== undefined) v = typeof f.def === 'function' ? f.def(rec) : f.def;
  const id = 'f_' + f.k, req = f.req ? 'required' : '';
  let input;
  if (f.type === 'select') {
    const opts = typeof f.opts === 'function' ? f.opts(rec) : f.opts;
    const has = v === undefined || v === '' || v === null || opts.includes(v);
    input = `<select id="${id}" name="${f.k}" ${req}><option value="">—</option>${opts.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}${has ? '' : `<option selected>${esc(v)}</option>`}</select>`;
  } else if (f.type === 'textarea') {
    input = `<textarea id="${id}" name="${f.k}" rows="2">${esc(v)}</textarea>`;
  } else if (f.type === 'list') {
    const opts = typeof f.opts === 'function' ? f.opts(rec) : f.opts;
    input = `<input id="${id}" name="${f.k}" list="${id}_l" value="${esc(v)}" autocomplete="off"><datalist id="${id}_l">${opts.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>`;
  } else {
    const t = { money: 'number', num: 'number', int: 'number', pct: 'number', date: 'date' }[f.type] || 'text';
    const step = f.type === 'money' ? '0.01' : f.type === 'pct' ? '0.1' : f.type === 'int' ? '1' : 'any';
    const shown = f.type === 'pct' && v !== '' && v !== undefined && v !== null ? +(v * 100).toFixed(4) : v ?? '';
    input = `<input id="${id}" name="${f.k}" type="${t}" ${t === 'number' ? `step="${step}" inputmode="decimal"` : ''} value="${esc(shown)}" ${req}>`;
  }
  return `<label class="fld ${f.half ? 'half' : ''} ${f.full ? 'full' : ''}" data-k="${f.k}"><span>${esc(f.label)}${f.type === 'pct' ? ' (%)' : ''}${f.req ? ' *' : ''}</span>${input}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`;
}
export function readForm(form, fields) {
  const out = {};
  for (const f of fields) {
    const el = form.elements[f.k]; if (!el) continue;
    let v = el.value;
    if (['money', 'num', 'int', 'pct'].includes(f.type)) v = v === '' ? null : f.type === 'pct' ? +v / 100 : +v;
    else v = v.trim();
    if (f.req && (v === '' || v === null)) throw new Error(`Preencha: ${f.label}`);
    out[f.k] = v === '' ? null : v;
  }
  return out;
}
/** re-renderiza selects dinâmicos quando campos mudam */
export function bindDynamic(form, fields, onChange) {
  form.addEventListener('change', (e) => {
    const k = e.target.name; if (!k) return;
    const cur = {};
    for (const f of fields) { const el = form.elements[f.k]; if (el) cur[f.k] = el.value; }
    const patch = onChange ? onChange(k, cur, form) || {} : {};
    Object.assign(cur, patch);
    for (const f of fields) {
      if (patch[f.k] !== undefined && form.elements[f.k]) form.elements[f.k].value = patch[f.k];
      if (f.type === 'select' && typeof f.opts === 'function' && f.k !== k) {
        const el = form.elements[f.k]; const val = el.value;
        const opts = f.opts(cur);
        el.innerHTML = `<option value="">—</option>` + opts.map((o) => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('') + (val && !opts.includes(val) ? `<option selected>${esc(val)}</option>` : '');
      }
    }
  });
}
