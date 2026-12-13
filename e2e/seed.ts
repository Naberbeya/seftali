// YALNIZCA TEST: geçici userData klasörüne şifreli hesap kaydı ve .eml örnekleri yazar. Ürün verisine dokunmaz.
import { app, safeStorage } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ENGINE_VERSION, Store } from '../electron/core/db';
import { parseSource } from '../electron/core/ingest';

const eml = (from: string, subject: string, body: string, date: string, html = false) =>
  `From: ${from}\r\nTo: test@example.com\r\nSubject: ${subject}\r\nDate: ${date}\r\nMIME-Version: 1.0\r\nContent-Type: ${html ? 'text/html' : 'text/plain'}; charset=utf-8\r\n\r\n${body}\r\n`;

const now = new Date().toUTCString().replace('GMT', '+0000'); // "bu ay" ödemesi için
const FIX: { folder: 'inbox' | 'sent'; from: string; subject: string; body: string; date: string; html?: boolean; seen?: boolean }[] = [
  { folder: 'inbox', from: 'Enerjisa <fatura@enerjisa.test>', subject: 'Elektrik faturanız hazır', body: 'Sayın müşterimiz, ödenecek tutar: 842,15 TL. Son ödeme tarihi: 05.11.2030', date: 'Tue, 27 Oct 2026 09:10:00 +0300' },
  { folder: 'inbox', from: 'Spotify <no-reply@spotify.test>', subject: 'Your receipt from Spotify', body: 'Thank you for your payment. Total 59,99 TL', date: now },
  { folder: 'inbox', from: 'Ayşe Yılmaz <ayse@example.com>', subject: 'Hafta sonu planı', body: 'Cumartesi görüşelim mi?', date: 'Mon, 26 Oct 2026 08:00:00 +0300', seen: true },
  { folder: 'inbox', from: 'Örnek Banka <ekstre@banka.test>', subject: 'Kredi kartı ekstreniz', body: '<p>Dönem borcu <b>3.250,00 TL</b>. Son ödeme tarihi: 10.10.2026</p><img src="https://tracker.example.com/p.gif">', date: 'Sun, 25 Oct 2026 08:00:00 +0300', html: true },
  // Sayılmaması gerekenler: reklam ve reddedilen ödeme
  { folder: 'inbox', from: 'Samsung <kampanya@email.samsung.test>', subject: 'Yeni Galaxy - Ön sipariş verin', body: 'Şimdi yalnızca 51.999 TL', date: now },
  { folder: 'inbox', from: 'Google Play <googleplay-noreply@google.test>', subject: 'Spotify aboneliği için yapılan ödeme reddedildi', body: 'Ödemeniz alınamadı. ₺99,00/ay', date: now },
  { folder: 'sent', from: 'Ben <test@example.com>', subject: 'Re: Hafta sonu planı', body: 'Olur.', date: 'Mon, 26 Oct 2026 09:00:00 +0300', seen: true },
];

app.setName('Şeftali'); // ana uygulamayla aynı Anahtar Zinciri girdisi
app.dock?.hide(); // test sırasında Dock'ta simge görünmesin
if (process.env.SEFTALI_USER_DATA) app.setPath('userData', process.env.SEFTALI_USER_DATA);

app.whenReady().then(async () => {
  const dir = app.getPath('userData');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'account.bin'), await safeStorage.encryptStringAsync(JSON.stringify({ email: 'test@example.com', password: 'xxxxxxxxxxxxxxxx' })));
  const store = new Store(path.join(dir, 'seftali.db'));
  let uid = 1;
  for (const f of FIX) {
    const p = await parseSource(eml(f.from, f.subject, f.body, f.date, f.html), 0);
    store.insertMessage(f.folder, uid, `test:${uid}`, p, { seen: !!f.seen, starred: false });
    uid++;
  }
  store.setMeta('self', 'test@example.com');
  store.reclassify();
  store.setMeta('engine', ENGINE_VERSION);
  store.setMeta('lastSync', String(Date.now()));
  store.close();
  app.quit();
});
