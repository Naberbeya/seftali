import { _electron as electron } from 'playwright';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'e2e/out'); mkdirSync(out, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n}`); };
// Gizli pencereli Electron'da app.close() ara sıra bitmiyor: süreci doğrudan sonlandır, 5 sn içinde kapanmazsa öldür.
async function closeApp(a) {
  const proc = a.process();
  const gone = new Promise((r) => { if (proc.exitCode !== null) r(); else proc.once('exit', r); });
  await a.evaluate(({ app: e }) => setTimeout(() => e.exit(0), 50)).catch(() => {});
  await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
  if (proc.exitCode === null) proc.kill('SIGKILL');
}

// 1) Boş kurulum: hesap yok
const emptyDir = mkdtempSync(path.join(tmpdir(), 'seftali-empty-'));
let app = await electron.launch({ args: [root], env: { ...process.env, SEFTALI_USER_DATA: emptyDir, SEFTALI_HIDDEN: '1' } });
let w = await app.firstWindow();
await w.waitForSelector('.connect');
ok(await w.locator('h2', { hasText: "Gmail'i bağla" }).count() === 1, 'hesap yokken bağlantı ekranı açılır');
ok(await w.locator('.rail button[disabled]').count() === 2, 'hesap yokken Posta ve Ödemeler pasif');
ok((await w.locator('.sync').innerText()).includes('bağlı değil'), 'durum çubuğu "bağlı değil" der');
await w.fill('#em', 'gecersiz'); await w.fill('#pw', 'abcdefghabcdefgh'); await w.click('.cta');
await w.waitForSelector('.err');
ok((await w.locator('.err').innerText()).includes('Geçerli bir Gmail adresi'), 'geçersiz adres anında reddedilir');
await w.screenshot({ path: path.join(out, '1-baglanti.png') });
// gerçek Gmail'e yanlış parola: kimlik doğrulama hatası dönmeli (ağ yoksa ağ hatası kabul)
await w.fill('#em', 'seftali.test.yok@gmail.com'); await w.fill('#pw', 'aaaa bbbb cccc dddd'); await w.click('.cta');
await w.waitForFunction(() => document.querySelector('.err') && !document.querySelector('.cta')?.disabled, null, { timeout: 40000 });
const msg = await w.locator('.err').innerText();
ok(/hatalı|ulaşılamadı/.test(msg), `Gmail'e yanlış parola → anlaşılır hata (${msg.slice(0, 60)}…)`);
await closeApp(app);

// 2) Test iletileriyle dolu kurulum
const dir = mkdtempSync(path.join(tmpdir(), 'seftali-data-'));
// Aynı başlatıcıyla tohumla: Playwright başka Anahtar Zinciri bayrakları kullanıyor, şifre çözme ancak böyle eşleşir.
const seeder = await electron.launch({ args: [path.join(root, 'dist-electron/seed.js')], env: { ...process.env, SEFTALI_USER_DATA: dir } });
await seeder.process().once('exit', () => {}); await new Promise((r) => seeder.process().on('exit', r));
app = await electron.launch({ args: [root], env: { ...process.env, SEFTALI_USER_DATA: dir, SEFTALI_IMAP_HOST: '127.0.0.1', SEFTALI_IMAP_PORT: '1', SEFTALI_HIDDEN: '1' } });
w = await app.firstWindow();
await w.setViewportSize({ width: 1320, height: 840 }).catch(() => {});
await w.waitForSelector('.mail');
await w.waitForSelector('.msg');
ok(await w.locator('.msg').count() === 6, 'gelen kutusunda 6 ileti listelenir');
ok((await w.locator('.badge').innerText()).trim() === '5', 'okunmamış sayacı 5');
await w.waitForTimeout(1500);
ok((await w.locator('.sync').innerText()).includes('ulaşılamadı'), 'sunucuya ulaşılamazsa durum çubuğu anlaşılır hata verir');
ok(await w.locator('.msg').count() === 6, 'eşitleme hatası mevcut iletileri silmez');
await w.screenshot({ path: path.join(out, '2-posta.png') });

