<script setup lang="ts">
const api = window.seftali;
import { computed, ref, watch } from 'vue';
import type { FolderInfo, FolderKey, MsgFull, MsgRow, PaymentsOverview, SyncState } from '../../electron/core/types';
import { avatarHue, groupColor, initials, longDate, money, shortDate, STATUS_CLASS, STATUS_LABEL } from '../format';
import MessageBody from './MessageBody.vue';

const props = defineProps<{ folders: FolderInfo[]; overview: PaymentsOverview | null; tick: number; q: string; focusKey: string | null; sync: SyncState }>();
const emit = defineEmits<{ changed: []; payments: [group?: string] }>();

const folder = ref<FolderKey>('inbox');
const tab = ref<'all' | 'unread' | 'pay'>('all');
const list = ref<MsgRow[]>([]);
const loaded = ref(false);
const selKey = ref<string | null>(null);
const msg = ref<MsgFull | null>(null);
const menu = ref(false);
const asked = new Set<FolderKey>(['inbox']);
const tabIndex = computed(() => ['all', 'unread', 'pay'].indexOf(tab.value));
const hue = (s: string) => `hsl(${avatarHue(s)} 62% 58%)`;

async function load() {
  list.value = await api.list({ folder: folder.value, unreadOnly: tab.value === 'unread', paymentsOnly: tab.value === 'pay', q: props.q || undefined });
  loaded.value = true;
  if (!list.value.length && !asked.has(folder.value) && !props.q) { asked.add(folder.value); void api.sync(folder.value); }
}
async function open(key: string) {
  selKey.value = key; menu.value = false;
  msg.value = await api.get(key);
  emit('changed');
  const r = list.value.find((m) => m.key === key);
  if (r) r.unread = false;
}
function pick(f: FolderKey) { folder.value = f; selKey.value = null; msg.value = null; }

watch([folder, tab, () => props.q, () => props.tick], load, { immediate: true });
watch(() => props.focusKey, (k) => { if (k) { const f = k.split('|')[0] as FolderKey; if (f !== 'all') folder.value = f; void open(k); } }, { immediate: true });

async function setGroup(g: string | null) { if (!msg.value) return; await api.setGroup(msg.value.key, g); menu.value = false; await open(msg.value.key); await load(); emit('changed'); }

const syncing = computed(() => props.sync.state === 'running');
const empty = computed(() => loaded.value && !list.value.length);
const folderLabel = computed(() => props.folders.find((f) => f.key === folder.value)?.label ?? '');
</script>

