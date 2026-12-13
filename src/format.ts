const SYM: Record<string, string> = { TRY: '₺', USD: '$', EUR: '€' };

export const sym = (c: string | null) => (c ? SYM[c] ?? c : '');

export function money(v: number, c: string | null, digits = 2): string {
  return `${sym(c)}${v.toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function shortDate(ms: number, now = new Date()): string {
  const d = new Date(ms);
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function longDate(ms: number): string {
  return new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function dueParts(due: string): { day: string; mon: string } {
  const [y, m, d] = due.split('-').map(Number);
  return { day: String(d), mon: new Date(y, m - 1, 1).toLocaleDateString('tr-TR', { month: 'short' }).toLocaleUpperCase('tr') };
}

export const STATUS_LABEL: Record<string, string> = { paid: 'Ödendi', due: 'Ödenecek', overdue: 'Süresi geçti' };
export const STATUS_CLASS: Record<string, string> = { paid: 't', due: 'a', overdue: '' };

const pad2 = (n: number) => String(n).padStart(2, '0');
/** Zaman damgasından "YYYY-AA". */
export const monthOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
/** "2026-11" → "Kasım 2026" (kısa: "Kas"). */
export function monthLabel(ym: string, short = false): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  if (short) return d.toLocaleDateString('tr-TR', { month: 'short' });
  const name = d.toLocaleDateString('tr-TR', { month: 'long' });
  return `${name.charAt(0).toLocaleUpperCase('tr')}${name.slice(1)} ${y}`;
}

export const GROUP_COLOR: Record<string, string> = {
  Faturalar: '#f2613f', Abonelikler: '#9b7bd6', Oyun: '#2f6fd6', Banka: '#14907f', Alışveriş: '#c98a12', 'Sigorta ve Vergi': '#3b1d36',
};
export const groupColor = (name: string) => GROUP_COLOR[name] ?? '#d9569a';

export function initials(name: string): string {
  const p = name.replace(/[<>"]/g, '').trim().split(/\s+/);
  return ((p[0]?.[0] ?? '?') + (p.length > 1 ? p[p.length - 1][0] : '')).toLocaleUpperCase('tr');
}
export function avatarHue(s: string): number { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
