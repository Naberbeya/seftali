<script setup lang="ts">
defineProps<{ size?: number }>();
</script>
<template>
  <svg :width="size ?? 22" :height="size ?? 22" viewBox="0 0 24 24" class="peach" aria-hidden="true">
    <defs><linearGradient id="pg" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#ffc08f"/><stop offset="1" stop-color="#f2613f"/></linearGradient></defs>
    <path d="M12 6c-5.2-1.2-9 2.2-9 7 0 4.2 3.4 7.5 9 7.5s9-3.3 9-7.5c0-4.8-3.8-8.2-9-7z" fill="url(#pg)"/>
    <path d="M12 6c.3-2 1.6-3.3 3.6-3.8-.2 2-1.5 3.4-3.6 3.8z" fill="#14907f"/>
  </svg>
</template>
