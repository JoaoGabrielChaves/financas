// Camada de dados: cache local (funciona offline) + sincronização com o Supabase.
// Tabela única `items` (id, user_id, kind, data jsonb, deleted, updated_at) protegida por RLS.
import { hashId } from './bankmap.js';
const LS_DATA = 'fin:data', LS_OUT = 'fin:outbox', LS_CFG = 'fin:cfg', LS_SYNC = 'fin:lastSync';
export const KINDS = ['settings', 'account', 'card', 'category', 'subcategory', 'client', 'tx', 'recurring', 'installment',
  'project', 'goal', 'asset', 'note', 'banklink', 'exporttoken'];

const listeners = new Set();
let store = load();
let outbox = JSON.parse(localStorage.getItem(LS_OUT) || '[]');
let sb = null, session = null, syncing = false;
export const state = { mode: 'none', user: null, online: navigator.onLine, lastError: '', pending: () => outbox.length };

function load() {
  try { return JSON.parse(localStorage.getItem(LS_DATA)) || {}; } catch { return {}; }
}
function persist() {
  localStorage.setItem(LS_DATA, JSON.stringify(store));
  localStorage.setItem(LS_OUT, JSON.stringify(outbox));
}
export const onChange = (f) => (listeners.add(f), () => listeners.delete(f));
const emit = () => listeners.forEach((f) => f());

/** visão simplificada: { kind: [registros] , settings: {...} } */
export function snapshot() {
  const out = {};
  for (const k of KINDS) out[k] = Object.values(store[k] || {}).filter((r) => !r._deleted);
  out.settings = out.settings[0] || null;
  return out;
}
/** todos os ids já usados num tipo, inclusive excluídos (a importação nunca recria o que você apagou) */
export const allIds = (kind) => new Set(Object.keys(store[kind] || {}));
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));

export function put(kind, rec) {
  const r = { ...rec, id: rec.id || uid(), _ts: Date.now() };
  delete r._deleted;
  (store[kind] ||= {})[r.id] = r;
  queue({ op: 'up', kind, id: r.id });
  persist(); emit(); flush();
  return r;
}
export function putMany(kind, recs) {
  for (const rec of recs) {
    const r = { ...rec, id: rec.id || uid(), _ts: Date.now() };
    (store[kind] ||= {})[r.id] = r;
    queue({ op: 'up', kind, id: r.id });
  }
  persist(); emit(); flush();
}
export function remove(kind, id) {
  if (!store[kind]?.[id]) return;
  store[kind][id] = { id, _deleted: true, _ts: Date.now() };
  queue({ op: 'del', kind, id });
  persist(); emit(); flush();
}
function queue(item) {
  outbox = outbox.filter((o) => !(o.kind === item.kind && o.id === item.id));
  if (state.mode === 'cloud') outbox.push(item);
}
/** apaga tudo (local e, se conectado, na nuvem) */
export async function wipe() {
  const all = [];
  for (const k of KINDS) for (const id of Object.keys(store[k] || {})) if (!store[k][id]._deleted) all.push([k, id]);
  for (const [k, id] of all) { store[k][id] = { id, _deleted: true, _ts: Date.now() }; queue({ op: 'del', kind: k, id }); }
  persist(); emit(); await flush();
}
export function importAll(data, { replace = false } = {}) {
  if (replace) for (const k of KINDS) for (const id of Object.keys(store[k] || {})) { store[k][id] = { id, _deleted: true, _ts: Date.now() }; queue({ op: 'del', kind: k, id }); }
  for (const k of KINDS) {
    const list = Array.isArray(data[k]) ? data[k] : data[k] ? [data[k]] : [];
    for (const rec of list) { const r = { ...rec, id: rec.id || uid(), _ts: Date.now() }; (store[k] ||= {})[r.id] = r; queue({ op: 'up', kind: k, id: r.id }); }
  }
  persist(); emit(); flush();
}
export function exportAll() { const s = snapshot(); s.settings = s.settings ? [s.settings] : []; return s; }

// ------------------------------------------------------------------ Supabase
export const getCfg = () => JSON.parse(localStorage.getItem(LS_CFG) || '{}');
export const setCfg = (c) => localStorage.setItem(LS_CFG, JSON.stringify(c));

