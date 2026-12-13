// Ödeme motoru (sürüm 2): yalnız GERÇEKTEN TAMAMLANMIŞ ödemeleri bulur.
// Saf fonksiyonlar; ağ ve disk yok.
//
// İlke: karttan/bankadan para çıktığını gösteren iletiler sayılır (makbuz, dekont, "ödemeniz alındı",
// sipariş onayı, e-arşiv fatura). Reklam, reddedilen/iptal edilen ödeme, deneme süresi, kargo durumu,
// mağaza cüzdanından/hediye kodundan yapılan harcama sayılmaz (para zaten yüklemede sayıldı).

export type PayStatus = 'paid' | 'due' | 'overdue';
export type Strength = 'payment' | 'order' | 'bill';

export interface PayInfo {
  group: string;
  amount: number | null;
  currency: string | null;
  dueDate: string | null; // YYYY-AA-GG (yalnız ödenecek faturalarda)
  status: PayStatus;
  strength: Strength;
  refs: string[];
}

export interface GroupRule { name: string; keywords: string[]; }

export const BUILTIN_GROUPS: GroupRule[] = [
  { name: 'Abonelikler', keywords: ['abonelik', 'aboneliğiniz yenilendi', 'otomatik yenilenen', 'subscription', 'renewal', 'membership', 'üyelik', '/ay', '/yıl', 'netflix', 'spotify', 'youtube premium', 'youtube music', 'icloud', 'google one', 'apple.com/bill', 'disney', 'exxen', 'blutv', 'chatgpt', 'openai', 'anthropic', 'claude', 'github', 'adobe', 'microsoft 365', 'cloudflare'] },
  { name: 'Oyun', keywords: ['steam', 'valve', 'riot', 'valorant', 'epic games', 'playstation', 'xbox', 'nintendo', 'kabasakal', 'oyun', 'game', 'minecraft', 'aesirmc', 'pubg', 'robux'] },
  { name: 'Alışveriş', keywords: ['amazon', 'trendyol', 'hepsiburada', 'n11', 'çiçeksepeti', 'getir', 'yemeksepeti', 'migros', 'a101', 'koton', 'lc waikiki', 'collection'] },
  { name: 'Faturalar', keywords: ['e-fatura', 'e-arşiv', 'elektrik', 'doğalgaz', 'su faturası', 'internet faturası', 'turkcell', 'vodafone', 'türk telekom', 'turknet', 'superonline', 'enerjisa', 'igdaş', 'iski', 'son ödeme'] },
  { name: 'Banka', keywords: ['havale', 'eft', 'fast ', 'para transferi', 'kredi kartı', 'kart ekstresi', 'hesap özeti', 'akbank', 'garanti bbva', 'yapı kredi', 'iş bankası', 'ziraat', 'denizbank', 'qnb', 'enpara', 'papara', 'halkbank', 'vakıfbank', 'kuveyt türk'] },
  { name: 'Sigorta ve Vergi', keywords: ['poliçe', 'sigorta', 'vergi', 'harç', 'mtv', 'sgk', 'e-devlet', 'gelir idaresi', 'belediye', 'emlak', 'trafik cezası'] },
];
const FALLBACK_GROUP = 'Alışveriş';
/** Yinelenen abonelik ödemesi olduğunu açıkça söyleyen ifadeler. */
const SUBSCRIPTION = /(otomatik yenilenen abonelik|aboneliğiniz yenilendi|abonelik satın aldınız|aboneliği için|aboneliğiniz için|\/ay\b|\/yıl\b|per month|subscription (renewed|receipt)|your subscription)/;

// --- örüntüler (küçük harf, tr) --------------------------------------------------------------

/** Konu bunlardan birini içeriyorsa ödeme DEĞİLDİR. */
const NEG_SUBJECT = /(reddedildi|declined|başarısız|tamamlanamadı|failed|unsuccessful|iptal|cancel|askıya|suspend|sona er|expir|deneme|trial|kargoya verildi|teslim edildi|dağıtıma çıktı|shipped|delivered|out for delivery|hoş ?geldin|welcome|ön sipariş|pre-?order|bülten|newsletter|webinar|doğrula|verify|giriş yap|sign in|abone oldunuz|iade|refund|indirim|kampanya|fırsat|kupon|hediye kodu|davet|güncellendi|security|güvenlik)/;

/** Gövdede bunlar varsa ödeme yine sayılmaz (ödeme işlemi başarısız/ileri tarihli). */
const NEG_BODY = /(ödeme(niz)? (alınamadı|reddedildi|başarısız)|tamamlanamadı|payment (failed|declined)|ilk ödeme .{0,40}tarihinde alınacak|will be charged on)/;

