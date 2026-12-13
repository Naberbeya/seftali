# Şeftali

Gmail'i okuyan, ödemeleri gruplayan, yarı saydam cam arayüzlü macOS masaüstü posta istemcisi (Electron 45 + Vue 3).

- Çalıştır: `npm start`
- Derle/paketle: `npm run dist` → `release/mac-arm64/Seftali.app`; ad-hoc imza: `codesign --force --deep --sign - <app>`
- Test: `npm test` (ödeme motoru, 11) · `npm run e2e` (Electron, 25) · `node e2e/paket.mjs` (paket duman testi)
- Bağlantı: IMAP + Gmail uygulama parolası (macOS safeStorage). Salt okuma (EXAMINE); yazma işleri Gmail'in yazma penceresinde.
- Tasarım: `tasarim/index.html` (onaylı yapı: Bağlantı → Posta → Ödemeler)
