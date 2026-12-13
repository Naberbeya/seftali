<script setup lang="ts">
const api = window.seftali;
import { computed, ref, watch } from 'vue';
import type { PaymentItem, PaymentsOverview, SyncState } from '../../electron/core/types';
import { groupColor, money, monthLabel, monthOf, STATUS_CLASS, STATUS_LABEL } from '../format';
import MoneyText from './MoneyText.vue';
import RuleDialog from './RuleDialog.vue';

const props = defineProps<{ overview: PaymentsOverview | null; sync: SyncState; selected: string | null }>();
const emit = defineEmits<{ select: [group: string | null]; open: [key: string]; changed: [] }>();
const dialog = ref(false);

const GROUP_ICON: Record<string, string> = {
  Faturalar: 'M7 3h10v18l-3-2-2 2-2-2-3 2zM10 8h4M10 12h4',
  Abonelikler: 'M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5',
  Oyun: 'M6 9h12a4 4 0 0 1 0 8c-1.5 0-2.5-1-3-2H9c-.5 1-1.5 2-3 2a4 4 0 0 1 0-8zM8 11v3M6.5 12.5h3M15.5 12h.01M17.5 14h.01',
  Banka: 'M3 10 12 4l9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18',
  Alışveriş: 'M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0',
  'Sigorta ve Vergi': 'M12 3 3 8v5c0 5 4 8 9 9 5-1 9-4 9-9V8z',
};
const icon = (n: string) => GROUP_ICON[n] ?? 'M4 7h16M4 12h16M4 17h10';

// Ay seçimi: varsayılan bu ay (listenin son ayı).
const months = computed(() => props.overview?.months ?? []);
const mi = ref(-1);
watch(months, (m) => { if (mi.value < 0 || mi.value >= m.length) mi.value = m.length - 1; }, { immediate: true });
const month = computed(() => months.value[mi.value] ?? null);

const items = computed(() => props.overview?.items ?? []);
const paidInMonth = computed(() => items.value.filter((i) => i.status === 'paid' && month.value && monthOf(i.date) === month.value.month));
const shown = computed(() => paidInMonth.value.filter((i) => !props.selected || i.group === props.selected));
const dueItems = computed(() => items.value.filter((i) => i.status !== 'paid' && (!props.selected || i.group === props.selected)));

const sum = (list: PaymentItem[]) => {
  const t: Record<string, number> = {};
  for (const i of list) if (i.amount && i.currency) t[i.currency] = Math.round(((t[i.currency] ?? 0) + i.amount) * 100) / 100;
  return t;
};
const yearTotals = computed(() => {
  const t: Record<string, number> = {};
  for (const m of months.value) for (const [c, v] of Object.entries(m.totals)) t[c] = Math.round(((t[c] ?? 0) + v) * 100) / 100;
  return t;
});
const groupCards = computed(() => (props.overview?.groups ?? []).map((g) => {
  const mine = paidInMonth.value.filter((i) => i.group === g.name);
  return { ...g, monthCount: mine.length, monthTotals: sum(mine) };
}));

// Aylık çubuklar: yükseklik TL toplamına göre; döviz ayrıca ipucunda.
const maxTry = computed(() => Math.max(1, ...months.value.map((m) => m.totals.TRY ?? 0)));
const barTitle = (m: { month: string; totals: Record<string, number>; count: number }) =>
  `${monthLabel(m.month)}: ${Object.entries(m.totals).map(([c, v]) => money(v, c)).join(' + ') || 'ödeme yok'} · ${m.count} işlem`;

const current = computed(() => props.overview?.groups.find((g) => g.name === props.selected) ?? null);
const running = computed(() => props.sync.state === 'running');
const dayOf = (ms: number) => new Date(ms).getDate();
const monShort = (ms: number) => new Date(ms).toLocaleDateString('tr-TR', { month: 'short' }).toLocaleUpperCase('tr');

async function saveRule(name: string, kw: string[]) { await api.saveRule(name, kw); dialog.value = false; emit('changed'); emit('select', name); }
async function delRule() { if (!current.value) return; await api.deleteRule(current.value.name); emit('select', null); emit('changed'); }
</script>

