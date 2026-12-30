import type { deReferral } from '../de/referral';
import type { Msg } from '../../types';

export const frReferral = {
  "referral.intro": "Partage ton lien d’invitation. Si quelqu’un ouvre un compte avec ce lien et termine quelques matchs, vous recevez tous les deux de l’or.",
  "referral.link": "Ton lien d’invitation",
  "referral.code": "Code {code}",
  "referral.copy": "Copier le lien",
  "referral.share": "Partager",
  "referral.shareTitle": "Joue à Wobble Beach avec moi",
  "referral.copied": "Lien d’invitation copié",
  "referral.copyFailed": "Échec de la copie. Réessaie.",
  "referral.loading": "Chargement des invitations…",
  "referral.error": "Impossible de charger les invitations.",
  "referral.retry": "Réessayer",
  "referral.list": "Joueurs invités",
  "referral.empty": "Personne n’a encore rejoint avec ton lien.",
  "referral.unnamed": "Joueur sans nom",
  "referral.invited": "Invité le {date}",
  "referral.games": "{games} sur {needed} matchs",
  "referral.paid": "Or reçu",
  "referral.open": "En cours",
} as const satisfies Record<keyof typeof deReferral, Msg>;
