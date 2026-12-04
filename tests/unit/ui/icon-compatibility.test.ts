import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { achievementGlyph } from '../../../src/ui/components/achievement-icons';
import { statIcon, type StatIconId } from '../../../src/ui/components/stat-icons';
import { renderQuestIcon, QUEST_COIN, QUEST_CHECK, questSavingMark, type QuestIconName, type QuestSavingMark } from '../../../src/ui/components/quest-icons';

// SHA-256 of complete wrapper markup on approved base a425fd82. These are not renewed in slice 1.
const expected = {
  "achievement": {
    "games": "763610fe93171a7a630f8c049b01324f092b19b73b654a411805a4121356d5bf",
    "wins": "3c1c10a5c2cef74695d8f4b266bbf7e77e8c4b7e627a57b43d4da5ee04f189b9",
    "points": "fcc68869a214b4ff375eb422aa4d4b55a77af757290c98ec577a9fb5a1735372",
    "touches": "6cddee7d96e3fcf92b69c90b18439e40548777c8ac38811d4c09b00d02ea688f",
    "smashes": "00ce7fe8c78f8667f51ded86591db3cf589248340f4b19fd44690c14a2f47707",
    "smashgame": "00ce7fe8c78f8667f51ded86591db3cf589248340f4b19fd44690c14a2f47707",
    "rally": "763610fe93171a7a630f8c049b01324f092b19b73b654a411805a4121356d5bf",
    "streak": "a6d67cd5e30319c4582afc98ef16fa0b626aaac9129e4ad03c9999d06c658fcd",
    "bothard": "5c58caff694b693e75113517b23a2b470661e7c0b95829b87ba9aacac54a0041",
    "shutouts": "8ac60db46a596d430fe0b3e2a20329b8e08037abb33ceba17bd5a8596e638d46",
    "comebacks": "63c41a509ace8e0232bb859a8d4906f13c8bfd90bc504d1fa9702d6471486a4a",
    "turbo": "b91848a93469d963de15636edc45c3769ad20fda604be17fc7d77bfff030094b",
    "bo3": "3c1c10a5c2cef74695d8f4b266bbf7e77e8c4b7e627a57b43d4da5ee04f189b9",
    "clean": "8ac60db46a596d430fe0b3e2a20329b8e08037abb33ceba17bd5a8596e638d46",
    "tours": "be53cc235ffed591c8e42d95fc11db39055a4b4ea571931fe723207c642eb1b3",
    "reactions": "ff325550dea45eb9a18f2f1df61539c3b9a1e02bf55745701f0747263991391b",
    "replays": "7c1aa23569692b3a8a281cd696a0b867cad374ccc13ebb281966c84767677c68",
    "onlinewins": "a5d16b8ddeec2b455d4f59efebaabf5f33c5fdb35ed74cb3dd0763d3e992b466",
    "goldearned": "0bef86f48fcb761cf6088cb25a10d8344db94eebd2793a7f485518fec80c5467",
    "wardrobe": "a634116a51cb70add2c764cc40b3054085e93e41b22a5c990d55229b8af4ed48",
    "invites": "e9d5a5b59a0f88e2a1c652629878e878c2e4caa206cbd7b6c689a6c42c7b9440",
    "rematch": "63c41a509ace8e0232bb859a8d4906f13c8bfd90bc504d1fa9702d6471486a4a",
    "houserules": "bfbd6a210c64ab9c2205263e29d74833fb2ff8301f6699935573e2ecf3763508",
    "newsreader": "bfbd6a210c64ab9c2205263e29d74833fb2ff8301f6699935573e2ecf3763508",
    "sun": "3261f5bde1f98ca570a988ae6865149d0020ff601098db9da2de9215cddc5908",
    "logoball": "763610fe93171a7a630f8c049b01324f092b19b73b654a411805a4121356d5bf",
    "turtle": "9ca6c6a7a73db44fedc70a4720d9610646db375b3cf2b826eaacbe68312032ec",
    "post": "851bca85e8ee4586c3f641c244ddf78b5ba8d4a89ecd6ccd56377103872be767",
    "deadball": "41d731d4c8c953931e498cd6b873568a27b3cb325c4f719147631b5e3c0d6bbf",
    "zero": "aed2411544f58452a436f31841632fa55cb66022a4cc2bea82bb078d4fca601d",
    "credits": "1d0fd30cb9f20c634b56d098b7835058498fbdea8ad347f6aee7169bae35ff88",
    "polyglot": "8aea22c3699f8a43fb1f0049d233b3ec102d93e185b5ba42dd5ddea3622e1598",
    "fish": "47d8a8e748ec0fe32a0fb72a9e7a4fbbd48045323c9865fc845eeaecc7354c31",
    "owl": "09c8c69e2fb885a6fb7ae7391258de8fae0e9700b7768222e5d280239efd9b4f",
    "time": "30c5b94de5d194f5aa7ccde168e86ca7bbd70f7d1a4eb98fdeaf1b5bde5b6add",
    "screensaver": "73c4fef6837404b707d6873f90ccc51ee553d1d1b974199aad91cab8c60e9e97",
    "unknown-achievement": "1ecd997834ae71c156576f701f239a37219c50db46ee9d109c138dfd3ae24dce"
  },
  "stat": {
    "net": "51f8965f23098b62bf8a3368d1936ce4a7e4fdb03ae6d225af54254fab057cd4",
    "ball": "94e1a5b5e5309ef2bea546a818d09ff506738e2c27abe9cf64769ea2d65d43b6",
    "shield": "4a02ddb32e24238afae0b186db316aadd9f05cfa4a20b12a1801df3fbeebadba",
    "glass": "83d39f4f7026b62dfa3e5ef976c03c028b1cc74784d99279f7032b9b622eeeac",
    "games": "2d63aafdde58ed15b25fe96170e2d066c822e5ac8efaf4dc7b7e5e2d567e6fc7",
    "wins": "3dd9dbe2df93a94f1fc97264fdc277a9126cc57a4d1a1556503ee3f084a59c76",
    "losses": "40e2e8ad5f2630afe40e9cb3a58821e2ffb75f766525dd70b2a2b828549628e7",
    "rate": "4b81cf71e6380d46056d0710d0b107ae07e2c440c98c396ec4d5c058b5bc877e",
    "streak": "cd1bc67a77647b4f00ce5d4215e22302fde707fa0cbb9a0283ce1f2ad198d2e9",
    "points": "7ebce643f6a6a89f2a4c7280633580ebf10d33a87bf8f3a56b2765c8305127eb",
    "touches": "94da365704da0c48cd446c7e474dca658d625f5602e73c987f59055f60d38d34",
    "smash": "f373c2f6f007c4db42a9a78fee11e750c908f9ba59861e7e488bdc3f081f2274",
    "fault": "bc9f21e812b20b4058c9ec05572534abc1b404d80890f672be48208b9d601204",
    "rally": "002b7a39ee7d76c005a850dd05d105e09cc3564cb5dab0c17f8701d1cfd721c8",
    "bot": "03f7d959b490802f7072cb5fe2f27d6d789eddd672ebeabecbb20e63a1562177",
    "bracket": "a06c952687937954d1e132f2cc146f019aee4a0d097e21beda2d116788ec0f2f",
    "clock": "ff54a75d50ee21c39d1fe4b82891d67c0c445917e0657370fe670107e9036793",
    "coin": "edf99548914cfaf6fedbe4ddd42d40b6041974855a32c4f20ed0762875dfe0b6"
  },
  "quest": {
    "matches": "9c20ea6ca610900a204a40af4b331174436d8012dd75f164b0b677e87f93f3fd",
    "points": "96c3dd6912e1acd69fa4e0099e3a7dddd106e4cfbacfe79b18ec0a4097273f4d",
    "touches": "456cc8d132c4d70cd8094665cc3c6f228724a3d953baa4e6814e53e5c2936cc7",
    "wins": "f249c379d980a1f52b36b74d64f59a332f8eaaff399dbed386d3f2523cf4c0a6",
    "sets": "d2bd6c64e3787f0a025cb17479225f42261ff9b5ad53f082664b027b8fbd6149",
    "smashes": "2f09f99c5011864810bc4741ac00498cb690458b11e1d3b61bd3bef4d6fed558",
    "dates": "2160bfb824d48a71f5d35c741a722f0aeaa7eed6887cd477170994beb75ccb55",
    "colors": "8c2229fc6dbce66150818c4c4ddb2091562fffc124f3a6e45aae2ac876fca1a0",
    "levels": "7c487070dbe8588c989296999682a814f1e9fdd8e8e50c3430a1300050bf2583",
    "fallback": "d43d859ad997eefaf2ad831827a35bbda45902e43ebd23753ac069c56f9c6acd",
    "QUEST_COIN": "54b913a731c7ea98a0426770a84b1fa5e35514dc0eae9e07c22d6c924a971062",
    "QUEST_CHECK": "39f89c6cf870609ae3b0ba6fc3bf8cf19abe478af39a51aa64875757cc65d1a4",
    "clock": "46194c19160d6105354106cf16e8f01e1e76c45e3d719b25f2be9deb2cbd2611",
    "hourglass": "f5839fbc597dc560c03f9159bacecd34a5e159bb10d09c67ad965261bc8a0984",
    "dots": "c3d36bc4fe8f317e5e8327da2938980e5681bf5d49950d42a238415ad92161c5"
  }
} as const;
const hash = (svg: string) => createHash('sha256').update(svg).digest('hex');
it('preserves every existing achievement, stat and quest wrapper byte for byte', () => {
  for (const [id, digest] of Object.entries(expected.achievement)) expect(hash(achievementGlyph(id)), id).toBe(digest);
  for (const [id, digest] of Object.entries(expected.stat)) expect(hash(statIcon(id as StatIconId)), id).toBe(digest);
  for (const [id, digest] of Object.entries(expected.quest)) {
    const svg = id === 'QUEST_COIN' ? QUEST_COIN : id === 'QUEST_CHECK' ? QUEST_CHECK
      : ['clock', 'hourglass', 'dots'].includes(id) ? questSavingMark(id as QuestSavingMark) : renderQuestIcon(id as QuestIconName);
    expect(hash(svg), id).toBe(digest);
  }
});

it('retains every approved contact-sheet drawing, including all vendored SVG bytes', async () => {
  const { readFileSync } = await import('node:fs');
  const approved = JSON.parse(readFileSync(new URL('./fixtures/approved-icon-glyphs.json', import.meta.url), 'utf8')) as Record<string, string>;
  const modules = import.meta.glob('../../../src/render/icons/*-registry.ts', { eager: true }) as Record<string, { glyphs?: readonly { id: string; svg?: string }[] }>;
  // Flags are files fetched when shown (#1878); their bytes are the upstream files themselves.
  const flagFile = (id: string) => readFileSync(new URL(`../../../src/render/icons/flags/${id.toLowerCase()}.svg`, import.meta.url), 'utf8');
  const actual: Record<string, string> = {};
  for (const [path, module] of Object.entries(modules)) {
    const group = path.split('/').at(-1)!.replace('-registry.ts', '');
    for (const glyph of module.glyphs ?? []) actual[`${group}:${glyph.id}`] = hash(group === 'flag' ? flagFile(glyph.id) : glyph.svg!);
  }
  expect(actual).toEqual(approved);
});
