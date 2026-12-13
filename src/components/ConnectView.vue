<script setup lang="ts">
import { ref } from 'vue';
import Logo from './Logo.vue';

defineProps<{ account: { email: string } | null }>();
const emit = defineEmits<{ connected: []; disconnected: [] }>();
const email = ref('');
const pass = ref('');
const busy = ref(false);
const error = ref('');
const shake = ref(false);
const done = ref(false);

async function connect() {
  error.value = '';
  busy.value = true;
  const r = await window.seftali.connect(email.value, pass.value);
  busy.value = false;
  if (!r.ok) {
    error.value = r.error ?? 'Bağlanılamadı.';
    shake.value = false; requestAnimationFrame(() => { shake.value = true; });
    return;
  }
  pass.value = '';
  done.value = true;
  setTimeout(() => emit('connected'), 900);
}
const openPw = () => window.seftali.openAppPasswords();
async function disconnect() { await window.seftali.disconnect(); emit('disconnected'); }
</script>
<template>
  <div class="screen center">
    <div class="connect glass strong" :class="{ shake }">
      <div class="steps"><i class="on"></i><i :class="{ on: account || done || busy }"></i><i :class="{ on: account || done }"></i></div>

      <template v-if="account && !done">
        <div><h2 style="font-size:26px">Gmail bağlı</h2><div style="color:var(--ink-2);margin-top:6px">Şeftali yalnızca iletileri okur. Gönderme ve silme yapmaz.</div></div>
        <div class="account"><Logo :size="30" /><div style="flex:1"><b>{{ account.email }}</b><div style="font-size:12px;color:var(--ink-3)">Parola Anahtar Zinciri ile şifreli saklanıyor</div></div></div>
        <button class="btn light cta" @click="disconnect">Bağlantıyı kes ve yerel iletileri sil</button>
      </template>

      <template v-else-if="done">
        <div style="display:grid;place-items:center;gap:12px;padding:30px 0">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#14907f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" opacity=".35"/><path class="ok-check" d="m7.5 12.5 3 3 6-7"/></svg>
          <h2 style="font-size:22px">Bağlandı, iletiler okunuyor</h2>
        </div>
      </template>

      <template v-else>
        <div><h2 style="font-size:26px">Gmail'i bağla</h2><div style="color:var(--ink-2);margin-top:6px">Şeftali yalnızca iletileri okur. Gönderme ve silme yapmaz.</div></div>
        <div class="hint"><b>1.</b> Google hesabında 2 adımlı doğrulamayı aç. <b>2.</b> Uygulama parolası oluştur. <b>3.</b> 16 haneli kodu aşağıya yapıştır.
          <div style="margin-top:8px"><button type="button" class="btn light" @click="openPw">Uygulama parolası sayfasını aç</button></div></div>
        <form novalidate style="display:flex;flex-direction:column;gap:16px" @submit.prevent="connect">
          <div class="field"><label for="em">Gmail adresi</label><div class="input"><input id="em" v-model="email" type="email" placeholder="ornek@gmail.com" autocomplete="username"></div></div>
          <div class="field"><label for="pw">Uygulama parolası</label><div class="input"><input id="pw" v-model="pass" type="password" placeholder="xxxx xxxx xxxx xxxx" autocomplete="current-password"></div></div>
          <div v-if="error" class="err" role="alert">{{ error }}</div>
          <button class="btn dark cta" :disabled="busy">
            <svg v-if="busy" class="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M21 12a9 9 0 1 1-6.2-8.55"/></svg>
            {{ busy ? 'Gmail doğrulanıyor' : 'Bağlan ve taramayı başlat' }}</button>
        </form>
        <div style="font-size:12px;color:var(--ink-3);text-align:center">Parola macOS Anahtar Zinciri ile şifreli saklanır, dışarı gönderilmez.</div>
      </template>
    </div>
  </div>
</template>