<template>
  <div class="screen pay">
    <div class="hero glass strong">
      <div><h2>Ödemeler</h2><div style="color:var(--ink-2);margin-top:4px">Yalnız tamamlanmış ödemeler sayılır</div></div>
      <div class="month-nav">
        <button class="btn light" aria-label="Önceki ay" :disabled="mi <= 0" @click="mi--">‹</button>
        <b>{{ month ? monthLabel(month.month) : '—' }}</b>
        <button class="btn light" aria-label="Sonraki ay" :disabled="mi >= months.length - 1" @click="mi++">›</button>
      </div>
      <div class="stat"><small>Bu ay harcanan</small><b><MoneyText :totals="month?.totals ?? {}" /></b></div>
      <div class="stat"><small>Son 12 ay</small><b><MoneyText :totals="yearTotals" /></b></div>
      <div class="stat"><small>Ödenecek fatura</small><b :style="{ color: overview?.dueCount ? 'var(--coral)' : 'var(--ink-3)' }">{{ overview?.dueCount ? `${overview.dueCount} fatura` : '—' }}</b></div>
      <button class="btn dark" style="margin-left:auto" :disabled="running" @click="api.sync()">
        <svg :class="{ spin: running }" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5"/></svg>{{ running ? 'Taranıyor' : 'Şimdi tara' }}</button>
    </div>

    <div class="groups glass">
      <div class="months">
        <button v-for="(m, i) in months" :key="m.month" class="bar" :class="{ on: i === mi }" :title="barTitle(m)" @click="mi = i">
          <span class="fill" :style="{ height: `${Math.max(m.count ? 6 : 2, ((m.totals.TRY ?? 0) / maxTry) * 100)}%` }"></span>
          <small>{{ monthLabel(m.month, true) }}</small>
        </button>
      </div>
      <button v-for="(g, i) in groupCards" :key="g.name" class="group" :class="{ on: selected === g.name }" :style="{ '--i': i }" @click="emit('select', selected === g.name ? null : g.name)">
        <div class="top"><span class="ico" :style="{ background: groupColor(g.name) }"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path :d="icon(g.name)"/></svg></span>{{ g.name }}<span class="cnt">{{ g.monthCount ? `${g.monthCount} işlem` : '' }}</span></div>
        <span class="chip n" style="max-width:100%;overflow:hidden;text-overflow:ellipsis">{{ g.keywords.slice(0, 4).join(' · ') }}</span>
        <div class="amt" :class="{ none: !Object.keys(g.monthTotals).length }"><MoneyText :totals="g.monthTotals" /></div>
      </button>
      <button class="group" style="border-style:dashed" :style="{ '--i': groupCards.length }" @click="dialog = true">
        <div class="top"><span class="ico" style="background:rgba(91,63,76,.55);font-size:22px;font-weight:400">+</span>Yeni grup</div>
        <span style="color:var(--ink-2);font-size:12.5px">Gönderen veya konudaki kelimeyle kural ekle</span>
      </button>
    </div>

    <aside class="side glass strong">
      <div class="head"><h3 style="font-size:15px;margin:2px 2px 6px">{{ selected ?? 'Tüm ödemeler' }} · {{ month ? monthLabel(month.month) : '' }}</h3>
        <button v-if="current?.custom" class="btn light" style="height:28px;color:#a3202a" @click="delRule">Grubu sil</button>
        <button v-else-if="selected" class="btn light" style="height:28px" @click="emit('select', null)">Tümü</button></div>
      <div class="scroll">
        <template v-if="dueItems.length">
          <div class="sect">Ödenecek (harcamaya katılmaz)</div>
          <button v-for="it in dueItems" :key="it.key" class="row due" style="margin-bottom:6px" @click="emit('open', it.key)">
            <div class="date">{{ it.dueDate ? it.dueDate.slice(5, 7) + '/' + it.dueDate.slice(2, 4) : 'SON' }}<b>{{ it.dueDate ? Number(it.dueDate.slice(8)) : '?' }}</b></div>
            <div style="min-width:0"><div class="t1">{{ it.fromName || it.fromAddr }}</div><div class="t2">{{ it.group }}{{ it.amount ? ' · ' + money(it.amount, it.currency) : '' }}</div></div>
            <span class="chip" :class="STATUS_CLASS[it.status]">{{ STATUS_LABEL[it.status] }}</span>
          </button>
          <div class="sect">Ödenenler</div>
        </template>
        <TransitionGroup name="list" tag="div">
          <button v-for="(it, i) in shown" :key="it.key" class="row" :style="{ '--i': Math.min(i, 12), marginBottom: '6px' }" @click="emit('open', it.key)">
            <div class="date">{{ monShort(it.date) }}<b>{{ dayOf(it.date) }}</b></div>
            <div style="min-width:0"><div class="t1">{{ it.fromName || it.fromAddr }}</div><div class="t2">{{ it.group }}{{ it.amount ? ' · ' + money(it.amount, it.currency) : ' · tutar okunamadı' }}</div></div>
            <span class="chip" :class="STATUS_CLASS[it.status]">{{ STATUS_LABEL[it.status] }}</span>
          </button>
        </TransitionGroup>
        <div v-if="!shown.length" class="empty" style="margin-top:60px">
          <svg class="art" viewBox="0 0 24 24" fill="none" stroke="#7d5f6c" stroke-width="1.6"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M7 15h3"/></svg>
          <b>{{ running ? 'Tarama sürüyor' : 'Bu ay ödeme yok' }}</b>{{ running ? 'Bulunan ödemeler burada belirir.' : 'Makbuz, dekont veya sipariş onayı gelen ödemeler sayılır. Bir iletiyi elle gruba ekleyebilirsin.' }}</div>
      </div>
    </aside>
    <RuleDialog v-if="dialog" @close="dialog = false" @save="saveRule" />
  </div>
</template>
