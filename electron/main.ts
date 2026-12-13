import { app, BrowserWindow, ipcMain, Menu, safeStorage, shell } from 'electron';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { Store } from './core/db';
import { friendlyError, syncAll, verify, type Account } from './core/sync';
import type { FolderKey, ListQuery, SyncState } from './core/types';

if (process.env.SEFTALI_USER_DATA) app.setPath('userData', process.env.SEFTALI_USER_DATA);

let win: BrowserWindow | null = null;
let store: Store;
let account: Account | null = null;
let timer: NodeJS.Timeout | null = null;
let state: SyncState = { state: 'idle', message: '', done: 0, total: 0, last: null };

const accFile = () => path.join(app.getPath('userData'), 'account.bin');

async function loadAccount(): Promise<Account | null> {
  try {
    if (!existsSync(accFile()) || !(await safeStorage.isAsyncEncryptionAvailable())) return null;
    return JSON.parse((await safeStorage.decryptStringAsync(readFileSync(accFile()))).result) as Account;
  } catch (e) { console.error('Hesap okunamadı:', e); return null; }
}

async function saveAccount(a: Account) {
  // Parola düz metin yazılmaz; şifreleme yoksa kaydedilmez.
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('macOS Anahtar Zinciri şifrelemesi kullanılamıyor.');
  writeFileSync(accFile(), await safeStorage.encryptStringAsync(JSON.stringify(a)), { mode: 0o600 });
}

function push(s: Partial<SyncState>) {
  state = { ...state, ...s };
  win?.webContents.send('sync', state);
}

let running: Promise<void> | null = null;
function runSync(extra?: FolderKey): Promise<void> {
  if (!account) return Promise.resolve();
  if (running) return running;
  push({ state: 'running', message: 'Gmail kontrol ediliyor', done: 0, total: 0 });
  running = syncAll(account, store, (done, total, message) => push({ done, total, message }), extra)
    .then(() => push({ state: 'idle', message: '', last: Date.now() }))
    .catch((e) => push({ state: 'error', message: friendlyError(e) }))
    .finally(() => { running = null; });
  return running;
}

function startTimer() {
  if (timer) clearInterval(timer);
  timer = setInterval(() => { void runSync(); }, 5 * 60 * 1000);
}

// Yalnız otomatik testler için: pencere ekranda hiç görünmez (SEFTALI_HIDDEN=1).
const HIDDEN = process.env.SEFTALI_HIDDEN === '1';

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 840, minWidth: 1040, minHeight: 640,
    title: 'Şeftali',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 16 },
    vibrancy: 'under-window',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: !HIDDEN },
  });
  win.loadFile(path.join(__dirname, '../dist/index.html'));
  if (!HIDDEN) win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https:')) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

const gmailCompose = (params: Record<string, string>) =>
  `https://mail.google.com/mail/?view=cm&fs=1&${new URLSearchParams(params).toString()}`;

function ipc() {
  ipcMain.handle('account', () => (account ? { email: account.email } : null));

  ipcMain.handle('connect', async (_e, email: string, password: string) => {
    email = String(email).trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: 'Geçerli bir Gmail adresi gir.' };
    if (String(password).replace(/\s/g, '').length < 8) return { ok: false, error: 'Uygulama parolasını gir.' };
    try {
      await verify({ email, password });
      if (account && account.email !== email) store.wipe();
      account = { email, password };
      store.setMeta('self', email); // kendi gönderdiğin iletiler ödeme sayılmaz
      await saveAccount(account);
      startTimer();
      void runSync();
      return { ok: true };
    } catch (e) { return { ok: false, error: friendlyError(e) }; }
  });

  ipcMain.handle('disconnect', () => {
    if (timer) clearInterval(timer);
    account = null;
    rmSync(accFile(), { force: true });
    store.wipe();
    push({ state: 'idle', message: '', last: null });
  });

  ipcMain.handle('sync', (_e, folder?: FolderKey) => runSync(folder));
  ipcMain.handle('syncState', () => state);
  ipcMain.handle('folders', () => store.folderCounts());
  ipcMain.handle('list', (_e, q: ListQuery) => store.list(q));
  ipcMain.handle('get', (_e, key: string) => { const m = store.get(key); if (m) store.markSeen(key); return m; });
  ipcMain.handle('payments', () => store.payments());

  ipcMain.handle('saveRule', (_e, name: string, keywords: string[]) => {
    name = String(name).trim().slice(0, 40);
    const kw = (keywords ?? []).map((k) => String(k).trim()).filter(Boolean).slice(0, 30);
    if (!name || !kw.length) throw new Error('Grup adı ve en az bir anahtar kelime gerekli.');
    store.saveRule(name, kw);
    store.reclassify();
  });
  ipcMain.handle('deleteRule', (_e, name: string) => { store.deleteRule(String(name)); store.reclassify(); });
  ipcMain.handle('setGroup', (_e, key: string, group: string | null) => store.setManualGroup(String(key), group));

  ipcMain.handle('openAppPasswords', () => shell.openExternal('https://myaccount.google.com/apppasswords'));

  // Uygulama yalnızca okur; yazma işleri Gmail'in kendi yazma penceresinde yapılır.
  ipcMain.handle('compose', (_e, kind: 'new' | 'reply' | 'forward', key?: string) => {
    if (kind === 'new' || !key) return shell.openExternal(gmailCompose({}));
    const m = store.get(key);
    if (!m) return;
    if (kind === 'reply') return shell.openExternal(gmailCompose({ to: m.fromAddr, su: `Re: ${m.subject.replace(/^re:\s*/i, '')}` }));
    return shell.openExternal(gmailCompose({ su: `Fwd: ${m.subject.replace(/^fwd?:\s*/i, '')}`, body: `\n\n---------- İletilen ileti ----------\nKimden: ${m.fromName} <${m.fromAddr}>\nKonu: ${m.subject}\n\n${m.text.slice(0, 4000)}` }));
  });
}

app.setName('Şeftali');
app.whenReady().then(async () => {
  // (dock gizleme ardışık test açılışlarını kilitliyordu; pencere zaten gösterilmiyor)
  const dir = app.getPath('userData');
  mkdirSync(dir, { recursive: true });
  store = new Store(path.join(dir, 'seftali.db'));
  account = await loadAccount();
  if (account && store.getMeta('self') !== account.email) { store.setMeta('self', account.email); store.setMeta('engine', ''); }
  store.ensureEngine(); // motor güncellendiyse eski (hatalı) ödeme sonuçlarını yeniden hesapla
  const last = store.getMeta('lastSync');
  state.last = last ? Number(last) : null;
  ipc();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu', label: 'Şeftali' },
    { label: 'Düzen', submenu: [{ role: 'undo', label: 'Geri Al' }, { role: 'redo', label: 'Yinele' }, { type: 'separator' }, { role: 'cut', label: 'Kes' }, { role: 'copy', label: 'Kopyala' }, { role: 'paste', label: 'Yapıştır' }, { role: 'selectAll', label: 'Tümünü Seç' }] },
    { role: 'windowMenu', label: 'Pencere' },
  ]));
  createWindow();
  if (account) { startTimer(); void runSync(); }
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => app.quit());
