import { ImapFlow } from 'imapflow';
import { parseSource } from './ingest';
import type { Store } from './db';
import type { FolderKey } from './types';

export interface Account { email: string; password: string; }
export type Progress = (done: number, total: number, message: string) => void;

const HOST = process.env.SEFTALI_IMAP_HOST || 'imap.gmail.com';
const PORT = Number(process.env.SEFTALI_IMAP_PORT || 993);
const FIRST_LIMIT = 200;
const SCAN_LIMIT = 800;
const BATCH = 20;

// Gmail'e özgü arama: son 12 ayın işlem iletileri (Tüm Postalar'da). Tanıtım/sosyal sekmeleri hariç;
// asıl ayıklamayı ödeme motoru yapar, bu yalnız hangi iletilerin indirileceğini belirler.
const PAYMENT_QUERY =
  'newer_than:365d -category:promotions -category:social (makbuz OR dekont OR receipt OR fatura OR invoice OR "satın alım" OR "satım alım" OR sipariş OR ödeme OR payment OR purchase OR bakiye OR abonelik OR subscription OR ekstre OR "e-arşiv" OR order)';

const SPECIAL: Record<string, FolderKey> = {
  '\\Sent': 'sent', '\\Drafts': 'drafts', '\\Junk': 'junk', '\\Flagged': 'starred', '\\All': 'all',
};

export function friendlyError(e: any): string {
  if (e?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|auth/i.test(String(e?.response ?? e?.message))) {
    return 'Gmail adresi veya uygulama parolası hatalı. 16 haneli uygulama parolasını boşluksuz da girebilirsin.';
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|EAI_AGAIN/.test(String(e?.code ?? e?.message))) {
    return 'Gmail sunucusuna ulaşılamadı. İnternet bağlantını kontrol et.';
  }
  if (/IMAP.*disabled|not enabled/i.test(String(e?.message))) return 'Gmail ayarlarında IMAP erişimi kapalı.';
  return `Bağlantı hatası: ${e?.message ?? e}`;
}

export function makeClient(a: Account): ImapFlow {
  const c = new ImapFlow({ host: HOST, port: PORT, secure: true, auth: { user: a.email, pass: a.password.replace(/\s/g, '') }, logger: false, socketTimeout: 60_000 });
  c.on('error', () => { /* hata connect/fetch çağrısından yakalanır */ });
  return c;
}

/** Yalnızca giriş dener; iletilere dokunmaz. */
export async function verify(a: Account): Promise<void> {
  const c = makeClient(a);
  try { await c.connect(); } finally { try { await c.logout(); } catch { /* yoksay */ } }
}

async function discoverFolders(c: ImapFlow, store: Store) {
  store.setFolderPath('inbox', 'INBOX');
  for (const box of await c.list()) {
    const key = box.specialUse ? SPECIAL[box.specialUse] : undefined;
    if (key) store.setFolderPath(key, box.path);
  }
}

async function fetchUids(c: ImapFlow, store: Store, key: FolderKey, path: string, uids: number[], onProgress: Progress, base: number, total: number) {
  const lock = await c.getMailboxLock(path, { readOnly: true }); // EXAMINE: Gmail'de "okundu" işareti değişmez
  try {
    let done = base;
    for (let i = 0; i < uids.length; i += BATCH) {
      const batch = uids.slice(i, i + BATCH);
      for await (const m of c.fetch(batch.join(','), { uid: true, flags: true, envelope: true, emailId: true, source: { maxLength: 800_000 } } as any, { uid: true })) {
        if (!m.source) continue;
        const parsed = await parseSource(m.source, m.envelope?.date ? new Date(m.envelope.date).getTime() : 0);
        const flags = m.flags ?? new Set<string>();
        store.insertMessage(key, m.uid, String((m as any).emailId ?? `${key}:${m.uid}`), parsed, { seen: flags.has('\\Seen'), starred: flags.has('\\Flagged') });
      }
      done += batch.length;
      onProgress(done, total, 'İletiler okunuyor');
    }
  } finally { lock.release(); }
}

async function newUids(c: ImapFlow, store: Store, key: FolderKey, path: string, limit: number, search?: object): Promise<number[]> {
  const lock = await c.getMailboxLock(path, { readOnly: true });
  try {
    const all = ((await c.search(search ?? { all: true }, { uid: true })) || []) as number[];
    const known = store.knownUids(key);
    return all.sort((a, b) => b - a).slice(0, limit).filter((u) => !known.has(u)).sort((a, b) => a - b);
  } finally { lock.release(); }
}

/** Gelen kutusu + ödeme taraması. Klasör seçilmişse o klasör de eşitlenir. */
export async function syncAll(a: Account, store: Store, onProgress: Progress, extra?: FolderKey): Promise<void> {
  const c = makeClient(a);
  await c.connect();
  try {
    await discoverFolders(c, store);
    const plan: { key: FolderKey; path: string; uids: number[] }[] = [];
    onProgress(0, 0, 'Klasörler taranıyor');
    const inbox = await newUids(c, store, 'inbox', 'INBOX', FIRST_LIMIT);
    plan.push({ key: 'inbox', path: 'INBOX', uids: inbox });

    const allPath = store.folderPath('all');
    if (allPath) {
      const scan = await newUids(c, store, 'all', allPath, SCAN_LIMIT, { gmraw: PAYMENT_QUERY });
      plan.push({ key: 'all', path: allPath, uids: scan });
    }
    if (extra && extra !== 'inbox' && extra !== 'all') {
      const p = store.folderPath(extra);
      if (p) plan.push({ key: extra, path: p, uids: await newUids(c, store, extra, p, 60) });
    }

    const total = plan.reduce((n, p) => n + p.uids.length, 0);
    let base = 0;
    for (const p of plan) {
      if (p.uids.length) await fetchUids(c, store, p.key, p.path, p.uids, onProgress, base, total);
      base += p.uids.length;
      store.markFolderSynced(p.key);
    }
    store.reclassify();
    store.setMeta('lastSync', String(Date.now()));
  } finally { try { await c.logout(); } catch { /* yoksay */ } }
}
