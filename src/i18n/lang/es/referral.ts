import type { deReferral } from '../de/referral';
import type { Msg } from '../../types';

export const esReferral = {
  "referral.intro": "Comparte tu enlace de invitación. Si alguien abre una cuenta con él y termina unos partidos, los dos recibís oro.",
  "referral.link": "Tu enlace de invitación",
  "referral.code": "Código {code}",
  "referral.copy": "Copiar enlace",
  "referral.share": "Compartir",
  "referral.shareTitle": "Juega a Wobble Beach conmigo",
  "referral.copied": "Enlace de invitación copiado",
  "referral.copyFailed": "No se pudo copiar. Inténtalo de nuevo.",
  "referral.loading": "Cargando invitaciones…",
  "referral.error": "No se pudieron cargar las invitaciones.",
  "referral.retry": "Reintentar",
  "referral.list": "Jugadores invitados",
  "referral.empty": "Todavía nadie se ha unido con tu enlace.",
  "referral.unnamed": "Jugador sin nombre",
  "referral.invited": "Invitado el {date}",
  "referral.games": "{games} de {needed} partidos",
  "referral.paid": "Oro recibido",
  "referral.open": "En curso",
} as const satisfies Record<keyof typeof deReferral, Msg>;
