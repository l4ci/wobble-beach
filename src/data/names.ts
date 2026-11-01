// ---------- Zufällige, nerdige Spielernamen ----------
export const NAME_ADJ: readonly string[] = ['Flinker', 'Wabbeliger', 'Sandiger', 'Pixeliger', 'Rekursiver', 'Quantiger', 'Epischer', 'Salziger', 'Legendärer', 'Glitschiger', 'Asynchroner', 'Binärer', 'Fluffiger', 'Hungriger', 'Müder', 'Schlauer', 'Rostiger', 'Lauter', 'Heimlicher', 'Deprecated', 'Lazy', 'Turbo-', 'Mega-', 'Null-'];
export const NAME_NOUN: readonly string[] = ['Blob', 'Schmetterer', 'Baggerer', 'Sandfloh', 'Lupfer', 'Netzroller', 'Pointer', 'Kernel', 'Daemon', 'Krake', 'Wurm', 'Quark', 'Blocker', 'Pritscher', 'Aufschläger', 'Nerd', 'Hacker', 'Pirat', 'Ninja', 'Pinguin', 'Toaster', 'Roboter', 'Algorithmus', 'Bitflip', 'Segfault', 'Sysadmin', 'Praktikant', 'Keks'];
export const NAME_TITLE: readonly string[] = ['Captain', 'Dr.', 'Prof.', 'Sir', 'Lady', 'Lord', 'Admiral', 'Agent', 'Kommissar', 'Meister', 'Baron', 'DJ', 'Opa', 'Ritter'];
export const NAME_FIXED: readonly string[] = ['Blobby McBlobface', 'Sir Smashalot', 'Lord Lupfer', 'Schmetter-Ling', 'Sandy Sandkorn', 'Error 404', 'Ctrl-Alt-Blob', 'Käpt’n Krabbe', 'Baggerfee', 'Netzhautablöser', 'Der Allesblocker', 'Sudo Schmetter', 'Pritsch Perfect', 'Ballermann', 'Kernel Panic', 'Blobert Einstein', 'Volleyballerina', 'Pixel Pete', 'Byte Me', 'Stack Overblob'];
export function randomName(rand: () => number): string {
  const pick = (a: readonly string[]) => a[Math.floor(rand() * a.length)];
  const r = rand();
  let n: string;
  if (r < 0.4) { const a = pick(NAME_ADJ); n = a.endsWith('-') ? a + pick(NAME_NOUN) : a + ' ' + pick(NAME_NOUN); }
  else if (r < 0.7) n = pick(NAME_TITLE) + ' ' + pick(NAME_NOUN);
  else if (r < 0.88) n = pick(NAME_FIXED);
  else n = pick(NAME_NOUN) + pick([' 42', ' 1337', ' 3000', ' 404', ' 2.0', ' Jr.', ' XXL']);
  return n.slice(0, 18);
}
