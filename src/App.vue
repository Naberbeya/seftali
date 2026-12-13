<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { FolderInfo, PaymentsOverview, SyncState } from '../electron/core/types';
import ConnectView from './components/ConnectView.vue';
import Logo from './components/Logo.vue';
import MailView from './components/MailView.vue';
import PaymentsView from './components/PaymentsView.vue';

type Screen = 'connect' | 'mail' | 'pay';
const screen = ref<Screen>('connect');
const account = ref<{ email: string } | null>(null);
const ready = ref(false);
const sync = ref<SyncState>({ state: 'idle', message: '', done: 0, total: 0, last: null });
const folders = ref<FolderInfo[]>([]);
const overview = ref<PaymentsOverview | null>(null);
const tick = ref(0);
const q = ref('');
const focusKey = ref<string | null>(null);
const group = ref<string | null>(null);
const now = ref(Date.now());
let off = () => {};
let clock = 0;

const btns = ref<Record<string, HTMLElement>>({});
const pillY = ref(0);
const setBtn = (k: string) => (el: any) => { if (el) btns.value[k] = el; };
const movePill = () => nextTick(() => { const el = btns.value[screen.value]; if (el) pillY.value = el.offsetTop - 12; });
watch(screen, movePill);

async function refresh() {
  [folders.value, overview.value] = await Promise.all([window.seftali.folders(), window.seftali.payments()]);
  tick.value++;
}

onMounted(async () => {
  account.value = await window.seftali.account();
  sync.value = await window.seftali.syncState();
  screen.value = account.value ? 'mail' : 'connect';
  if (account.value) await refresh();
  ready.value = true;
  movePill();
  let wasRunning = sync.value.state === 'running';
  off = window.seftali.onSync((s) => {
    sync.value = s;
    if (wasRunning && s.state !== 'running') void refresh();
    else if (s.state === 'running' && s.done && s.done % 20 === 0) void refresh();
    wasRunning = s.state === 'running';
  });
  clock = window.setInterval(() => { now.value = Date.now(); }, 30_000);
});
onBeforeUnmount(() => { off(); clearInterval(clock); });

async function connected() { account.value = await window.seftali.account(); screen.value = 'mail'; await refresh(); }
async function disconnected() { account.value = null; folders.value = []; overview.value = null; screen.value = 'connect'; await refresh(); }
function toPayments(g?: string | null) { group.value = g ?? null; screen.value = 'pay'; }
function openMsg(key: string) { focusKey.value = null; screen.value = 'mail'; nextTick(() => { focusKey.value = key; }); }
let qt = 0;
function onSearch(e: Event) { const v = (e.target as HTMLInputElement).value; clearTimeout(qt); qt = window.setTimeout(() => { q.value = v.trim(); if (v.trim() && account.value) screen.value = 'mail'; }, 250); }

const inboxUnread = computed(() => folders.value.find((f) => f.key === 'inbox')?.unread ?? 0);
const status = computed(() => {
  const s = sync.value;
  if (!account.value) return { cls: 'off', text: 'Gmail bağlı değil' };
  if (s.state === 'running') return { cls: 'run', text: s.total ? `Gmail okunuyor · ${s.done}/${s.total}` : 'Gmail kontrol ediliyor' };
  if (s.state === 'error') return { cls: 'bad', text: s.message };
  if (!s.last) return { cls: '', text: 'Gmail bağlı' };
  const m = Math.max(0, Math.round((now.value - s.last) / 60000));
  return { cls: '', text: `Gmail bağlı · son kontrol ${m < 1 ? 'az önce' : m < 60 ? `${m} dk önce` : `${Math.round(m / 60)} sa önce`}` };
});
</script>

<template>
  <div class="win">
    <div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>
    <header class="title">
      <div class="brand"><Logo />Şeftali</div>
      <div class="sync" :title="status.text"><span class="dot" :class="status.cls"></span><span style="overflow:hidden;text-overflow:ellipsis">{{ status.text }}</span></div>
      <label class="search"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" placeholder="Postada ara" aria-label="Postada ara" @input="onSearch"></label>
    </header>

    <div v-if="ready" class="app">
      <nav class="rail glass strong" aria-label="Ana gezinme">
        <span class="pill" :style="{ transform: `translateY(${pillY}px)` }"></span>
        <button :ref="setBtn('mail')" :class="{ on: screen === 'mail' }" :disabled="!account" @click="screen = 'mail'">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg>Posta
          <span v-if="inboxUnread" class="badge">{{ inboxUnread > 99 ? '99+' : inboxUnread }}</span></button>
        <button :ref="setBtn('pay')" :class="{ on: screen === 'pay' }" :disabled="!account" @click="toPayments(group)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M7 15h3"/></svg>Ödemeler</button>
        <div class="sp"></div>
        <button :ref="setBtn('connect')" :class="{ on: screen === 'connect' }" @click="screen = 'connect'">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/></svg>Bağlantı</button>
      </nav>

      <Transition name="scr">
        <ConnectView v-if="screen === 'connect'" :account="account" @connected="connected" @disconnected="disconnected" />
        <MailView v-else-if="screen === 'mail'" :folders="folders" :overview="overview" :tick="tick" :q="q" :focus-key="focusKey" :sync="sync" @changed="refresh" @payments="toPayments" />
        <PaymentsView v-else :overview="overview" :sync="sync" :selected="group" @select="group = $event" @open="openMsg" @changed="refresh" />
      </Transition>
    </div>
  </div>
</template>