<template>
  <div class="screen mail">
    <aside class="col glass">
      <button class="compose" @click="api.compose('new')">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M5 12h14"/></svg>Yeni ileti</button>
      <div class="scroll">
        <h3>Klasörler</h3>
        <button v-for="f in folders" :key="f.key" class="folder" :class="{ on: folder === f.key }" @click="pick(f.key)">
          {{ f.label }}<span class="n" :class="{ u: f.unread > 0 && f.key === 'inbox' }">{{ f.key === 'inbox' && f.unread ? f.unread : f.total || '' }}</span></button>
        <h3 style="margin-top:14px">Ödeme grupları</h3>
        <button v-for="g in overview?.groups ?? []" :key="g.name" class="folder" @click="emit('payments', g.name)">
          <span class="tag" :style="{ background: groupColor(g.name) }"></span>{{ g.name }}<span class="n">{{ g.count || '' }}</span></button>
      </div>
    </aside>

    <div class="col glass">
      <div class="tabs" role="tablist">
        <span class="thumb" :style="{ transform: `translateX(${tabIndex * 100}%)` }"></span>
        <button :class="{ on: tab === 'all' }" @click="tab = 'all'">Tümü</button>
        <button :class="{ on: tab === 'unread' }" @click="tab = 'unread'">Okunmamış</button>
        <button :class="{ on: tab === 'pay' }" @click="tab = 'pay'">Ödemeler</button>
      </div>
      <div class="scroll">
        <TransitionGroup name="list" tag="div">
          <button v-for="(m, i) in list" :key="m.key" class="msg" :class="{ on: selKey === m.key, unread: m.unread }" :style="{ '--i': Math.min(i, 14) }" @click="open(m.key)">
            <div class="av" :style="{ background: hue(m.fromAddr || m.fromName) }">{{ initials(m.fromName || m.fromAddr) }}</div>
            <div style="min-width:0"><div class="who">{{ m.fromName || m.fromAddr }}</div><div class="sub">{{ m.subject }}</div><div class="snip">{{ m.snippet }}</div></div>
            <div class="meta"><span>{{ shortDate(m.date) }}</span><span v-if="m.group" class="chip" :class="STATUS_CLASS[m.status ?? 'paid']">{{ m.group }}</span></div>
          </button>
        </TransitionGroup>
        <div v-if="empty && syncing" class="empty"><svg class="art spin" viewBox="0 0 24 24" fill="none" stroke="#f2613f" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.2-8.55"/></svg><b>Gmail okunuyor</b>İletiler geldikçe burada listelenir.</div>
        <div v-else-if="empty" class="empty"><svg class="art" viewBox="0 0 24 24" fill="none" stroke="#7d5f6c" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg>
          <b>{{ tab === 'unread' ? 'Okunmamış ileti yok' : tab === 'pay' ? 'Ödeme iletisi yok' : q ? 'Sonuç bulunamadı' : `${folderLabel} boş` }}</b>{{ q ? 'Başka bir kelimeyle ara.' : '' }}</div>
      </div>
    </div>

    <article class="col glass strong read">
      <Transition name="none" mode="out-in">
        <div v-if="msg" :key="msg.key" class="read-in">
          <div class="bar">
            <button class="btn dark" @click="api.compose('reply', msg.key)">Yanıtla</button>
            <button class="btn light" @click="api.compose('forward', msg.key)">İlet</button>
            <div style="margin-left:auto;position:relative">
              <button class="btn light" @click="menu = !menu">{{ msg.group ? 'Grubu değiştir' : 'Ödemeye ekle' }}</button>
              <div v-if="menu" class="dialog" style="position:absolute;right:0;top:40px;width:230px;padding:8px;gap:2px;z-index:10;border-radius:16px">
                <button v-for="g in overview?.groups ?? []" :key="g.name" class="folder" @click="setGroup(g.name)"><span class="tag" :style="{ background: groupColor(g.name) }"></span>{{ g.name }}</button>
                <button v-if="msg.group" class="folder" style="color:#a3202a" @click="setGroup(null)">Elle atamayı kaldır</button>
              </div>
            </div>
          </div>
          <div class="subject">{{ msg.subject }}</div>
          <div class="from"><div class="av" :style="{ background: hue(msg.fromAddr || msg.fromName) }">{{ initials(msg.fromName || msg.fromAddr) }}</div>
            <div style="flex:1;min-width:0"><b>{{ msg.fromName }}</b><small>{{ msg.fromAddr }} · {{ longDate(msg.date) }}</small></div></div>
          <MessageBody :msg="msg" />
          <div v-if="msg.group" class="pay-card">
            <div class="ico" :style="{ background: groupColor(msg.group) }"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/></svg></div>
            <div><b>{{ msg.group }} · {{ STATUS_LABEL[msg.status ?? 'paid'] }}</b>
              <div style="color:var(--ink-2);font-size:12.5px">{{ msg.amount ? money(msg.amount, msg.currency) : 'Tutar okunamadı' }}{{ msg.dueDate ? ` · son ödeme ${msg.dueDate.split('-').reverse().join('.')}` : '' }}</div></div>
            <button class="btn dark" @click="emit('payments', msg.group)">Ödemelerde aç</button>
          </div>
        </div>
        <div v-else class="empty" key="none"><svg class="art" viewBox="0 0 24 24" fill="none" stroke="#7d5f6c" stroke-width="1.6"><path d="M4 5h16v11H8l-4 4z"/></svg><b>İleti seç</b>Okumak için listeden bir ileti seç.</div>
      </Transition>
    </article>
  </div>
</template>
<style>.none-enter-active{animation:slide .45s var(--spring) both}.none-leave-active{display:none}</style>
