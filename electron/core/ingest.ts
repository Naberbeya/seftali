import { simpleParser } from 'mailparser';

export interface Parsed {
  fromName: string; fromAddr: string; toAddr: string; subject: string; date: number;
  text: string; html: string | null; snippet: string;
}

const MAX_HTML = 600_000;

export function stripHtml(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*/g, '\n\n').trim();
}

/** Ham RFC 822 iletiyi çözer. Ağ yok; tek başına test edilebilir. */
export async function parseSource(source: Buffer | string, fallbackDate = 0): Promise<Parsed> {
  const p = await simpleParser(source);
  const from = p.from?.value?.[0];
  const html = typeof p.html === 'string' ? p.html : null;
  const text = (p.text && p.text.trim()) || (html ? stripHtml(html) : '');
  return {
    fromName: from?.name || from?.address || '',
    fromAddr: from?.address || '',
    toAddr: p.to ? (Array.isArray(p.to) ? p.to.map((t) => t.text).join(', ') : p.to.text) : '',
    subject: p.subject || '(konu yok)',
    date: p.date?.getTime() ?? fallbackDate,
    text,
    html: html && html.length <= MAX_HTML ? html : null,
    snippet: text.replace(/\s+/g, ' ').slice(0, 160),
  };
}
