import { describe, expect, it } from 'vitest';
import { cancelledRefs, classify, finalize, parseNumber, pickAmount, pickDueDate, pickTotal, senderBase, type Candidate } from './payments';

const mail = (o: Partial<Parameters<typeof classify>[0]>) => ({ fromName: '', fromAddr: '', subject: '', text: '', date: 0, ...o });
const today = new Date('2026-10-28T12:00:00');
const opts = { today, self: 'ben@gmail.com' };

describe('parseNumber', () => {
  it('Türkçe ve İngilizce biçimleri çevirir', () => {
    expect(parseNumber('1.234,56')).toBe(1234.56);
    expect(parseNumber('1,234.56')).toBe(1234.56);
    expect(parseNumber('349,90')).toBe(349.9);
    expect(parseNumber('12.50')).toBe(12.5);
    expect(parseNumber('1.250')).toBe(1250);
    expect(parseNumber('1.489.00')).toBe(1489);
    expect(parseNumber('500.0000')).toBe(500);
    expect(parseNumber('0.00')).toBe(0);
    expect(parseNumber('abc')).toBeNull();
  });
});

describe('pickAmount', () => {
  it('toplam anahtar kelimesine yakın tutarı seçer', () => {
    expect(pickAmount('Ürün: 100,00 TL\nKargo 20,00 TL\nToplam tutar: 1.249,90 TL')).toEqual({ amount: 1249.9, currency: 'TRY' });
  });
  it('ara toplam ve KDV yerine genel toplamı seçer (Steam)', () => {
    const t = 'Ara topl. (KDV\'siz): $4.82 USD\n%20 KDV: $0.97 USD\nToplam: $5.79 USD\nBu işlem için toplamınız:\n$5.79';
    expect(pickAmount(t)).toEqual({ amount: 5.79, currency: 'USD' });
  });
  it('anahtar yoksa ilk tutar (PayTR dekontu), sonraki "bakiye" tutarına aldanmaz', () => {
    const t = 'sitesinden yapmış olduğunuz 517,50 TL (Tek Çekim) ödeme işleminiz tamamlandı. Sipariş İçeriği: Bakiye Yükleme 500,00 ₺';
    expect(pickAmount(t)).toEqual({ amount: 517.5, currency: 'TRY' });
  });
  it('tutar yoksa null', () => { expect(pickAmount('merhaba')).toBeNull(); });
});

describe('pickTotal', () => {
  it('tek iletideki iki siparişin toplamını alır (Amazon)', () => {
    const t = 'Sipariş Numarası 405-0756343-7825167\nÜrün A 843 00 ₺\nToplam\n843.00₺\nSipariş Numarası 405-4387481-0549102\nÜrün B\nToplam\n1.489.00₺';
    expect(pickTotal(t)).toEqual({ amount: 2332, currency: 'TRY' });
  });
});

describe('pickDueDate', () => {
  it('sayısal, Türkçe ve İngilizce tarihleri okur', () => {
    expect(pickDueDate('Son ödeme tarihi: 05.11.2026')).toBe('2026-11-05');
    expect(pickDueDate('Son ödeme tarihi 15 Kasım 2026')).toBe('2026-11-15');
    expect(pickDueDate('vade: 3/12/2026')).toBe('2026-12-03');
    expect(pickDueDate('- Due on: October 10, 2026')).toBe('2026-10-10');
  });
  it('anahtar yoksa null', () => { expect(pickDueDate('Tarih 05.11.2026')).toBeNull(); });
});

