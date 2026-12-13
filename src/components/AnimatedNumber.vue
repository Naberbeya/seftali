<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { money } from '../format';

const props = defineProps<{ value: number; currency: string | null }>();
const shown = ref(0);
let raf = 0;

function run(to: number) {
  cancelAnimationFrame(raf);
  const from = shown.value, t0 = performance.now(), dur = 800;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { shown.value = to; return; }
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / dur);
    shown.value = from + (to - from) * (1 - Math.pow(1 - k, 3));
    if (k < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}
watch(() => props.value, run, { immediate: true });
onBeforeUnmount(() => cancelAnimationFrame(raf));
</script>
<template><span>{{ money(shown, currency) }}</span></template>
