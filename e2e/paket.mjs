// Paketlenmiş Seftali.app duman testi: uygulamayı doğrudan başlatır, CDP ile bağlanır.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path';
const dir = mkdtempSync(path.join(tmpdir(), 'seftali-pkg-'));
const bin = path.join(process.env.HOME, 'Desktop/Uygulamalar/Seftali.app/Contents/MacOS/Seftali');
const child = spawn(bin, ['--remote-debugging-port=9333'], { env: { ...process.env, SEFTALI_USER_DATA: dir }, stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { try { browser = await chromium.connectOverCDP('http://127.0.0.1:9333'); } catch { await new Promise((r) => setTimeout(r, 500)); } }
if (!browser) { child.kill(); console.log('✗ uygulama başlamadı'); process.exit(1); }
const w = browser.contexts()[0].pages()[0];
await w.waitForSelector('.connect');
const r = [
  ['pencere başlığı Şeftali', (await w.title()) === 'Şeftali'],
  ['preload API açık', await w.evaluate(() => typeof window.seftali?.connect === 'function')],
  ['bağlantı ekranı açıldı', await w.locator('h2', { hasText: "Gmail'i bağla" }).count() === 1],
  ['Node erişimi kapalı', await w.evaluate(() => typeof require === 'undefined' && typeof process === 'undefined')],
];
await w.screenshot({ path: path.join(path.resolve(import.meta.dirname), 'out/7-paket.png') });
r.forEach(([n, c]) => console.log(`${c ? '✓' : '✗'} ${n}`));
await browser.close().catch(() => {}); child.kill();
process.exit(r.every(([, c]) => c) ? 0 : 1);
