/** A translation: text with `{param}` placeholders or a list (quips, names). */
export type Msg = string | readonly string[];
export type Params = Readonly<Record<string, string | number>>;
