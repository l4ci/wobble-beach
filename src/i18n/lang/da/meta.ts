import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const daMeta = {
  'meta.title': "Wobble Beach – beachvolley i din browser",
  'meta.description': "Wobble Beach er beachvolley i din browser: to spillere på én enhed, turnering eller mod bots. Gratis og uden installation.",
  'meta.shortDescription': "To spillere på én enhed, turnering eller mod bots. Gratis og uden installation.",
  'meta.ogLocale': "da_DK",
  'meta.about': "Wobble Beach er gratis beachvolley i din browser. Spil mod bots på tre niveauer, to spillere på én enhed, i turnering, i karrieren eller online: hurtigkampe, inviterede venner og ranglistedueller. Ingen installation.",
} as const satisfies Record<keyof typeof deMeta, Msg>;
