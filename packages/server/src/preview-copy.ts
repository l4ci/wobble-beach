import type { SignalLang } from '@wobble/shared';
import type { RoomCard } from './rooms';

export interface PreviewCopy { title: string; description: string; locale: string }

const TABLE: Record<SignalLang, { named(name: string): string; generic: string; description: string; locale: string }> = {
  en: {
    named: name => `${name} challenged you on the beach. Scared?`,
    generic: "You've been challenged on the beach. Scared?",
    description: 'Jump into the match right in your browser. No install, no excuses.',
    locale: 'en_US',
  },
  de: {
    named: name => `${name} fordert dich am Strand heraus. Angst?`,
    generic: 'Du wurdest am Strand herausgefordert. Angst?',
    description: 'Steig direkt im Browser ins Match ein. Keine Installation, keine Ausreden.',
    locale: 'de_DE',
  },
};

/** The link-preview text for a room card; a missing card (unknown or expired room) gets the generic English challenge. */
export function previewCopy(card: RoomCard | null): PreviewCopy {
  const c = TABLE[card?.lang ?? 'en'];
  return { title: card ? c.named(card.name) : c.generic, description: c.description, locale: c.locale };
}
