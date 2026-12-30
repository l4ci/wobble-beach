import type { deReferral } from '../de/referral';
import type { Msg } from '../../types';

export const trReferral = {
  "referral.intro": "Davet bağlantını paylaş. Biri bu bağlantıyla hesap açıp birkaç maç bitirirse ikiniz de altın kazanırsınız.",
  "referral.link": "Davet bağlantın",
  "referral.code": "Kod {code}",
  "referral.copy": "Bağlantıyı kopyala",
  "referral.share": "Paylaş",
  "referral.shareTitle": "Benimle Wobble Beach oyna",
  "referral.copied": "Davet bağlantısı kopyalandı",
  "referral.copyFailed": "Kopyalanamadı. Tekrar dene.",
  "referral.loading": "Davetler yükleniyor…",
  "referral.error": "Davetler yüklenemedi.",
  "referral.retry": "Tekrar dene",
  "referral.list": "Davet edilen oyuncular",
  "referral.empty": "Bağlantınla henüz kimse katılmadı.",
  "referral.unnamed": "Adı olmayan oyuncu",
  "referral.invited": "Davet tarihi {date}",
  "referral.games": "{games}/{needed} maç",
  "referral.paid": "Altın alındı",
  "referral.open": "Devam ediyor",
} as const satisfies Record<keyof typeof deReferral, Msg>;
