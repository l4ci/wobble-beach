import type { Msg } from '../../types';

/** Two against two (#3000): its own part, loaded with the set-up screen of a team match. */
export const trTeam = {
  'team.title': '2’ye 2',
  'team.lead': 'Değiştirmek için bir yere dokun. Katılmak için klavyede veya gamepad’de zıplamaya bas.',
  'team.leadPhone': 'Değiştirmek için bir yere dokun.',
  'team.left': 'Sol',
  'team.right': 'Sağ',
  'team.note': '2’ye 2 maçlarda henüz altın, XP veya görev ilerlemesi yok.',
  'team.change': '{place}, {name}: değiştir',
  'team.online.waiting': 'Diğer oyuncu bekleniyor',
  'team.online.here': '{name} burada',
  'team.online.lead': 'Oynamak istediğin yere dokun.',
  'team.online.gone': 'Diğer oyuncu odadan ayrıldı.',
  'team.online.qr': 'QR kodu',
  'team.online.left': 'Diğer oyuncu ayrıldı. Maç kazanan olmadan bitti.',
  'team.online.gaveUp': 'Pes ettin. Maç kazanan olmadan bitti.',
  'team.online.afk': 'Bir oyuncu çok uzun süre uzakta kaldı. Maç kazanan olmadan bitti.',
} satisfies Record<string, Msg>;
