// Generates docs/mechanics/*.md from the config, data, profile and sim modules.
// `pnpm gen:docs` writes; `pnpm gen:docs --check` regenerates in memory and fails on any difference.
// Modules are loaded through Vite's SSR loader (a devDependency), so the TS sources run unbuilt.
import { createServer } from 'vite';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { itemImageFilename, itemImageMarkdownPath } from './item-image-paths.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'docs/mechanics');
const check = process.argv.includes('--check');

const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, entries: [] } });
let files;
let items;
try {
  const load = (p) => server.ssrLoadModule(`/src/${p}`);
  const { LANGS, loadLang, setLang, t } = await load('i18n/index.ts');   // the texts come from t(): load the tables first
  await Promise.all(LANGS.map(loadLang));
  setLang('en');
  const [C, D, R, E, A, I, X, B, LR, Y] = await Promise.all(['config/constants.ts', 'config/difficulty.ts', 'config/rules.ts', 'data/economy.ts', 'data/achievements.ts', 'data/items.ts', 'profile/economy.ts', 'data/balls.ts', 'data/level-rewards.ts', 'data/rarity.ts'].map(load));
  const K = await load('data/colors.ts');
  const CS = await load('data/cosmetic-sets.ts');
  const W = await server.ssrLoadModule('/packages/shared/src/weekly-event.ts');
  files = build({ C, D, R, E, A, I, X, B, LR, Y, K, CS, W, t });
  items = [...I.ITEMS, ...I.COLOR_ITEMS.filter(c => K.texturedColor(c.color)), ...B.BALL_ITEMS];
} finally {
  await server.close();
}

const stale = [];
if (check) {
  const missingImages = items.filter(item => !existsSync(resolve(root, 'docs/item-images', itemImageFilename(item.id))));
  for (const item of missingImages) console.error(`Missing item image: ${item.id} (docs/item-images/${itemImageFilename(item.id)})`);
  const have = existsSync(outDir) ? readdirSync(outDir).filter((n) => n.endsWith('.md')) : [];
  for (const name of new Set([...Object.keys(files), ...have])) {
    const gen = files[name] ?? null;
    const cur = existsSync(join(outDir, name)) ? readFileSync(join(outDir, name), 'utf8') : null;
    if (gen === cur) continue;
    const g = (gen ?? '').split('\n'), c = (cur ?? '').split('\n');
    const i = g.findIndex((l, k) => l !== c[k]);
    const at = i === -1 ? Math.min(g.length, c.length) : i;
    stale.push(`${name} (line ${at + 1})\n  docs:      ${c[at] ?? '<missing>'}\n  generated: ${g[at] ?? '<missing>'}`);
  }
  if (stale.length) {
    console.error(`docs/mechanics out of date:\n${stale.join('\n')}\nRun \`pnpm gen:docs\` and commit the result.`);
  }
  if (stale.length || missingImages.length) process.exit(1);
  console.log(`docs/mechanics up to date (${Object.keys(files).length} files)`);
} else {
  mkdirSync(outDir, { recursive: true });
  for (const n of readdirSync(outDir)) if (n.endsWith('.md') && !(n in files)) rmSync(join(outDir, n));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(outDir, name), text);
  console.log(`wrote ${Object.keys(files).length} files to docs/mechanics`);
}

// ---------------------------------------------------------------------------

/** Pattern skins (#1273): empty until the first exists. */
function patternSection(I, K) {
  const skins = I.COLOR_ITEMS.filter(c => K.PALETTES[c.color].pattern);
  if (!skins.length) return [];
  return [
    'Patterns deform with the body, leaving the face clear. Disabling color effects shows the base color. Seasonal patterns sell only in season; ownership and equipment persist.',
    table(['ID', 'Pattern', 'Price', 'Season', 'Image'], skins.map(it => [it.id, K.PALETTES[it.color].pattern, it.price, it.season ?? '–', `![${it.id}](${itemImageMarkdownPath(it.id)})`])),
  ];
}