describe('classify: tamamlanmış ödemeler', () => {
  it('Google Play abonelik makbuzu → ödendi, Abonelikler', () => {
    const r = classify(mail({ fromName: 'Google Play', fromAddr: 'googleplay-noreply@google.com', subject: '26 Kas 2026 Tarihli Google Play Siparişi Makbuzunuz',
      text: 'Teşekkür ederiz. aboneliğiniz yenilendi. Sipariş numarası: GPA.3320-6433-7817-15919..1 Claude Pro ₺999,99/ay Otomatik yenilenen abonelik Toplam: ₺999,99/ay (₺166,66 tutarında KDV dahil) Ödeme şekli: Visa' }), opts);
    expect(r).toMatchObject({ group: 'Abonelikler', amount: 999.99, currency: 'TRY', status: 'paid', strength: 'payment' });
  });
  it('PayTR dekontu → ödendi', () => {
    const r = classify(mail({ fromName: 'PayTR', fromAddr: 'bilgi@paytr.com', subject: 'Ödeme dekontunuz (P177349154361463305919517413591)', text: 'kabasakalonline.com sitesinden yapmış olduğunuz 207,00 TL (Tek Çekim) ödeme işleminiz tamamlandı.' }), opts);
    expect(r).toMatchObject({ amount: 207, status: 'paid', group: 'Oyun' });
  });
  it('Steam cüzdanına kartla yükleme → ödendi', () => {
    const r = classify(mail({ fromAddr: 'noreply@steampowered.com', subject: 'Steam cüzdanınıza başarıyla bakiye eklediniz', text: 'Steam cüzdanınıza $15.70 eklendi. Toplam: $15.70 Ödeme yöntemi: Visa' }), opts);
    expect(r).toMatchObject({ amount: 15.7, currency: 'USD', status: 'paid' });
  });
});

describe('classify: ödeme SAYILMAYANLAR', () => {
  const none = (o: Partial<Parameters<typeof classify>[0]>) => expect(classify(mail(o), opts)).toBeNull();
  it('reklam (ürün fiyatı geçse bile)', () => {
    none({ fromName: 'Samsung', fromAddr: 'samsungelectronics@tr.email.samsung.com', subject: 'Yeni Galaxy S26 Ultra - Ön sipariş verin', text: 'Şimdi 51.999 TL' });
    none({ fromAddr: 'duyuru@e.mukellef.co', subject: 'Yeni İşinizi Kurarken %20 İndirim Bizden!', text: 'Paket 9.998 TL' });
    none({ fromAddr: 'no-reply@docker.com', subject: 'I’ve been seeing whales in my sleep', text: 'Save $250 today' });
  });
  it('reddedilen, askıya alınan, iptal edilen, deneme', () => {
    none({ fromAddr: 'googleplay-noreply@google.com', subject: 'Claude by Anthropic aboneliği için yapılan ödeme reddedildi', text: '₺999,99/ay' });
    none({ fromAddr: 'googleplay-noreply@google.com', subject: 'Ödeme sorunu nedeniyle YouTube aboneliği askıya alındı', text: '₺59,99' });
    none({ fromAddr: 'googleplay-noreply@google.com', subject: 'YouTube Music denemeniz 28 Ara 2025 tarihinde sona eriyor', text: '₺59,99/ay' });
    none({ fromAddr: 'destek@kabasakalonline.com', subject: 'Ödeme Başarısız — 500,00 TRY', text: '500.0000 TRY tutarındaki ödemeniz tamamlanamadı.' });
  });
  it('ileri tarihli ilk ödeme ("abone oldunuz")', () => {
    none({ fromAddr: 'googleplay-noreply@google.com', subject: 'Claude by Anthropic adlı öğeye abone oldunuz', text: '₺999,99/ay tutarındaki ilk ödeme 26 Eki 2026 tarihinde alınacaktır.' });
  });
  it('kargo / teslimat bildirimi', () => {
    none({ fromAddr: 'kargo-takibi@amazon.com.tr', subject: 'Kargoya verildi: "UGREEN USB C Hub"', text: 'Toplam 1.489,00 TL' });
  });
  it('mağaza cüzdanı veya oyun koduyla harcama (para yüklemede sayıldı)', () => {
    none({ fromAddr: 'noreply@steampowered.com', subject: 'Steam satın alımınız için teşekkür ederiz!', text: 'Toplam: $5.79 Ödeme yöntemi: Steam Cüzdanı' });
    none({ fromAddr: 'noreply@mail.accounts.riotgames.com', subject: 'Satın Alım Onay Faturası', text: 'Total: ₺850 Ödeme Aracı: Riot Access kodu' });
  });
  it('ücretsiz (0 ₺) satın alım', () => {
    none({ fromAddr: 'help@acct.epicgames.com', subject: 'Epic Games Makbuzun', text: 'Fiyat: ₺2099.00 TRY İndirim - ₺2099.00 TRY TOPLAM: ₺0.00 TRY' });
  });
  it('kendi gönderdiğin ileti ve sıradan posta', () => {
    none({ fromAddr: 'ben@gmail.com', subject: 'Abonelik Takipçisi — Gmail Tarama Raporu', text: 'Toplam makbuz 2.026 TL' });
    none({ subject: 'Toplantı notları', text: 'Yarın 10:00 görüşelim.' });
  });
});

