<script setup lang="ts">
import { computed } from 'vue';
import AnimatedNumber from './AnimatedNumber.vue';

const props = defineProps<{ totals: Record<string, number>; empty?: string }>();
const entries = computed(() => Object.entries(props.totals).filter(([, v]) => v > 0));
</script>
<template>
  <span v-if="!entries.length" class="none">{{ empty ?? '₺ —' }}</span>
  <template v-else>
    <template v-for="([cur, v], i) in entries" :key="cur"><template v-if="i"> + </template><AnimatedNumber :value="v" :currency="cur" /></template>
  </template>
</template>
