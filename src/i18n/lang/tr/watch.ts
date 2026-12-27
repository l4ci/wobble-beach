import type { deWatch } from '../de/watch';
import type { Msg } from '../../types';
export const trWatch = {
  'watch.noneText': 'Sen bir maç başlat. Başkaları seni izleyebilir.',
  'watch.failedText': 'Oynanan maçlar yüklenemedi.',
  'watch.full': 'Dolu',
  'watch.fullText': 'Bu maçtaki tüm yerler dolu. Başka bir maç seç.',
  'watch.open': 'İzle',
  'watch.private': 'Özel · arkadaş',
  'watch.live': 'Canlı',
  'watch.connecting': 'Maça bağlanılıyor …',
  'watch.waiting': 'Oyuncular bekleniyor …',
  'watch.ended': 'Maç bitti',
  'watch.endedText': 'Maç erken bitti.',
  'watch.rematchText': 'Yeniden oynarlarsa onu da izlersin.',
  'watch.unavailable': 'Artık canlı değil',
  'watch.unavailableText': 'Bu maçı artık izleyemezsin.',
  'watch.lost': 'Bağlantı koptu',
  'watch.lostText': 'İnternet bağlantını kontrol et.',
  'watch.others': 'Diğer maçlar',
} as const satisfies Record<keyof typeof deWatch, Msg>;
