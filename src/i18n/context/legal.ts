import type { deLegal } from '../lang/de/legal';

export const ctxLegal = {
  'legal.imprint': 'Link label to the legal imprint page (German "Impressum": who runs the site, with address). Use the usual term for a website imprint or legal notice in this language. Keep under 18 characters.',
  'legal.privacy': 'Link label to the privacy policy page. Short noun, keep under 18 characters.',
  'legal.notice': 'Small note next to the imprint/privacy links and on the English legal pages: the legal pages exist only in German and English; the English one is a translation and the German text is legally binding. Two short sentences.',
} as const satisfies Record<keyof typeof deLegal, string>;