/** Mağaza cüzdanı / hediye kodu ile yapılan harcama: para yüklemede zaten sayıldı. */
const STORE_CREDIT = /(ödeme (yöntemi|aracı|şekli)\s*:?\s*(steam cüzdanı|riot access|hediye kart|gift card|bakiye|wallet|cüzdan)|cüzdanınızdan .{0,25}alındı|paid (with|from) (your )?(wallet|balance|store credit))/;

/** Kesin ödeme kanıtı (konu). */
const PAID_SUBJECT = /(makbuz|receipt|dekont|ödeme bildirimi|ödeme başarılı|ödemeniz alındı|payment (received|successful|confirm)|satın ?al[ıi]m(ınız|ın)? için teşekkür|satım alımınız için teşekkür|purchase confirmed|order confirm|sipariş onay|faturanız ödendi|invoice paid|bakiye eklediniz|e-arşiv fatura|e-fatura|satın alım onay)/;
const EINVOICE = /e-arşiv|e-fatura/;

/** Kesin ödeme kanıtı (gövde). */
const PAID_BODY = /(ödeme işleminiz tamamlandı|ödemeniz (başarıyla )?(alındı|tamamlandı)|ödemeniz başarıyla|tahsil edilmiştir|aboneliğiniz yenilendi|bir abonelik satın aldınız|yedek ödeme yöntemi kullanıldı|thank you for your (payment|purchase)|payment (received|successful)|cüzdanınıza .{0,20}eklendi|bu e-posta iletisi bir makbuz|amount paid)/;

/** Sipariş onayı (ödeme kelimesi yok ama sipariş alındı). */
const ORDER_SUBJECT = /(sipariş edildi|siparişiniz (alındı|oluşturuldu|onaylandı)|order (placed|received)|your order)/;

/** Ödenecek fatura (henüz ödenmemiş, harcamaya katılmaz). */
const BILL = /(faturanız (hazır|kesildi|oluştu)|fatura(nız)? hatırlatma|invoice is (available|ready)|ekstreniz hazır|hesap özetiniz|son ödeme tarihi|ödenecek tutar|amount due|due on)/;

/** Sipariş iptali: içindeki sipariş numarası ödemeden düşülür. */
const CANCEL_SUBJECT = /(sipariş(iniz)? .{0,30}iptal edildi|siparişiniz iptal|order (has been |was )?cancel)/;

const DUE_KEY_RE = /(?:son ödeme(?: tarihi)?|vade(?: tarihi)?|due date|due on|pay by|son gün)/i;