function table(head, rows) {
  const line = (r) => `| ${r.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map((r) => line(r.map(String)))].join('\n');
}
function num(n) { return String(n); }
function yesNo(b) { return b ? 'yes' : 'no'; }
function page(title, intro, ...parts) {
  // Keep published German fragments valid alongside the translated headings.
  const anchors = {
    'Economy': 'wirtschaft', 'Bot factors': 'bot-faktoren', 'Shop prices': 'shop-preise',
    'Level curve': 'level-kurve', 'Level rewards': 'level-belohnungen', 'Achievements': 'erfolge',
    'Body colors': 'körperfarben', 'Balls': 'bälle', 'Movement': 'bewegung', 'Players': 'spieler',
    'Net': 'netz', 'Bot levels': 'bot-stufen', 'Rule presets': 'regel-presets', 'Set break': 'satzpause',
    'Custom mode: defaults and choices': 'eigener-modus-standardwerte-und-wählbare-werte',
  };
  const content = `# ${title}\n\n${intro}\n\n${parts.join('\n\n')}`.replace(/^(#{1,6}) (.+)$/gm,
    (heading, _marks, text) => anchors[text] ? `<a id="${anchors[text]}"></a>\n${heading}` : heading);
  return `<!-- Generated by scripts/gen-docs.mjs (pnpm gen:docs). Never hand-edit. -->\n\n${content}\n`;
}