export async function initBackend() {
  const cfg = getCfg();
  if (cfg.mode === 'local') { state.mode = 'local'; emit(); return; }
  if (!cfg.url || !cfg.key) { state.mode = 'none'; emit(); return; }
  try {
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.120.0');
    sb = createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data } = await sb.auth.getSession();
    session = data.session;
    state.mode = 'cloud';
    state.user = session?.user || null;
    sb.auth.onAuthStateChange((_e, s) => { session = s; state.user = s?.user || null; emit(); if (s) sync(); });
    emit();
    if (session) await sync();
  } catch (e) {
    // sem internet: continua com o cache local
    state.mode = 'cloud'; state.lastError = 'Sem conexão com o Supabase — usando dados salvos neste aparelho.';
    state.user = JSON.parse(localStorage.getItem('fin:lastUser') || 'null');
    emit();
  }
}
export async function signIn(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  localStorage.setItem('fin:lastUser', JSON.stringify({ email: data.user.email, id: data.user.id }));
  return data;
}
export async function signUp(email, password) {
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) throw error;
  return data;
}
export async function signOut() {
  if (sb) await sb.auth.signOut();
  localStorage.removeItem('fin:lastUser');
  localStorage.removeItem(LS_SYNC); localStorage.removeItem(LS_DATA); localStorage.removeItem(LS_OUT);
  store = {}; outbox = []; state.user = null; emit();
}
/** chama a Edge Function "financas" do seu Supabase (Open Finance) */
export async function invoke(action, body = {}) {
  if (state.mode !== 'cloud' || !sb || !session) throw new Error('Conecte o app ao Supabase e faça login para usar esta função.');
  if (!navigator.onLine) throw new Error('Sem internet.');
  const { data, error } = await sb.functions.invoke('financas', { body: { action, ...body } });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* */ }
    if (error.context?.status === 404 || /not found/i.test(msg)) msg = 'A função "financas" ainda não foi criada no Supabase (veja o guia BANCOS-E-PLANILHA.md).';
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
export const functionsUrl = () => (getCfg().url ? getCfg().url + '/functions/v1/financas' : '');
export function useLocalMode() { setCfg({ mode: 'local' }); state.mode = 'local'; outbox = []; persist(); emit(); }
export function disconnect() { setCfg({}); state.mode = 'none'; emit(); }

// a tabela usa UUID como chave: ids que não são UUID (ex.: "settings", "sheet-token") viram um UUID fixo derivado deles
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rowId = async (kind, id) => (UUID_RE.test(id) ? id : hashId(`${kind}:${id}`));

async function flush() {
  if (state.mode !== 'cloud' || !sb || !session || !navigator.onLine || !outbox.length || syncing) return;
  syncing = true;
  try {
    const batch = outbox.slice(0, 500);
    const rows = await Promise.all(batch.map(async (o) => {
      const rec = store[o.kind]?.[o.id] || { id: o.id, _deleted: true };
      const { _ts, _deleted, ...data } = rec;
      data.id = o.id; // id original do app (ex.: "settings") viaja dentro do registro
      return { id: await rowId(o.kind, o.id), kind: o.kind, data, deleted: !!_deleted || o.op === 'del', updated_at: new Date().toISOString() };
    }));
    const { error } = await sb.from('items').upsert(rows, { onConflict: 'id' });
    if (error) throw error;
    const done = new Set(batch.map((o) => o.kind + o.id));
    outbox = outbox.filter((o) => !done.has(o.kind + o.id));
    state.lastError = '';
    persist();
  } catch (e) {
    state.lastError = 'Falha ao enviar alterações: ' + (e.message || e);
  } finally { syncing = false; emit(); }
  if (outbox.length) setTimeout(flush, 3000);
}

export async function sync() {
  if (state.mode !== 'cloud' || !sb || !session) return;
  await flush();
  try {
    const since = localStorage.getItem(LS_SYNC) || '1970-01-01T00:00:00Z';
    let from = 0; const page = 1000; let newest = since; let got;
    do {
      const { data, error } = await sb.from('items').select('id,kind,data,deleted,updated_at')
        .gt('updated_at', since).order('updated_at', { ascending: true }).range(from, from + page - 1);
      if (error) throw error;
      got = data.length;
      for (const row of data) {
        const id = row.data?.id || row.id;
        if (row.updated_at > newest) newest = row.updated_at;
        const pending = outbox.some((o) => o.kind === row.kind && o.id === id);
        if (pending) continue; // alteração local mais recente ainda não enviada
        if (row.deleted) (store[row.kind] ||= {})[id] = { id, _deleted: true, _ts: Date.parse(row.updated_at) };
        else (store[row.kind] ||= {})[id] = { ...row.data, id, _ts: Date.parse(row.updated_at) };
      }
      from += page;
    } while (got === page);
    localStorage.setItem(LS_SYNC, newest);
    if (!outbox.length) state.lastError = ''; // não esconde falha de envio
    persist(); emit();
  } catch (e) {
    state.lastError = 'Falha ao sincronizar: ' + (e.message || e); emit();
  }
}
window.addEventListener('online', () => { state.online = true; emit(); sync(); });
window.addEventListener('offline', () => { state.online = false; emit(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