const MONTHS: Record<string, number> = {
  ocak: 1, şubat: 2, mart: 3, nisan: 4, mayıs: 5, haziran: 6, temmuz: 7, ağustos: 8, eylül: 9, ekim: 10, kasım: 11, aralık: 12,
  oca: 1, şub: 2, mar: 3, nis: 4, may: 5, haz: 6, tem: 7, ağu: 8, eyl: 9, eki: 10, kas: 11, ara: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const CUR: Record<string, string> = { '₺': 'TRY', tl: 'TRY', try: 'TRY', '$': 'USD', usd: 'USD', '€': 'EUR', eur: 'EUR' };

// --- sayılar ---------------------------------------------------------------------------------

/** "1.234,56" · "1,234.56" · "1234,5" · "12.50" · "500.0000" biçimlerini sayıya çevirir. 0 geçerlidir. */
export function parseNumber(raw: string): number | null {
  let s = raw.trim().replace(/\s/g, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const lastDot = s.lastIndexOf('.');
  const lastCom = s.lastIndexOf(',');
  if (lastDot >= 0 && lastCom >= 0) {
    const dec = Math.max(lastDot, lastCom);
    const intPart = s.slice(0, dec).replace(/[.,]/g, '');
    s = `${intPart}.${s.slice(dec + 1)}`;
  } else if (lastCom >= 0) {
    const after = s.length - lastCom - 1;
    s = after === 3 && s.indexOf(',') === lastCom && s.length > 4 ? s.replace(',', '') : s.replace(/,/g, '.');
    if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  } else if (lastDot >= 0) {
    const after = s.length - lastDot - 1;
    const dots = (s.match(/\./g) || []).length;
    if (dots > 1 && after <= 2) s = `${s.slice(0, lastDot).replace(/\./g, '')}.${s.slice(lastDot + 1)}`; // 1.489.00
    else if (after === 3 || dots > 1) s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

const NUM = '(\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,4})?|\\d+(?:[.,]\\d{1,4})?)';
const AMOUNT_RES = [
  new RegExp(`(₺|\\$|€)\\s*${NUM}`, 'g'),
  new RegExp(`${NUM}\\s*(₺|TL|TRY|USD|EUR|\\$|€)(?![A-Za-zÇĞİÖŞÜçğıöşü])`, 'gi'),
  new RegExp(`(?<![A-Za-z])(TL|TRY|USD|EUR)\\s*${NUM}`, 'gi'),
];

interface Found { value: number; currency: string; index: number; end: number; }

export function findAmounts(text: string): Found[] {
  const out: Found[] = [];
  for (const re of AMOUNT_RES) {
    re.lastIndex = 0;
    for (let m: RegExpExecArray | null; (m = re.exec(text)); ) {
      const a = m[1], b = m[2];
      const [numStr, curStr] = /^\d/.test(a) ? [a, b] : [b, a];
      const value = parseNumber(numStr);
      const currency = CUR[curStr.toLowerCase()];
      if (value !== null && currency) out.push({ value, currency, index: m.index, end: m.index + m[0].length });
    }
  }
  return out.sort((x, y) => x.index - y.index);
}

const KEY_STRONG = /(bu işlem için toplamınız|genel toplam|ödenecek tutar|fatura tutar[ıi]?|toplam tutar|grand total|amount paid|total paid|total charged)\s*[:\-]?\s*$/;
const KEY = /(toplam|total|tutar[ıi]?|amount|bedel|price paid)\s*[:\-]?\s*$/;
const KEY_BAD = /(ara ?topl|subtotal|kdv|vat|tax|vergi|indirim|discount|kazanç|tasarruf|bakiyesi?)\s*[:\-]?\s*[^\n]{0,12}$/;

/** Tutar: "bu işlem için toplamınız / toplam / tutar" anahtarının hemen ardındaki son değer; yoksa ilk tutar. */
export function pickAmount(text: string): { amount: number; currency: string } | null {
  const found = findAmounts(text);
  if (!found.length) return null;
  let best: { f: Found; score: number } | null = null;
  let prevEnd = 0;
  for (const f of found) {
    const ctx = text.slice(Math.max(prevEnd, f.index - 45), f.index).toLocaleLowerCase('tr');
    if (f.index >= prevEnd) prevEnd = f.end;
    let score = KEY_STRONG.test(ctx) ? 3 : KEY.test(ctx) ? 2 : 0;
    if (score && KEY_BAD.test(ctx) && !KEY_STRONG.test(ctx)) score = 0;
    if (score && (!best || score >= best.score)) best = { f, score };
  }
  const pick = best?.f ?? found[0];
  return { amount: pick.value, currency: pick.currency };
}

const ORDER_HEAD = /(sipariş numarası|order number|order #|sipariş no)/gi;

/** Tek iletide birden çok sipariş varsa (ör. Amazon) her bölümün toplamı alınıp toplanır. */
export function pickTotal(text: string): { amount: number; currency: string } | null {
  const starts: number[] = [];
  ORDER_HEAD.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = ORDER_HEAD.exec(text)); ) starts.push(m.index);
  if (starts.length < 2) return pickAmount(text);
  const seen = new Set<string>();
  const parts: { amount: number; currency: string }[] = [];
  starts.forEach((st, i) => {
    const seg = text.slice(st, starts[i + 1] ?? text.length);
    const ref = /[A-Z0-9][A-Z0-9.\-]{5,}/.exec(seg.slice(0, 80))?.[0] ?? `#${i}`;
    if (seen.has(ref)) return; // aynı sipariş metinde iki kez geçiyorsa bir kez say
    seen.add(ref);
    const a = pickAmount(seg);
    if (a) parts.push(a);
  });
  if (parts.length < 2 || parts.some((p) => p.currency !== parts[0].currency)) return pickAmount(text);
  return { amount: Math.round(parts.reduce((n, p) => n + p.amount, 0) * 100) / 100, currency: parts[0].currency };
}

// --- tarih -----------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');
const validDate = (y: number, m: number, d: number) => y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;

export function pickDueDate(text: string): string | null {
  const head = `${DUE_KEY_RE.source}[^\\d\\n]{0,25}`;
  const dmy = new RegExp(`${head}(\\d{1,2})\\s*([./-]|\\s)\\s*(\\d{1,2}|[A-Za-zÇĞİÖŞÜçğıöşü]+)\\s*[./-]?\\s*(\\d{4})`, 'i').exec(text);
  if (dmy) {
    const d = Number(dmy[1]);
    let mo = Number(dmy[3]);
    if (Number.isNaN(mo)) mo = MONTHS[dmy[3].toLocaleLowerCase('tr')] ?? 0;
    const y = Number(dmy[4]);
    if (validDate(y, mo, d)) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  const mdy = new RegExp(`${DUE_KEY_RE.source}\\s*:?\\s*([A-Za-z]+)\\s+(\\d{1,2}),?\\s+(\\d{4})`, 'i').exec(text);
  if (mdy) {
    const mo = MONTHS[mdy[1].toLowerCase()] ?? 0, d = Number(mdy[2]), y = Number(mdy[3]);
    if (validDate(y, mo, d)) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  return null;
}

// --- referans numaraları ---------------------------------------------------------------------

const REF_RES = [
  /\b\d{3}-\d{7}-\d{7}\b/g, // Amazon
  /\bGPA\.\d{4}-\d{4}-\d{4}-\d{5}(?:\.\.\d+)?/g, // Google Play
  /\bP\d{20,}\b/g, // PayTR
  /#([A-Z0-9]{6,})\b/g,
  /(?:fatura no|invoice id|invoice no|işlem kodu|işlem numarası|sipariş numarası|order (?:id|number))\s*:?\s*([A-Z0-9][A-Z0-9-]{5,})/gi,
];

export function extractRefs(text: string): string[] {
  const out = new Set<string>();
  for (const re of REF_RES) {
    re.lastIndex = 0;
    for (let m: RegExpExecArray | null; (m = re.exec(text)); ) out.add((m[1] ?? m[0]).toUpperCase());
  }
  return [...out];
}

// --- sınıflandırma ---------------------------------------------------------------------------

export interface MailLike { fromName: string; fromAddr: string; subject: string; text: string; date: number; }

/** Gönderen alan adının ana parçası: "noreply@mail.kabasakalonline.com" → "kabasakalonline". */
export function senderBase(addr: string): string {
  const host = (addr.split('@')[1] ?? '').toLowerCase();
  const parts = host.split('.').filter(Boolean);
  if (parts.length < 2) return host;
  const sld = new Set(['com', 'net', 'org', 'gov', 'edu', 'co', 'gen', 'web', 'bel', 'av']);
  let i = parts.length - 2;
  if (sld.has(parts[i]) && i > 0) i--;
  return parts[i];
}

function score(hay: string, keywords: string[]): number {
  let n = 0;
  for (const k of keywords) if (k && hay.includes(k)) n++;
  return n;
}

function pickGroup(sender: string, subject: string, body: string, custom: GroupRule[]): string {
  const lower = (s: string) => s.toLocaleLowerCase('tr');
  // Özel kurallar: gönderen veya konu eşleşirse öncelikli.
  for (const g of custom) {
    const kw = g.keywords.map(lower).filter(Boolean);
    if (score(sender, kw) + score(subject, kw) > 0) return g.name;
  }
  if (SUBSCRIPTION.test(`${subject}\n${body}`)) return 'Abonelikler';
  let best: { name: string; pts: number } | null = null;
  for (const g of BUILTIN_GROUPS) {
    const kw = g.keywords.map(lower);
    const pts = score(sender, kw) * 3 + score(subject, kw) * 2 + score(body, kw);
    if (pts > 0 && (!best || pts > best.pts)) best = { name: g.name, pts };
  }
  return best?.name ?? FALLBACK_GROUP;
}

export interface ClassifyOpts { custom?: GroupRule[]; today?: Date; self?: string | null; }

/** Tek iletiyi değerlendirir. Ödeme/sipariş/fatura değilse null. */
export function classify(mail: MailLike, opts: ClassifyOpts = {}): PayInfo | null {
  const { custom = [], today = new Date(), self = null } = opts;
  const lower = (s: string) => s.toLocaleLowerCase('tr');
  const fromAddr = lower(mail.fromAddr);
  if (self && fromAddr === lower(self)) return null; // kendi gönderdiğin rapor/not
  const sender = lower(`${mail.fromName} ${mail.fromAddr}`);
  const subject = lower(mail.subject);
  const text = mail.text.slice(0, 20000);
  const body = lower(text);

  if (NEG_SUBJECT.test(subject)) return null;
  if (NEG_BODY.test(body.slice(0, 4000))) return null;
  if (STORE_CREDIT.test(body)) return null;

  const subjPaid = PAID_SUBJECT.exec(subject);
  const bodyPaid = PAID_BODY.test(body.slice(0, 6000));
  // e-fatura/e-arşiv yalnız başına: son ödeme tarihi varsa henüz ödenmemiş faturadır.
  const invoiceDue = !bodyPaid && !!subjPaid && EINVOICE.test(subjPaid[0]) && DUE_KEY_RE.test(body);
  const paid = !invoiceDue && (!!subjPaid || bodyPaid);
  const order = !paid && !invoiceDue && ORDER_SUBJECT.test(subject);
  const bill = invoiceDue || (!paid && !order && BILL.test(`${subject}\n${body.slice(0, 6000)}`));
  if (!paid && !order && !bill) return null;

  const amt = pickTotal(`${mail.subject}\n${text}`);
  if (!amt || amt.amount <= 0) return null; // tutarsız veya 0 ₺ (ücretsiz) işlem sayılmaz

  const group = pickGroup(sender, subject, body.slice(0, 4000), custom);
  const refs = extractRefs(`${mail.subject}\n${text.slice(0, 8000)}`);

  if (bill) {
    const dueDate = pickDueDate(text);
    if (!dueDate && !/fatura|invoice|ekstre|hesap özeti/.test(subject)) return null;
    const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    return { group, amount: amt.amount, currency: amt.currency, dueDate, status: dueDate && dueDate < todayStr ? 'overdue' : 'due', strength: 'bill', refs };
  }
  return { group, amount: amt.amount, currency: amt.currency, dueDate: null, status: 'paid', strength: paid ? 'payment' : 'order', refs };
}

/** İptal edilen siparişin numaraları (yalnız "siparişiniz iptal edildi" iletileri). */
export function cancelledRefs(mail: MailLike): string[] {
  if (!CANCEL_SUBJECT.test(mail.subject.toLocaleLowerCase('tr'))) return [];
  return extractRefs(`${mail.subject}\n${mail.text.slice(0, 3000)}`);
}

// --- birleştirme: çift sayımı önler ----------------------------------------------------------

export interface Candidate { id: string; mail: MailLike; info: PayInfo; }

const DAY = 86_400_000;

/**
 * Adayları süzer:
 * 1. İptal edilen siparişler düşer.
 * 2. Aynı satıcının ±1 gün içinde ödeme onayı varsa "sipariş alındı" iletisi düşer
 *    (bakiye/ön ödeme ile verilen sipariş; para ödeme onayında sayıldı).
 * 3. Ödeme aracısı (ör. PayTR) dekontu satıcının alan adını anıyorsa ve 30 dk içinde ±%6 tutarlı
 *    satıcı onayı varsa satıcınınki düşer (aracınınki kesilen gerçek tutardır).
 * 4. Aynı gönderen + aynı referans numarası tekrarları düşer.
 * 5. Ödenecek fatura, aynı gönderenden aynı tutarda ±45 gün içinde ödeme varsa düşer.
 */
export function finalize(cands: Candidate[], cancelled: Set<string>): Candidate[] {
  const base = (c: Candidate) => senderBase(c.mail.fromAddr);
  let list = cands.filter((c) => !c.info.refs.some((r) => cancelled.has(r)));

  const payments = list.filter((c) => c.info.strength === 'payment');
  list = list.filter((c) => c.info.strength !== 'order'
    || !payments.some((p) => base(p) === base(c) && Math.abs(p.mail.date - c.mail.date) <= DAY));

  const drop = new Set<string>();
  const used = new Set<string>();
  const pays = list.filter((c) => c.info.strength === 'payment').sort((a, b) => a.mail.date - b.mail.date);
  for (const proc of pays) {
    const procText = proc.mail.text.slice(0, 3000).toLowerCase();
    const match = pays.find((m) => m !== proc && !used.has(m.id) && !drop.has(m.id) && !drop.has(proc.id)
      && base(m) !== base(proc) && base(m).length >= 4 && procText.includes(base(m))
      && m.info.currency === proc.info.currency && m.info.amount && proc.info.amount
      && Math.abs(m.mail.date - proc.mail.date) <= 30 * 60_000
      && Math.abs(m.info.amount - proc.info.amount) <= proc.info.amount * 0.06);
    if (match) { drop.add(match.id); used.add(proc.id); }
  }
  list = list.filter((c) => !drop.has(c.id));

  const seen = new Set<string>();
  list = list.filter((c) => {
    const keys = c.info.refs.map((r) => `${base(c)}|${r}`);
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });

  const paidNow = list.filter((c) => c.info.status === 'paid');
  return list.filter((c) => c.info.strength !== 'bill' || !paidNow.some((p) => base(p) === base(c)
    && p.info.currency === c.info.currency && p.info.amount === c.info.amount && Math.abs(p.mail.date - c.mail.date) <= 45 * DAY));
}
