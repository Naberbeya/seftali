export type FolderKey = 'inbox' | 'starred' | 'sent' | 'drafts' | 'junk' | 'all';
export type PayStatus = 'paid' | 'due' | 'overdue';

export interface FolderInfo { key: FolderKey; label: string; total: number; unread: number; }

export interface MsgRow {
  key: string; // `${folder}|${uid}`
  folder: FolderKey;
  fromName: string;
  fromAddr: string;
  subject: string;
  date: number;
  snippet: string;
  unread: boolean;
  starred: boolean;
  group: string | null;
  status: PayStatus | null;
  amount: number | null;
  currency: string | null;
  dueDate: string | null;
}

export interface MsgFull extends MsgRow { toAddr: string; text: string; html: string | null; }

export interface PaymentItem extends MsgRow { group: string; status: PayStatus; manual: boolean; }

export interface GroupSummary {
  name: string;
  custom: boolean;
  keywords: string[];
  count: number; // tamamlanmış ödeme sayısı (tüm zamanlar)
}

export interface MonthTotal { month: string; totals: Record<string, number>; count: number; } // month: YYYY-AA

export interface PaymentsOverview {
  groups: GroupSummary[];
  items: PaymentItem[]; // tamamlanmış ödemeler + ödenecek faturalar, yeniden eskiye
  months: MonthTotal[]; // son 12 ay, eskiden yeniye; yalnız tamamlanmış ödemeler
  due: Record<string, number>; // ödenecek fatura toplamı (harcamaya katılmaz)
  dueCount: number;
}

export interface SyncState {
  state: 'idle' | 'running' | 'error';
  message: string;
  done: number;
  total: number;
  last: number | null;
}

export interface ListQuery { folder?: FolderKey; unreadOnly?: boolean; paymentsOnly?: boolean; group?: string; q?: string; limit?: number; }
