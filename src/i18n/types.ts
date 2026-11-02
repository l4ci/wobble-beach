/** Eine Übersetzung: Text mit `{param}`-Platzhaltern oder eine Liste (Quips, Namen). */
export type Msg = string | readonly string[];
export type Params = Readonly<Record<string, string | number>>;