await w.locator('.msg', { hasText: 'Kredi kartı ekstreniz' }).click();
await w.waitForSelector('.subject');
ok((await w.locator('.subject').innerText()).includes('Kredi kartı ekstreniz'), 'ileti açılır');
ok(await w.locator('.body iframe').count() === 1 && await w.locator('.notice').count() === 1, 'HTML ileti kum havuzunda, uzak görsel engel uyarısı var');
const sandbox = await w.locator('.body iframe').getAttribute('sandbox');
ok(!/allow-scripts|allow-same-origin/.test(sandbox), 'iframe betik ve same-origin izni vermez');
ok((await w.locator('.pay-card').innerText()).includes('Banka'), 'ödeme kartı grubu Banka gösterir');
await w.waitForTimeout(700);
await w.screenshot({ path: path.join(out, '3-ileti.png') });

await w.click('.tabs button:nth-child(4)'); // Ödemeler sekmesi (thumb ilk çocuk)
await w.waitForTimeout(400);
ok(await w.locator('.msg').count() === 3, 'Ödemeler sekmesi 3 ödeme iletisini listeler (reklam ve reddedilen yok)');
await w.click('.tabs button:nth-child(3)'); // Okunmamış
await w.waitForTimeout(300);
await w.click('.tabs button:nth-child(2)');

await w.fill('.search input', 'ayşe'); await w.waitForTimeout(700);
ok(await w.locator('.msg').count() === 1, 'arama gönderene göre süzer');
await w.fill('.search input', ''); await w.waitForTimeout(500);

await w.click('.rail button:has-text("Ödemeler")');
await w.waitForSelector('.pay .group');
await w.waitForTimeout(1300);
ok(await w.locator('.group').count() === 7, 'altı grup + Yeni grup kartı');
ok(await w.locator('.months .bar').count() === 12, 'son 12 ay çubuğu');
const stats = await w.locator('.hero .stat b').allInnerTexts();
ok(stats[0].includes('59,99') && !stats[0].includes('51.999') && !stats[0].includes('99,00'), `Bu ay harcanan yalnız makbuz 59,99 (${stats[0]})`);
ok(stats[1].includes('59,99') && !stats[1].includes('842') && !stats[1].includes('3.250'), `Son 12 ay ödenecek faturaları saymaz (${stats[1]})`);
ok(stats[2].includes('2 fatura'), `Ödenecek 2 fatura (${stats[2]})`);
const label = await w.locator('.month-nav b').innerText();
await w.click('.month-nav button[aria-label="Önceki ay"]'); await w.waitForTimeout(500);
ok((await w.locator('.month-nav b').innerText()) !== label, 'önceki aya geçilir');
await w.click('.month-nav button[aria-label="Sonraki ay"]'); await w.waitForTimeout(500);
ok((await w.locator('.month-nav b').innerText()) === label, 'bu aya dönülür');
await w.screenshot({ path: path.join(out, '4-odemeler.png') });
await w.locator('.group', { hasText: 'Faturalar' }).click();
await w.waitForTimeout(500);
ok(await w.locator('.side .row').count() === 1, 'Faturalar grubu seçilince yalnız ödenecek elektrik faturası listelenir');
await w.locator('.side .row').click();
await w.waitForSelector('.mail .subject');
ok((await w.locator('.subject').innerText()).includes('Elektrik'), 'ödeme satırı iletiyi Posta’da açar');

// özel grup
await w.click('.rail button:has-text("Ödemeler")'); await w.waitForSelector('.pay .group');
await w.locator('.group', { hasText: 'Yeni grup' }).click();
await w.fill('#gn', 'Müzik'); await w.fill('#gk', 'spotify');
await w.locator('.dialog .btn.dark').click();
await w.waitForTimeout(900);
ok(await w.locator('.group', { hasText: 'Müzik' }).count() === 1, 'özel grup eklenir');
ok(await w.locator('.side .row').count() === 1, 'özel kural ödemeyi gruba alır');
await w.screenshot({ path: path.join(out, '5-ozel-grup.png') });
await w.locator('.side .btn', { hasText: 'Grubu sil' }).click(); await w.waitForTimeout(600);
ok(await w.locator('.group', { hasText: 'Müzik' }).count() === 0, 'özel grup silinir');

await w.click('.rail button:has-text("Bağlantı")');
await w.waitForSelector('.account');
ok((await w.locator('.account').innerText()).includes('test@example.com'), 'bağlantı ekranı hesabı gösterir');
await w.screenshot({ path: path.join(out, '6-bagli.png') });
await closeApp(app);

console.log(`\n${pass} geçti, ${fail} kaldı`);
process.exit(fail ? 1 : 0);
