import type { deData } from '../de/data';
import type { Msg } from '../../types';
import { enCountries } from './countries';

// English is written on its own, not translated word for word. Lists have the same length as the German ones
// (the sim picks `floor(rand * length)`), quips the same meaning per trigger.
export const enData = {
  ...enCountries,
  'quip.player': ['BOOM!', 'WHAM!', 'NICE!', 'THUMP!', 'SMACK!', 'TOO EASY!', 'STRONG!', 'BANG!', 'YES!', 'ROLLING!', 'HIT!', 'THAT\'S HOW!'],
  'quip.playerGift': ['THANKS, BOT!', 'BOT NAPS!', 'GIFTED!', 'BOT? HELLO?', 'GREEDY, BOT!'],
  'quip.bot': ['OUCH!', 'MISSED!', 'ASLEEP!', 'TOO SLOW!', 'NOPE!', 'WELP.', 'HELLO?!', 'HUH?', 'WHOA!', 'NAPPING?', 'OOF!', 'TOUGH!', 'MINE!', 'TOO LATE!'],
  'quip.botGreedy': ['GREEDY!', 'TOO MANY!', 'THREE IS ENOUGH!', 'COUNT!', 'MAX 3!'],
  'quip.gift2p': ['GIFTED!', 'THANK YOU!', 'TOO GREEDY!', 'FOUR? NOPE.'],
  'name.adj': ['Nimble', 'Wobbly', 'Sandy', 'Pixelated', 'Recursive', 'Quantum', 'Epic', 'Salty', 'Legendary', 'Slimy', 'Async', 'Binary', 'Fluffy', 'Hungry', 'Sleepy', 'Clever', 'Rusty', 'Loud', 'Sneaky', 'Deprecated', 'Lazy', 'Turbo-', 'Mega-', 'Null-'],
  'name.noun': ['Blob', 'Spiker', 'Digger', 'Sandflea', 'Lobber', 'Netrunner', 'Pointer', 'Kernel', 'Daemon', 'Kraken', 'Worm', 'Quark', 'Blocker', 'Setter', 'Server', 'Nerd', 'Hacker', 'Pirate', 'Ninja', 'Penguin', 'Toaster', 'Robot', 'Algorithm', 'Bitflip', 'Segfault', 'Sysadmin', 'Intern', 'Cookie'],
  'name.title': ['Captain', 'Dr.', 'Prof.', 'Sir', 'Lady', 'Lord', 'Admiral', 'Agent', 'Inspector', 'Master', 'Baron', 'DJ', 'Grandpa', 'Knight'],
  'name.fixed': ['Blobby McBlobface', 'Sir Smashalot', 'Lord Lobsalot', 'Spike-Ling', 'Sandy Sandgrain', 'Error 404', 'Ctrl-Alt-Blob', 'Captain Crab', 'Dig Fairy', 'Net Retina', 'The Blockinator', 'Sudo Smash', 'Pitch Perfect', 'Cannonball', 'Kernel Panic', 'Blobert Einstein', 'Volleyballerina', 'Pixel Pete', 'Byte Me', 'Stack Overblob'],
  'color.Orange': 'Orange', 'color.Blau': 'Blue', 'color.Grün': 'Green', 'color.Pink': 'Pink', 'color.Gelb': 'Yellow', 'color.Lila': 'Purple', 'color.Rot': 'Red', 'color.Türkis': 'Turquoise', 'color.Schneemann': 'Snowman', 'color.Weiß': 'White',
  'color.Hellblau': 'Light blue', 'color.Mint': 'Mint', 'color.Rosa': 'Rose', 'color.Koralle': 'Coral', 'color.Gold': 'Gold', 'color.Dunkelgrün': 'Dark green', 'color.Oliv': 'Olive', 'color.Navy': 'Navy', 'color.Beere': 'Berry', 'color.Braun': 'Brown', 'color.Grau': 'Gray', 'color.Schwarz': 'Black',
  'color.Limette': 'Lime', 'color.Lavendel': 'Lavender', 'color.Pfirsich': 'Peach', 'color.Bordeaux': 'Burgundy', 'color.Petrol': 'Petrol', 'color.Sand': 'Sand', 'color.Magenta': 'Magenta', 'color.Senf': 'Mustard',
  'color.Sonnenuntergang': "Sunset",
  'color.Tarnfarbe': "Camouflage",
  'color.Zebra': "Zebra",
  'color.Leopard': "Leopard",
  'color.Pastellregenbogen': "Pastel Rainbow",
  'color.Giraffe': "Giraffe",
  'color.Kuh': "Cow",
  'color.Tiger': "Tiger",
  'color.Dalmatiner': "Dalmatian",
  'color.Frosch': "Frog",
  'color.Konfetti': "Confetti",
  'color.Herzen': "Hearts",
  'color.Kleeblatt': "Shamrock",
  'color.Ostereier': "Easter Eggs",
  'color.Skelett': "Skeleton",
  'color.Zombie': "Zombie",
  'color.Lebkuchen': "Gingerbread",
  'color.Raureif': "Frosted Ice",
  'color.Brandung': 'Shore break',
  'color.Koi': 'Koi pond',
  'color.Einhorn': 'Unicorn',
  'color.Blumenwiese': 'Flower meadow',
  'color.Eistrio': 'Ice cream trio',
} as const satisfies Record<keyof typeof deData, Msg>;
