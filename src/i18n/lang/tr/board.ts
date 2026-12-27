import type { Msg } from '../../types';
import type { deBoard } from '../de/board';

/** Texts that only the leaderboard screen shows; they load with it (`lang/board.ts`). */
export const trBoard = {
  "screens.leaderboard.signin": "Lider tablosunu görmek için giriş yap.",
  "screens.leaderboard.loading": "Lider tablosu yükleniyor…",
  "screens.leaderboard.error": "Lider tablosu yüklenemedi.",
  "screens.leaderboard.retry": "Tekrar dene",
  "screens.leaderboard.meGuest": 'Listeye girmek için giriş yap ve Ranked oyna.',
  "screens.leaderboard.signIn": "Giriş yap",
  "screens.leaderboard.empty": "Lider tablosunda henüz kimse yok.",
  "screens.leaderboard.meHidden": 'Profilin herkese açık değil. Listede değilsin.',
  "screens.leaderboard.meNoEntry": 'Henüz lider tablosunda değilsin.',
  "screens.leaderboard.meUnrated": 'Henüz sıralaman yok. İlk dereceli maçını oyna.',
  "screens.leaderboard.when": 'Ranked, son {days} gün',
  "screens.leaderboard.rank": 'Sıralaman',
  "screens.leaderboard.play": 'Ranked oyna',
  "screens.leaderboard.change": 'Değiştir',
  "screens.leaderboard.meIdle": 'Sıralama yok: {days} gündür dereceli maç yok.',
  "screens.leaderboard.scopes": "Tablo seç",
  "screens.leaderboard.modes": "Mod seç",
  "screens.leaderboard.rankIn": "{mode} sıralaman",
  "screens.leaderboard.emptyIn": "Henüz kimsenin {mode} sıralaması yok. İlk maçı sen oyna!",
  "screens.leaderboard.meUnratedIn": "Henüz {mode} sıralaman yok. İlk {mode} maçını oyna.",
  "screens.leaderboard.scopeGlobal": "Dünya",
  "screens.leaderboard.continent.EU": "Avrupa",
  "screens.leaderboard.continent.NA": "Kuzey Amerika",
  "screens.leaderboard.continent.SA": "Güney Amerika",
  "screens.leaderboard.continent.AS": "Asya",
  "screens.leaderboard.continent.OC": "Okyanusya",
  "screens.leaderboard.continent.AF": "Afrika",
} satisfies Record<keyof typeof deBoard, Msg>;
