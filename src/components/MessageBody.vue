<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { MsgFull } from '../../electron/core/types';

const props = defineProps<{ msg: MsgFull }>();
const remote = ref(false);
watch(() => props.msg.key, () => { remote.value = false; });

const hasRemote = computed(() => !!props.msg.html && /<img[^>]+src=["']?https?:|url\(\s*["']?https?:/i.test(props.msg.html));

// Konuşulan tek kapı: iframe kum havuzunda, betik yok; uzak görseller izin verilene dek kapalı (izleme pikselleri).
const doc = computed(() => {
  const img = remote.value ? 'https: data:' : 'data:';
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${img}; style-src 'unsafe-inline'; font-src data:">
<base target="_blank"><style>
body{margin:0;padding:18px;font:14px/1.55 -apple-system,system-ui,sans-serif;color:#2a1722;word-break:break-word}
img{max-width:100%;height:auto}a{color:#b8421f}table{max-width:100%}</style></head><body>${props.msg.html}</body></html>`;
});
</script>
<template>
  <div v-if="msg.html && hasRemote && !remote" class="notice">
    <span style="flex:1">Gizliliğin için uzak görseller engellendi.</span>
    <button class="btn light" style="height:28px" @click="remote = true">Görselleri yükle</button>
  </div>
  <div class="body">
    <iframe v-if="msg.html" sandbox="allow-popups allow-popups-to-escape-sandbox" :srcdoc="doc" title="İleti içeriği"></iframe>
    <pre v-else>{{ msg.text || '(içerik yok)' }}</pre>
  </div>
</template>
