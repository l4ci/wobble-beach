// Order = colour gradient (wardrobe, shop, random): red → orange → yellow → green → blue → violet → pink, neutrals last;
// patterned colours follow. Seeded colour draws depend on this order. The name is stored, never the index.
export const COLOR_ORDER = [
  'Bordeaux', 'Rot', 'Koralle', 'Pfirsich', 'Orange', 'Braun', 'Sand', 'Gold', 'Senf', 'Gelb', 'Oliv', 'Limette',
  'Grün', 'Dunkelgrün', 'Mint', 'Türkis', 'Petrol', 'Hellblau', 'Blau', 'Navy', 'Lavendel', 'Lila', 'Beere', 'Magenta',
  'Pink', 'Rosa', 'Weiß', 'Schneemann', 'Grau', 'Schwarz',
  'Sonnenuntergang', 'Tarnfarbe', 'Zebra', 'Leopard', 'Pastellregenbogen', 'Giraffe', 'Kuh', 'Tiger', 'Dalmatiner',
  'Frosch', 'Konfetti', 'Herzen', 'Kleeblatt', 'Ostereier', 'Skelett', 'Zombie', 'Lebkuchen', 'Raureif', 'Brandung', 'Koi', 'Einhorn', 'Blumenwiese', 'Eistrio', 'Herbstlaub',
] as const;
export type ColorName = typeof COLOR_ORDER[number];
