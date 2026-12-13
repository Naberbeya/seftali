<script setup lang="ts">
import { ref } from 'vue';

const emit = defineEmits<{ close: []; save: [name: string, keywords: string[]] }>();
const name = ref('');
const words = ref('');
const err = ref('');

function save() {
  const kw = words.value.split(',').map((s) => s.trim()).filter(Boolean);
  if (!name.value.trim()) { err.value = 'Grup adı yaz.'; return; }
  if (!kw.length) { err.value = 'En az bir anahtar kelime yaz.'; return; }
  emit('save', name.value.trim(), kw);
}
</script>
<template>
  <div class="scrim" @click.self="emit('close')" @keydown.esc="emit('close')">
    <form class="dialog" @submit.prevent="save">
      <div><h2 style="font-size:22px">Yeni grup</h2>
        <div style="color:var(--ink-2);margin-top:4px">Gönderen adı, konu veya içerikte geçen kelimeler iletiyi bu gruba alır.</div></div>
      <div class="field"><label for="gn">Grup adı</label><div class="input"><input id="gn" v-model="name" placeholder="Örnek: Kira" autofocus></div></div>
      <div class="field"><label for="gk">Anahtar kelimeler</label><div class="input"><input id="gk" v-model="words" placeholder="Virgülle ayır: kira, aidat, site yönetimi"></div></div>
      <div v-if="err" class="err">{{ err }}</div>
      <div class="acts"><button type="button" class="btn light" @click="emit('close')">Vazgeç</button><button class="btn dark">Grubu ekle</button></div>
    </form>
  </div>
</template>
