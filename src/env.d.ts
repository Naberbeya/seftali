/// <reference types="vite/client" />
import type { SeftaliApi } from '../electron/preload';
declare global { interface Window { seftali: SeftaliApi } }
declare module '*.vue' { import type { DefineComponent } from 'vue'; const c: DefineComponent<{}, {}, any>; export default c; }
