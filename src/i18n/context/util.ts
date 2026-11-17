/**
 * Übersetzungskontext (nur Werkzeug- und Testcode, nie im Spiel-Bundle): je Namensraum eine Datei, die dieselben
 * Schlüssel wie `lang/de/<name>.ts` trägt. Der Wert sagt einem Übersetzer in einem Satz: wo der Text erscheint,
 * welches Steuerelement es ist, was es tut und wie lang er höchstens sein darf.
 * `satisfies Record<keyof typeof deX, string>` lässt das Typecheck fehlende und überzählige Schlüssel melden;
 * Familien mit gleicher Rolle (Länder, Farben, Erfolgsstufen) nutzen `family` und werden vom Unit-Test geprüft.
 */

/** Wie `family` für alle Schlüssel mit einem Präfix, aber typisiert: `satisfies Record<keyof typeof deX, string>` sieht die Schlüssel. */
export function prefixed<T extends object, P extends string>(src: T, prefix: P, text: string): Record<Extract<keyof T, `${P}${string}`>, string> {
  return family(src, k => k.startsWith(prefix), text) as Record<Extract<keyof T, `${P}${string}`>, string>;
}

/** Ein Kontexttext für alle Schlüssel einer Familie (Länder, Farben, Erfolgsstufen), deren Rolle gleich ist. */
export function family(src: object, match: (key: string) => boolean, text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(src)) if (match(k)) out[k] = text;
  return out;
}
