import { DatabaseSync } from 'node:sqlite';
import { BUILTIN_GROUPS, cancelledRefs, classify, finalize, type Candidate, type GroupRule, type MailLike } from './payments';
import { stripHtml } from './ingest';
import type { FolderInfo, FolderKey, GroupSummary, ListQuery, MonthTotal, MsgFull, MsgRow, PaymentItem, PaymentsOverview } from './types';
import type { Parsed } from './ingest';

export const FOLDER_LABELS: Record<Exclude<FolderKey, 'all'>, string> = {
  inbox: 'Gelen kutusu', starred: 'Yıldızlılar', sent: 'Gönderilenler', drafts: 'Taslaklar', junk: 'Önemsiz',
};

const pad = (n: number) => String(n).padStart(2, '0');
const ym = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const add = (t: Record<string, number>, cur: string, v: number) => { t[cur] = Math.round(((t[cur] ?? 0) + v) * 100) / 100; };
/** Ödeme motoru sürümü: değişince açılışta tüm iletiler yeniden sınıflandırılır. */
export const ENGINE_VERSION = '2';

export class Store {
  db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS messages(
        folder TEXT NOT NULL, uid INTEGER NOT NULL, email_id TEXT NOT NULL,
        from_name TEXT, from_addr TEXT, to_addr TEXT, subject TEXT, date INTEGER,
        gm_seen INTEGER DEFAULT 0, starred INTEGER DEFAULT 0, local_seen INTEGER DEFAULT 0,
        snippet TEXT, text TEXT, html TEXT,
        PRIMARY KEY(folder, uid));
      CREATE INDEX IF NOT EXISTS idx_msg_date ON messages(folder, date DESC);
      CREATE INDEX IF NOT EXISTS idx_msg_email ON messages(email_id);
      CREATE TABLE IF NOT EXISTS payments(
        email_id TEXT PRIMARY KEY, grp TEXT, amount REAL, currency TEXT, due TEXT, status TEXT, manual INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS rules(name TEXT PRIMARY KEY, keywords TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS folders(key TEXT PRIMARY KEY, path TEXT NOT NULL, synced INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
    `);
  }

  close() { this.db.close(); }

  getMeta(k: string): string | null {
    return (this.db.prepare('SELECT value FROM meta WHERE key=?').get(k) as { value: string } | undefined)?.value ?? null;
  }
  setMeta(k: string, v: string) { this.db.prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)').run(k, v); }

  wipe() { this.db.exec('DELETE FROM messages; DELETE FROM payments; DELETE FROM folders; DELETE FROM meta;'); }

  // --- klasörler
  setFolderPath(key: FolderKey, path: string) {
    this.db.prepare('INSERT INTO folders(key,path) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET path=excluded.path').run(key, path);
  }
  folderPath(key: FolderKey): string | null {
    return (this.db.prepare('SELECT path FROM folders WHERE key=?').get(key) as { path: string } | undefined)?.path ?? null;
  }
  markFolderSynced(key: FolderKey) { this.db.prepare('UPDATE folders SET synced=1 WHERE key=?').run(key); }
  isFolderSynced(key: FolderKey): boolean {
    return !!(this.db.prepare('SELECT synced FROM folders WHERE key=?').get(key) as { synced: number } | undefined)?.synced;
  }
  knownUids(folder: FolderKey): Set<number> {
    const rows = this.db.prepare('SELECT uid FROM messages WHERE folder=?').all(folder) as { uid: number }[];
    return new Set(rows.map((r) => r.uid));
  }

  // --- iletiler
  insertMessage(folder: FolderKey, uid: number, emailId: string, p: Parsed, flags: { seen: boolean; starred: boolean }) {
    this.db.prepare(`INSERT OR REPLACE INTO messages(folder,uid,email_id,from_name,from_addr,to_addr,subject,date,gm_seen,starred,snippet,text,html,local_seen)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?, COALESCE((SELECT local_seen FROM messages WHERE folder=? AND uid=?),0))`)
      .run(folder, uid, emailId, p.fromName, p.fromAddr, p.toAddr, p.subject, p.date, flags.seen ? 1 : 0, flags.starred ? 1 : 0, p.snippet, p.text, p.html, folder, uid);
  }

  private rowToMsg(r: any): MsgRow {
    return {
      key: `${r.folder}|${r.uid}`, folder: r.folder, fromName: r.from_name, fromAddr: r.from_addr, subject: r.subject, date: r.date,
      snippet: r.snippet, unread: !(r.gm_seen || r.local_seen), starred: !!r.starred,
      group: r.grp ?? null, status: r.status ?? null, amount: r.amount ?? null, currency: r.currency ?? null, dueDate: r.due ?? null,
    };
  }

  list(q: ListQuery): MsgRow[] {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.folder) { where.push('m.folder=?'); args.push(q.folder); }
    else where.push("m.folder!='all'");
    if (q.unreadOnly) where.push('m.gm_seen=0 AND m.local_seen=0');
    if (q.paymentsOnly) where.push('p.email_id IS NOT NULL');
    if (q.group) { where.push('p.grp=?'); args.push(q.group); }
    if (q.q) {
      const like = `%${q.q.replace(/[%_]/g, '')}%`;
      where.push('(m.subject LIKE ? OR m.from_name LIKE ? OR m.from_addr LIKE ? OR m.text LIKE ?)');
      args.push(like, like, like, like);
    }
    const sql = `SELECT m.folder,m.uid,m.from_name,m.from_addr,m.subject,m.date,m.snippet,m.gm_seen,m.local_seen,m.starred,
        p.grp,p.status,p.amount,p.currency,p.due
      FROM messages m LEFT JOIN payments p ON p.email_id=m.email_id
      WHERE ${where.join(' AND ')} GROUP BY m.folder,m.uid ORDER BY m.date DESC LIMIT ${Math.min(q.limit ?? 200, 500)}`;
    return (this.db.prepare(sql).all(...args) as any[]).map((r) => this.rowToMsg(r));
  }

  get(key: string): MsgFull | null {
    const [folder, uid] = key.split('|');
    const r = this.db.prepare(`SELECT m.*, p.grp,p.status,p.amount,p.currency,p.due FROM messages m LEFT JOIN payments p ON p.email_id=m.email_id
      WHERE m.folder=? AND m.uid=?`).get(folder, Number(uid)) as any;
    if (!r) return null;
    return { ...this.rowToMsg(r), toAddr: r.to_addr, text: r.text, html: r.html };
  }

  markSeen(key: string) {
    const [folder, uid] = key.split('|');
    this.db.prepare('UPDATE messages SET local_seen=1 WHERE folder=? AND uid=?').run(folder, Number(uid));
  }

  folderCounts(): FolderInfo[] {
    return (Object.keys(FOLDER_LABELS) as Exclude<FolderKey, 'all'>[]).map((key) => {
      const r = this.db.prepare('SELECT COUNT(*) c, SUM(CASE WHEN gm_seen=0 AND local_seen=0 THEN 1 ELSE 0 END) u FROM messages WHERE folder=?').get(key) as { c: number; u: number | null };
      return { key, label: FOLDER_LABELS[key], total: r.c, unread: r.u ?? 0 };
    });
  }

  // --- kurallar
  rules(): GroupRule[] {
    return (this.db.prepare('SELECT name,keywords FROM rules ORDER BY name').all() as { name: string; keywords: string }[])
      .map((r) => ({ name: r.name, keywords: JSON.parse(r.keywords) as string[] }));
  }
  saveRule(name: string, keywords: string[]) {
    this.db.prepare('INSERT OR REPLACE INTO rules(name,keywords) VALUES(?,?)').run(name, JSON.stringify(keywords));
  }
  deleteRule(name: string) { this.db.prepare('DELETE FROM rules WHERE name=?').run(name); }

  setManualGroup(key: string, group: string | null) {
    const [folder, uid] = key.split('|');
    const m = this.db.prepare('SELECT email_id FROM messages WHERE folder=? AND uid=?').get(folder, Number(uid)) as { email_id: string } | undefined;
    if (!m) return;
    if (group === null) this.db.prepare('DELETE FROM payments WHERE email_id=? AND manual=1').run(m.email_id);
    else {
      const old = this.db.prepare('SELECT * FROM payments WHERE email_id=?').get(m.email_id) as any;
      // Elle eklenen ileti tamamlanmış ödeme sayılır; tutar okunabiliyorsa korunur.
      this.db.prepare('INSERT OR REPLACE INTO payments(email_id,grp,amount,currency,due,status,manual) VALUES(?,?,?,?,?,?,1)')
        .run(m.email_id, group, old?.amount ?? null, old?.currency ?? null, null, 'paid');
    }
    this.reclassify();
  }

  /** Motor sürümü değiştiyse yeniden sınıflandırır (eski hatalı sonuçlar silinir). */
  ensureEngine() {
    if (this.getMeta('engine') !== ENGINE_VERSION) { this.reclassify(); this.setMeta('engine', ENGINE_VERSION); }
  }

  /** Tüm iletileri yeniden sınıflandırır; elle atanmış gruplar korunur. */
  reclassify(today = new Date()) {
    const custom = this.rules();
    const self = this.getMeta('self');
    const manual = new Set((this.db.prepare('SELECT email_id FROM payments WHERE manual=1').all() as { email_id: string }[]).map((r) => r.email_id));
    // Gönderilen, taslak ve önemsiz iletiler ödeme sayılmaz.
    const rows = this.db.prepare(`SELECT email_id, from_name, from_addr, subject, text, html, date FROM messages
      WHERE folder IN ('inbox','starred','all') GROUP BY email_id`).all() as any[];
    const cands: Candidate[] = [];
    const cancelled = new Set<string>();
    for (const r of rows) {
      // Düz metin bölümü çoğu zaman tutarı içermez (ör. Steam); HTML'den çıkarılan metin de eklenir.
      const plain = r.text ?? '';
      const fromHtml = r.html ? stripHtml(r.html) : '';
      const text = fromHtml.length >= 200 ? fromHtml : fromHtml ? `${plain}\n${fromHtml}` : plain;
      const mail: MailLike = { fromName: r.from_name ?? '', fromAddr: r.from_addr ?? '', subject: r.subject ?? '', text, date: r.date ?? 0 };
      cancelledRefs(mail).forEach((x) => cancelled.add(x));
      if (manual.has(r.email_id)) continue;
      const info = classify(mail, { custom, today, self });
      if (info) cands.push({ id: r.email_id, mail, info });
    }
    const final = finalize(cands, cancelled);
    this.db.exec('BEGIN');
    try {
      this.db.exec('DELETE FROM payments WHERE manual=0');
      const ins = this.db.prepare('INSERT OR REPLACE INTO payments(email_id,grp,amount,currency,due,status,manual) VALUES(?,?,?,?,?,?,0)');
      for (const c of final) ins.run(c.id, c.info.group, c.info.amount, c.info.currency, c.info.dueDate, c.info.status);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  payments(today = new Date()): PaymentsOverview {
    const rows = this.db.prepare(`SELECT m.folder,m.uid,m.from_name,m.from_addr,m.subject,m.date,m.snippet,m.gm_seen,m.local_seen,m.starred,
        p.grp,p.status,p.amount,p.currency,p.due,p.manual
      FROM payments p JOIN messages m ON m.email_id=p.email_id
      GROUP BY p.email_id ORDER BY MAX(m.folder!='all') DESC, m.date DESC`).all() as any[];
    const items: PaymentItem[] = rows.map((r) => ({ ...this.rowToMsg(r), group: r.grp, status: r.status === 'paid' || r.status === 'overdue' ? r.status : r.status === 'due' ? 'due' : 'paid', manual: !!r.manual }))
      .sort((a, b) => b.date - a.date);

    const custom = this.rules();
    const names = [...BUILTIN_GROUPS.map((g) => g.name), ...custom.map((c) => c.name).filter((n) => !BUILTIN_GROUPS.some((g) => g.name === n))];
    const groups: GroupSummary[] = names.map((name) => {
      const c = custom.find((x) => x.name === name);
      return { name, custom: !!c, keywords: c?.keywords ?? BUILTIN_GROUPS.find((g) => g.name === name)!.keywords, count: items.filter((i) => i.group === name && i.status === 'paid').length };
    });

    // Son 12 ay (bu ay dahil), yalnız tamamlanmış ödemeler.
    const months: MonthTotal[] = [];
    for (let k = 11; k >= 0; k--) {
      const d = new Date(today.getFullYear(), today.getMonth() - k, 1);
      months.push({ month: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, totals: {}, count: 0 });
    }
    const due: Record<string, number> = {};
    let dueCount = 0;
    for (const i of items) {
      if (i.status === 'paid') {
        const mt = months.find((m) => m.month === ym(i.date));
        if (mt) { mt.count++; if (i.amount && i.currency) add(mt.totals, i.currency, i.amount); }
      } else { dueCount++; if (i.amount && i.currency) add(due, i.currency, i.amount); }
    }
    return { groups, items, months, due, dueCount };
  }
}
