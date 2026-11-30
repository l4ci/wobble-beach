import type { deWeeklyEvent } from '../de/weekly-event';
import type { Msg } from '../../types';

export const frWeeklyEvent = {
  "event.standardQuick": "Match rapide standard",
  "event.playNew": "Jouer au nouvel événement",
  "event.title": "Événement de la semaine",
  "event.name.jupiter": "Jupiter",
  "event.name.moon": "Lune",
  "event.name.mini": "Mini",
  "event.name.moon-huge": "Ballon géant sur la Lune",
  "event.name.slow-mini": "Mini au ralenti",
  "event.name.slow-jupiter": "Jupiter au ralenti",
  "event.remainingDays": "Encore {days} {days|jour|jours} et {hours} {hours|heure|heures}",
  "event.remainingHours": "Encore {hours} {hours|heure|heures} et {minutes} {minutes|minute|minutes}",
  "event.remainingMinutes": "Encore {minutes} {minutes|minute|minutes}",
  "event.bannerDays": "{days} {days|jour|jours}", "event.bannerHours": "{hours} h", "event.bannerMinutes": "{minutes} min",
  "event.gravity": "Gravité : {value}×",
  'event.net': "Hauteur filet: {value}×", 'event.bounce': "Rebond: {value}×", 'event.blob': "Taille wobble: {value}×",
  "event.ball": "Taille du ballon : {value}×",
  "event.speed": "Vitesse : {value}×",
  "event.format": "1 set en 15 · 2 points d’écart · 3 touches maximum",
  "event.reset": "Change lundi à 00:00 UTC : {utc} UTC (heure locale : {local})",
  "event.difficulty": "Difficulté du bot",
  "event.bot": "Jouer contre le bot",
  "event.quick": "Trouver un match en ligne",
  "event.host": "Créer un salon",
  "event.retry": "Revérifier le mode en ligne",
  "event.offline": "Le bot est disponible hors ligne. Le mode en ligne est vérifié à l’ouverture.",
  "event.probing": "Vérification du mode en ligne …",
  "event.ready": "Disponible en ligne avec les mêmes règles fixes.",
  "event.unavailable": "Mode en ligne indisponible ou serveur à mettre à jour. Le bot reste disponible.",
  "event.changed": "L’événement a changé. Vérifie les nouvelles règles et confirme ton choix."
} as const satisfies Record<keyof typeof deWeeklyEvent, Msg>;