describe('classify: ödenecek fatura', () => {
  it('son ödeme tarihli fatura harcama değil, "ödenecek"', () => {
    const r = classify(mail({ fromName: 'Enerjisa', subject: 'Elektrik faturanız hazır', text: 'Ödenecek tutar: 842,15 TL. Son ödeme tarihi: 05.11.2026' }), opts);
    expect(r).toMatchObject({ group: 'Faturalar', amount: 842.15, dueDate: '2026-11-05', status: 'due', strength: 'bill' });
  });
  it('tarihi geçmiş fatura', () => {
    expect(classify(mail({ subject: 'Fatura hatırlatma', text: 'Tutar 100,00 TL son ödeme tarihi 01.10.2026' }), opts)?.status).toBe('overdue');
  });
});

describe('özel grup', () => {
  it('gönderen/konu eşleşirse ödemeyi o gruba alır, ödeme olmayanı ödeme yapmaz', () => {
    const custom = [{ name: 'Müzik', keywords: ['spotify'] }];
    expect(classify(mail({ fromName: 'Spotify', subject: 'Your receipt', text: 'Thank you for your payment. Total 59,99 TL' }), { ...opts, custom })?.group).toBe('Müzik');
    expect(classify(mail({ fromName: 'Spotify', subject: 'Yeni çalma listen hazır', text: 'Premium 59,99 TL' }), { ...opts, custom })).toBeNull();
  });
});

describe('finalize: çift sayım', () => {
  const cand = (id: string, fromAddr: string, subject: string, text: string, date: number): Candidate | null => {
    const m = mail({ fromAddr, subject, text, date });
    const info = classify(m, opts);
    return info ? { id, mail: m, info } : null;
  };
  const T = Date.UTC(2026, 3, 17, 17, 32);
  it('aracı dekontu + satıcı onayı tek ödeme; bakiyeyle verilen sipariş düşer', () => {
    const list = [
      cand('paytr', 'bilgi@paytr.com', 'Ödeme dekontunuz (P1776447096979540539195174133228)', 'kabasakalonline.com sitesinden yapmış olduğunuz 517,50 TL ödeme işleminiz tamamlandı.', T),
      cand('kb-ok', 'noreply@kabasakalonline.com', 'Ödeme Başarılı — 500,00 TRY', '500.0000 TRY tutarlı ödemeniz başarıyla tamamlandı.', T + 60_000),
      cand('kb-order', 'noreply@kabasakalonline.com', 'Sipariş #BLLSEKEMIH — Siparişiniz Alındı', '#BLLSEKEMIH numaralı 519,51 TRY tutarındaki siparişiniz başarıyla alındı.', T + 120_000),
    ].filter(Boolean) as Candidate[];
    expect(list).toHaveLength(3);
    expect(finalize(list, new Set()).map((c) => c.id)).toEqual(['paytr']);
  });
  it('iptal edilen sipariş düşer', () => {
    const order = cand('o', 'otomatik-onay@amazon.com.tr', 'Sipariş edildi: “Ugreen”', 'Sipariş Numarası 404-6722032-4976340 Toplam 1078.25 TRY', T)!;
    const cancel = cancelledRefs(mail({ subject: '404-6722032-4976340 numaralı Amazon.com.tr siparişiniz iptal edildi', text: '' }));
    expect(finalize([order], new Set(cancel))).toHaveLength(0);
  });
  it('aynı tutarda ödemesi gelmiş fatura listeden düşer', () => {
    const bill = cand('b', 'noreply@notify.cloudflare.com', 'Your invoice is available', 'Invoice ID: IN-83157880 - Due on: October 10, 2026 - Amount: $10.46', T)!;
    const paid = cand('p', 'noreply@notify.cloudflare.com', '[Confirmation] Purchase confirmed', 'Total: $10.46', T + 86_400_000)!;
    expect(finalize([bill, paid], new Set()).map((c) => c.id)).toEqual(['p']);
  });
  it('senderBase', () => {
    expect(senderBase('noreply@mail.kabasakalonline.com')).toBe('kabasakalonline');
    expect(senderBase('bilgi@mobil.turktelekom.com.tr')).toBe('turktelekom');
  });
});
