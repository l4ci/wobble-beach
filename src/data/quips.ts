export const QUIPS = {
  player:      ['BOOM!', 'ZACK!', 'SAUBER!', 'WUMMS!', 'KLATSCH!', 'GEHT DOCH!', 'STARK!', 'BÄM!', 'JAWOLL!', 'LÄUFT!', 'TREFFER!', 'SO GEHT\'S!'],
  playerGift:  ['DANKE, BOT!', 'BOT PENNT!', 'GESCHENKT!', 'BOT? HALLO?', 'GIER, BOT!'],
  bot:         ['AUTSCH!', 'DANEBEN!', 'VERPENNT!', 'ZU LANGSAM!', 'NIX DA!', 'TJA.', 'HALLO?!', 'NANU?', 'OHA!', 'SCHLÄFST DU?', 'UFF!', 'PECH!', 'MEINS!', 'ZU SPÄT!'],
  botGreedy:   ['GIERIG!', 'ZU VIEL!', 'DREI REICHT!', 'ZÄHLEN!', 'MAXIMAL 3!'],
  gift2p:      ['GESCHENKT!', 'DANKE SCHÖN!', 'ZU GIERIG!', 'VIER? NEIN.'],
} as const satisfies Record<string, readonly string[]>;

export function quip(list: readonly string[], rand: () => number): string { return list[Math.floor(rand() * list.length)]; }