function build({ C, D, R, E, A, I, X, B, LR, Y, K, CS, W, t }) {
  const out = {};

  // Economy
  const bot = E.BOT_FACTOR;
  const lv = D.DIFF.map((_, i) => [t(`menu.diff.${i}`), bot[i]]);
  const boWin = 15 * E.GOLD_PER_POINT + E.SET_EXTRA + E.GAME_EXTRA;
  const rarityName = (it) => it.rarity ? t(`rarity.${it.rarity}`) : '–';
  out['economy.md'] = page(
    'Economy',
    'Match XP and gold before bot factors. Bot matches multiply both by difficulty factor, then round. Bot versus bot pays nothing.',
    '## XP',
    table(['Source', 'XP'], [
      ['Per point', E.XP_PER_POINT],
      ['Per smash', E.XP_PER_SMASH],
      ['Participation', E.XP_PER_GAME],
      ['Win bonus', E.XP_WIN_BONUS],
    ]),
    'Formula: `XP = points · XP per point + smashes · XP per smash + participation XP (+ win bonus)`, then multiply by bot factor and round.',
    `Short matches: Custom below ${E.FULL_MATCH_POINTS} points/set prorates participation and win bonuses by target / ${E.FULL_MATCH_POINTS}; standard Turbo at 10 counts as full. At 5 points this is one third (${Math.round(E.XP_PER_GAME / 3)} instead of ${E.XP_PER_GAME} participation XP, ${Math.round(E.XP_WIN_BONUS / 3)} instead of ${E.XP_WIN_BONUS} win bonus). Point/smash XP and point-based gold stay unchanged. Short wins and losses never change streaks.`,
    'Local two-player: a side with no input throughout the match earns no XP/gold; the other earns normally. Streaks never apply here.',
    '## Weekend Bonus',
    `Matches starting Saturday 00:00 UTC through Monday 00:00 UTC pay ${W.WEEKEND_BONUS_FACTOR} times match XP/gold, including streaks, after bot/streak factors. Account matches use server-ticket issuance time; without a ticket, use device UTC at start. The factor lasts through match end. Quest, achievement, level, invitation and tournament podium gold stay unchanged. Main/play menus show a small tilted "Weekend ×${W.WEEKEND_BONUS_FACTOR}" sticker. Tapping shows doubled rewards, Saturday/Sunday UTC and a live countdown (#1968). Results label the extra "Weekend Bonus". Purist hides these displays; payouts continue.`,
    '## Gold',
    table(['Source', 'Gold'], [
      ['Own point (cap 15/set, Turbo 10)', E.GOLD_PER_POINT],
      ['Won set (both sides)', E.SET_EXTRA],
      ['Match win', E.GAME_EXTRA],
      ['Tournament win (place 1)', E.GOLD_TOURNAMENT_WIN],
    ]),
    `Gold = own points (cap 15/set, Turbo 10) × ${E.GOLD_PER_POINT} + ${E.SET_EXTRA} per won set + ${E.GAME_EXTRA} for match win, then multiply by bot factor and round. Losers also earn point/set gold. Regular Best-of-3 wins with 15:0 sets pay ${30 * E.GOLD_PER_POINT + 2 * E.SET_EXTRA + E.GAME_EXTRA}; Best-of-5 pays ${45 * E.GOLD_PER_POINT + 3 * E.SET_EXTRA + E.GAME_EXTRA}, before factors. Results show components before factors/streaks and the credited total, including online.`,
    'Eligible bot/online wins multiply all gold (points, sets, match) by the streak after the bot factor. Losses have no streak bonus and reset the streak. Only full matches qualify: at least 15 points/set, with Turbo 10 counted as full. Tournament matches use factor 1; place 1 also earns the fixed tournament prize. Giving up pays nothing. Existing gold remains.',
    '## Bot factors',
    table(['Difficulty', 'Gold/XP factor'], lv),
    '## Shop prices',
    `A standard medium-bot win (15 points, 1 set, match win) pays ${boWin} gold before streaks. Four rarities use price bands in 10-gold steps. Each part, tint, body color and ball has its own price/rarity; tints of one part may differ in rarity.`,
    table(['Rarity', 'Price band', 'Standard wins'], [
      ...Object.entries(Y.RARITIES).map(([id, { min, max }]) => [t(`rarity.${id}`), `${min}–${max}`, `${(min / boWin).toFixed(1)}–${(max / boWin).toFixed(1)}`]),
      ['Gold body (no rarity)', I.cosmeticById('color:Gold').price, (I.cosmeticById('color:Gold').price / boWin).toFixed(1)],
    ]),
    'Eyes, mouths and eye-line parts sit low in each band, hair/neck parts in the middle, head/body parts higher. Body colors/balls use their own base step. Higher color tiers raise prices; premium catalog rarity may move a color into a higher band. Purple costs 700 gold; other violet bodies cost less within Pearl.',
    table(['Color tier (1 = priciest)', 'Color and tint IDs'], [1, 2, 3, 4, 5].map(tier => [tier, Object.entries(Y.COLOR_TIER).filter(([, value]) => value === tier).map(([name]) => `\`${name}\``).join(', ')])),
    '`base` means untinted parts and balls. `gold` is an unsold level tint; the ladder never makes free colors/level rewards purchasable.',
    'Metallic Gold is outside the four rarities and costs more than every other body color. Purist keeps base colors but hides sheen/metal reflections.',
    'Purchases remain owned; price changes never refund/recharge. See Items for individual prices.',
    'Seasonal items sell only in season, with a notice such as "Winter only". Winter is December through February; every other season lasts at least 14 days ([windows](../cosmetics.md#seasonal-visitors)). Overlaps show all active offers under Seasonal, each with its own end. Ownership/equipment persist year-round. Out-of-season milestone items wait until the next completed game in season; level gold pays immediately. Wardrobe randomization draws only owned balls/colors. Purchases/rewards use the local calendar, independently of online scenery/debug season.',
    '## Sets',
    `Shop Sets: ${CS.COSMETIC_SETS.map(set => `${t(`screens.cosmeticSet.${set.id}`)} (${set.items.length} parts)`).join(', ')}. Price is the missing parts\' sum minus ${CS.SET_DISCOUNT_PERCENT} %, rounded down to whole gold. Owned parts reduce it. Buying charges once and adds every missing part; insufficient gold changes nothing. Individual parts retain normal prices. Sets sell only while every part sells, so seasonal sets are season-only (Mummy/Vampire at Halloween). Completed sets count toward "${t('ach.sets.name')}".`,
  );

  // Levels
  const rows = [];
  for (let l = 1; l <= 20; l++) rows.push([l, X.thresholdFor(l), l === 1 ? '–' : X.thresholdFor(l) - X.thresholdFor(l - 1)]);
  out['levels.md'] = page(
    'Level curve',
    `Level L starts at \`${E.LEVEL_STEP} · (L − 1)²\` XP; derived, never stored.`,
    table(['Level', 'Threshold (XP)', 'XP since previous'], rows),
    '## Level rewards',
    `Each level pays \`${LR.LEVEL_GOLD} · Level\` gold once. Profile \`rewardLevel\` tracks the highest paid level; existing profiles above level 1 receive unpaid levels after their next completed game. Milestones above 20 (30, 40, …) pay double until cosmetics exist for them.`,
    table(['Level', 'Gold', 'Cosmetic'], [2, 3, 5, 10, 15, 20, 21, 30, 40].map((l) => [l, X.levelRewards(l - 1, l).gold, LR.MILESTONE_ITEMS[l] ? `${LR.MILESTONE_ITEMS[l]} ![${LR.MILESTONE_ITEMS[l]}](${itemImageMarkdownPath(LR.MILESTONE_ITEMS[l])})` : '–'])),
    'These cosmetics are level-only, never sold.',
  );

  // Achievements
  const fmtVal = (a, v) => (a.fmt ? a.fmt(v) : num(v));
  const achRows = A.ACH.flatMap((a) => a.tiers.map(([th, title], i) => [i === 0 ? a.name : '', i === 0 ? yesNo(!!a.hidden) : '', i + 1, fmtVal(a, th), title]));
  out['achievements.md'] = page(
    'Achievements',
    `${A.ACH.length} tiered achievements, each tier with threshold/title. Hidden achievements appear upon unlocking.`,
    'Wardrobe counts permanent non-starter cosmetics only. Seasonal/event items affect neither ownership progress nor maximum threshold; all tiers are reachable without seasonal purchases.',
    table(['Achievement', 'Hidden', 'Tier', 'Threshold', 'Title'], achRows),
  );

  // Items
  const byPart = new Map();
  for (const it of I.ITEMS.filter((i) => i.level === undefined)) byPart.set(it.part, [...(byPart.get(it.part) ?? []), it]);
  const itemRows = [...byPart.values()].map((its) => {
    const base = its.find((i) => !i.tint);
    const variants = its.filter((i) => i.tint);
    const image = (it) => `![${it.id}](${itemImageMarkdownPath(it.id)})`;
    return [its[0].part, its[0].slot, base ? base.price : '–', base ? rarityName(base) : '–', base ? image(base) : '–', variants.length ? variants.map((v) => `${v.id.split(':')[1]} (${rarityName(v)}, ${v.price}) ${image(v)}`).join(', ') : '–', variants.length ? [...new Set(variants.map((v) => v.price))].join(', ') : '–'];
  });
  out['items.md'] = page(
    'Items',
    `Shop catalog. Category means blob slot; variant labels are tint IDs. Price 0 means always owned, never sold (${I.FREE_ITEMS.join(', ')}).`,
    'Images show each item on an idle orange character facing right. Regenerate: `pnpm asset:item` (catalog) or `pnpm asset:item <teil-id>` (part/variants), then `pnpm gen:docs`. `pnpm gen:docs --check` also checks image existence.',
    table(['Part', 'Category', 'Price', 'Rarity', 'Image', 'Variants', 'Variant prices'], itemRows),
    '## Level rewards',
    'Level-only parts, never sold (see levels.md).',
    table(['ID', 'Level', 'Image'], I.ITEMS.filter((i) => i.level !== undefined).map((it) => [it.id, it.level, `![${it.id}](${itemImageMarkdownPath(it.id)})`])),
    '## Body colors',
    'Snowman has grainy snow material; disabling color effects shows its base color. Winter-only purchase; ownership/equipment persist.',
    table(['ID', 'Price', 'Season', 'Image'], [I.cosmeticById('color:Schneemann')].map(it => [it.id, it.price, it.season, `![${it.id}](${itemImageMarkdownPath(it.id)})`])),
    ...patternSection(I, K),
    '## Balls',
    'Balls are separate equipment per profile. Renderer indices preserve historical saves/replays. Purchases use character-item gold/ownership rules.',
    'Images use the game renderer. Generate one: `pnpm asset:item ball:present` (or another ball ID). Seasonal balls sell only in season; ownership/equipment persist year-round.',
    table(['ID', 'Price', 'Rarity', 'Season', 'Image'], B.BALL_ITEMS.map(ball => [ball.id, ball.price, rarityName(ball), ball.season ?? '–', `![${ball.id}](${itemImageMarkdownPath(ball.id)})`])),
  );

  // Movement
  out['movement.md'] = page(
    'Movement',
    `Units: pixels and ticks (${C.TICK_HZ}/second, multiplied by Turbo/Custom speed). Court ${C.W} × ${C.H}; ground y = ${C.GROUND}.`,
    '## Players',
    'Countdown holds both Wobbles at spawn. Held inputs apply from the first serve tick; released jumps never queue. After countdown, as after points, the ball waits 45 ticks to serve. Touching starts it early, as on later serves.',
    table(['Value', 'Number'], [
      ['Run speed (px/tick)', C.BLOB_SPEED],
      ['Jump impulse (vy)', C.BLOB_JUMP],
      ['Gravity', C.BLOB_G0],
      ['Gravity while holding jump', C.BLOB_G_HOLD0],
      ['Lower circle radius', C.BLOB_R_LOW],
      ['Upper circle radius', C.BLOB_R_UP],
    ]),
    '## Ball',
    table(['Value', 'Number'], [
      ['Radius', C.BALL_R0],
      ['Gravity', C.BALL_G0],
      ['Hit speed (post-contact base)', C.HIT_SPEED],
      ['Maximum fall speed', C.MAX_FALL],
      ['Maximum touches/side (default)', C.DEFAULT_MAX_TOUCHES],
    ]),
    '## Net',
    table(['Value', 'Number'], [['Center x', C.NET_X], ['Width', C.NET_W], ['Top y', C.NET_TOP]]),
  );

  // Bots
  out['bots.md'] = page(
    'Bot levels',
    'Reaction: ticks between replans (lower = faster). Error: target noise, ±pixels. Speed: fraction of player run speed.',
    table(['Level', 'Reaction', 'Error', 'Jump chance', 'Speed', 'Run (px/tick)', 'Gold/XP factor'],
      D.DIFF.map((d, i) => [t(`menu.diff.${i}`), d.react, d.err, d.jumpP, d.speed, +(C.BLOB_SPEED * d.speed).toFixed(4), E.BOT_FACTOR[i]])),
  );

  // Presets
  const base = (o) => ({ mode: '2p', custom: R.CUSTOM_DEFAULT, turbo: false, setsMode: 1, ...o });
  const preset = (label, r) => [label, R.speedFactor(r), R.effTarget(r), R.effSets(r), yesNo(R.effDeuce(r)), R.gravK(r), R.effBallR(r), R.effMaxTouches(r)];
  const cd = R.CUSTOM_DEFAULT, cc = R.CUSTOM_CHOICES;
  out['presets.md'] = page(
    'Rule presets',
    'Standard, Turbo and set formats apply to matches, tournaments and online rooms. Custom remains separate.',
    '## Presets',
    table(['Preset', 'Speed factor', 'Target', 'Sets', 'Deuce', 'Gravity factor', 'Ball radius', 'Touches'], [
      preset('Standard', base({})),
      preset('Turbo', base({ turbo: true })),
      preset('Best of 3', base({ setsMode: 3 })),
      preset('Turbo + Best of 3', base({ turbo: true, setsMode: 3 })),
      preset('Best of 5', base({ setsMode: 5 })),
      preset('Turbo + Best of 5', base({ turbo: true, setsMode: 5 })),
      preset('Custom (defaults)', base({ custom: { ...cd, on: true } })),
    ]),
    `Deuce requires a ${C.DEUCE_MARGIN}-point lead to win a set.`,
    'Best of 3 ends at two set wins; Best of 5 at three. Single-set is default, including Quick Match. Regular choices persist device-wide; Custom keeps its own draft.',
    '## Set break',
    `Between sets, the announcement names the winner and completed set number. After ${R.SET_BREAK_ENTRANCE_TICKS} entrance ticks it stays still for ${R.SET_BREAK_READ_SECONDS} active seconds, including Turbo/Custom speed, then starts the next set automatically. Pause/online waits freeze the remainder. The final set goes to match results.`,
    '## Custom mode: defaults and choices',
    table(['Option', 'Default', 'Choices'], [
      ['Speed factor', cd.speed, cc.speed.join(', ')],
      ['Sets', cd.sets, cc.sets.join(', ')],
      ['Target points', cd.points, cc.points.join(', ')],
      [`Deuce (${C.DEUCE_MARGIN}-point lead)`, yesNo(cd.deuce), cc.deuce.map(yesNo).join(', ')],
      ['Gravity factor', cd.gravity, cc.gravity.join(', ')],
      ['Ball size (radius factor)', cd.ball, cc.ball.join(', ')],
      [`Touches/side (${C.TOUCHES_UNLIMITED} = unlimited)`, cd.touches, cc.touches.join(', ')],
      ['Net height factor', cd.net, cc.net.join(', ')],
      ['Ball bounce (post-contact speed factor; walls/net never add speed)', cd.bounce, cc.bounce.join(', ')],
      ['Wobble size factor', cd.blob, cc.blob.join(', ')],
      ['Golden Point (one point wins set, ignores target/deuce)', yesNo(cd.golden), cc.golden.map(yesNo).join(', ')],
      ['Set time limit, seconds (0 = none)', cd.time, cc.time.join(', ')],
      [`Catch-up (leader runs ${C.CATCHUP_STEP * 100} % slower per point ahead, cap ${C.CATCHUP_MAX * 100} %)`, yesNo(cd.catchup), cc.catchup.map(yesNo).join(', ')],
      [`Rally speed (each touch adds ${C.RALLY_STEP * 100} %, cap ${C.RALLY_MAX} times speed; resets on serve)`, yesNo(cd.speedup), cc.speedup.map(yesNo).join(', ')],
      ['Jump power (both Wobbles\' takeoff speed factor)', cd.jump, cc.jump.join(', ')],
    ]),
    'Time limits count ticks only while the ball is live. Finish the current rally after expiry; the leader wins the set, or the next point breaks a tie.',
    'Rally speed affects only the ball: each contact exits 5 % faster than the preceding rally contact (first-contact baseline), capped at double speed to prevent tunnelling through Wobbles/net. Serves reset the counter; faster hits never count as smashes. Jump power scales both Wobbles\' takeoff speed (0.75 = low hop, 1.25 = moon jump); low jumps still allow serves/blocks. Bots adjust jump timing to power.',
    'Golden Point/time-limit matches count as short Custom: no streak change or tournament prize, prorated match XP. Golden Point pays no set extra; time-limit match XP/set extra use points reached.',
  );
  return out;
}
