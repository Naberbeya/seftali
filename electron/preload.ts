import { contextBridge, ipcRenderer } from 'electron';
import type { FolderInfo, ListQuery, MsgFull, MsgRow, PaymentsOverview, SyncState } from './core/types';

const call = <T>(ch: string, ...a: unknown[]) => ipcRenderer.invoke(ch, ...a) as Promise<T>;

const api = {
  account: () => call<{ email: string } | null>('account'),
  connect: (email: string, password: string) => call<{ ok: boolean; error?: string }>('connect', email, password),
  disconnect: () => call<void>('disconnect'),
  sync: (folder?: string) => call<void>('sync', folder),
  syncState: () => call<SyncState>('syncState'),
  folders: () => call<FolderInfo[]>('folders'),
  list: (q: ListQuery) => call<MsgRow[]>('list', q),
  get: (key: string) => call<MsgFull | null>('get', key),
  payments: () => call<PaymentsOverview>('payments'),
  saveRule: (name: string, keywords: string[]) => call<void>('saveRule', name, keywords),
  deleteRule: (name: string) => call<void>('deleteRule', name),
  setGroup: (key: string, group: string | null) => call<void>('setGroup', key, group),
  openAppPasswords: () => call<void>('openAppPasswords'),
  compose: (kind: 'new' | 'reply' | 'forward', key?: string) => call<void>('compose', kind, key),
  onSync: (fn: (s: SyncState) => void) => {
    const h = (_: unknown, s: SyncState) => fn(s);
    ipcRenderer.on('sync', h);
    return () => ipcRenderer.removeListener('sync', h);
  },
};

contextBridge.exposeInMainWorld('seftali', api);
export type SeftaliApi = typeof api;
