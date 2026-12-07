import type { deMeta } from '../de/meta';
import type { Msg } from '../../types';

export const daMeta = {
  'meta.title': "Wobble Beach – beachvolley i din browser",
  'meta.description': "Wobble Beach er beachvolley i din browser: to spillere på én enhed, turnering eller mod bots. Gratis og uden installation.",
  'meta.shortDescription': "To spillere på én enhed, turnering eller mod bots. Gratis og uden installation.",
  'meta.ogLocale': "da_DK",
  'meta.imageAlt': 'Wobble Beach-logo over en blå og en orange spiller ved et volleybolnet på en solrig strand',
} as const satisfies Record<keyof typeof deMeta, Msg>;
