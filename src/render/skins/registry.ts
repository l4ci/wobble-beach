import { santahat } from './parts/santahat';
import { santabeard } from './parts/santabeard';
import { santaoutfit } from './parts/santaoutfit';
import { elfhat } from './parts/elfhat';
import { elfoutfit } from './parts/elfoutfit';
import { antlers } from './parts/antlers';
import { carrotnose } from './parts/carrotnose';
import { ITEMS, normSkinRef } from '../../data/items';
import { defaultSkinRef } from '../../config/skin';
import type { SkinRef } from '../../config/types';
import { HEAD_SHAPES } from './head-shapes';
import { EYE_STYLES } from './eyes';
import { bikehelmet } from './parts/bikehelmet';
import { cap } from './parts/cap';
import { crown } from './parts/crown';
import { goldchain } from './parts/goldchain';
import { bun, curls, longhair, mohawk, pompadour, shorthair, sidepart } from './parts/hair';
import { headband } from './parts/headband';
import { lei } from './parts/lei';
import { leatherbelt } from './parts/leatherbelt';
import { biggrin } from './parts/biggrin';
import { lipstick } from './parts/lipstick';
import { chevron, fumanchu, handlebar, pencil, walrus } from './parts/mustache';
import { napoleon } from './parts/napoleon';
import { pirate } from './parts/pirate';
import { piratebelt } from './parts/piratebelt';
import { soldierhelmet } from './parts/soldierhelmet';
import { sunglasses } from './parts/sunglasses';
import { nerdglasses } from './parts/nerdglasses';
import { monocle } from './parts/monocle';
import { divingmask } from './parts/divingmask';
import { heartglasses } from './parts/heartglasses';
import { starglasses } from './parts/starglasses';
import { glasses3d } from './parts/glasses3d';
import { skigoggles } from './parts/skigoggles';
import { tutu } from './parts/tutu';
import { overalls } from './parts/overalls';
import { spacesuit } from './parts/spacesuit';
import { jumpsuit } from './parts/jumpsuit';
import { vampirecape } from './parts/vampirecape';
import { swimring } from './parts/swimring';
import { stripedswimsuit } from './parts/stripedswimsuit';
import { hawaiishirt } from './parts/hawaiishirt';
import { lifevest } from './parts/lifevest';
import { herocape } from './parts/herocape';
import { wizard } from './parts/wizard';
import { scarf } from './parts/scarf';
import { bandana } from './parts/bandana';
import { tongue } from './parts/tongue';
import { lollipop } from './parts/lollipop';
import { fangs } from './parts/fangs';
import { whistle } from './parts/whistle';
import { bowtie } from './parts/bowtie';
import { goldmedal } from './parts/goldmedal';
import { tophat } from './parts/tophat';
import { blacksuit } from './parts/blacksuit';
import { pipe } from './parts/pipe';
import { knighthelmet } from './parts/knighthelmet';
import { knightarmor } from './parts/knightarmor';
import { robinhoodhat } from './parts/robinhoodhat';
import { robinhoodtunic } from './parts/robinhoodtunic';
import { cowboyhat } from './parts/cowboyhat';
import { cowboyvest } from './parts/cowboyvest';
import { vikinghelmet } from './parts/vikinghelmet';
import { furvest } from './parts/furvest';
import { divinghelmet } from './parts/divinghelmet';
import { divingsuit } from './parts/divingsuit';
import { chefhat } from './parts/chefhat';
import { apron } from './parts/apron';
import { lifeguardswimsuit } from './parts/lifeguardswimsuit';
import { ninjasuit } from './parts/ninjasuit';
import { deerstalker } from './parts/deerstalker';
import { checkedcoat } from './parts/checkedcoat';
import { nemes } from './parts/nemes';
import { goldcollar } from './parts/goldcollar';
import { firehelmet } from './parts/firehelmet';
import { firejacket } from './parts/firejacket';
import { headmirror } from './parts/headmirror';
import { whitecoat } from './parts/whitecoat';
import { stethoscope } from './parts/stethoscope';
import { kabuto } from './parts/kabuto';
import { samuraiarmor } from './parts/samuraiarmor';
import { mummywrap } from './parts/mummywrap';
import { mummybody } from './parts/mummybody';
import { aviatorcap } from './parts/aviatorcap';
import { whitescarf } from './parts/whitescarf';
import { laurelwreath } from './parts/laurelwreath';
import { toga } from './parts/toga';
import { beeantennae } from './parts/beeantennae';
import { beebody } from './parts/beebody';
import { sharkbody } from './parts/sharkbody';
import { frogbody } from './parts/frogbody';
import { pandabody } from './parts/pandabody';
import { catbody } from './parts/catbody';
import { chickenbody } from './parts/chickenbody';
import { crabbody } from './parts/crabbody';
import { octopusbody } from './parts/octopusbody';
import { giraffebody } from './parts/giraffebody';
import { lionbody } from './parts/lionbody';
import { sharkhood } from './parts/sharkhood';
import { bucketspadebelt } from './parts/bucketspadebelt';
import { sandcastlehat } from './parts/sandcastlehat';
import { sombrero } from './parts/sombrero';
import { bobblebeanie } from './parts/bobblebeanie';
import { partyhat } from './parts/partyhat';
import { propellercap } from './parts/propellercap';
import { pineapplehat } from './parts/pineapplehat';
import { beret } from './parts/beret';
import { gradcap } from './parts/gradcap';
import { visor } from './parts/visor';
import { halo } from './parts/halo';
import { devilhorns } from './parts/devilhorns';
import { flowercrown } from './parts/flowercrown';
import { froghood } from './parts/froghood';
import { catears } from './parts/catears';
import { pandahood } from './parts/pandahood';
import { chickencomb } from './parts/chickencomb';
import { octopushat } from './parts/octopushat';
import { crabclawhat } from './parts/crabclawhat';
import { giraffehorns } from './parts/giraffehorns';
import { showercap } from './parts/showercap';
import { plungerhat } from './parts/plungerhat';
import { afro } from './parts/afro';
import { pigtails } from './parts/pigtails';
import { mullet } from './parts/mullet';
import { dreadlocks } from './parts/dreadlocks';
import { ponytail } from './parts/ponytail';
import { combover } from './parts/combover';
import { lionmane } from './parts/lionmane';
import { spikyhair } from './parts/spikyhair';
import { surferhair } from './parts/surferhair';
import { eyepatch } from './parts/eyepatch';
import { noseglasses } from './parts/noseglasses';
import { clownnose } from './parts/clownnose';
import { plaster } from './parts/plaster';
import { freckles } from './parts/freckles';
import { snorkel } from './parts/snorkel';
import { camera } from './parts/camera';
import { necktie } from './parts/necktie';
import { shellnecklace } from './parts/shellnecklace';
import { superherosuit } from './parts/superherosuit';
import { tracksuit } from './parts/tracksuit';
import { wetsuit } from './parts/wetsuit';
import { boardshorts } from './parts/boardshorts';
import { tailcoat } from './parts/tailcoat';
import { volleyballjersey } from './parts/volleyballjersey';
import { glittertophat } from './parts/glittertophat';
import { heartantennae } from './parts/heartantennae';
import { leprechaunhat } from './parts/leprechaunhat';
import { leprechaunsuit } from './parts/leprechaunsuit';
import { shamrockheadband } from './parts/shamrockheadband';
import { bunnyears } from './parts/bunnyears';
import { eastereggcostume } from './parts/eastereggcostume';
import { chickeggshellhat } from './parts/chickeggshellhat';
import { bunnynose } from './parts/bunnynose';
import { strawsunhat } from './parts/strawsunhat';
import { sunflowerhat } from './parts/sunflowerhat';
import { pumpkinhead } from './parts/pumpkinhead';
import { witchhat } from './parts/witchhat';
import { ghostsheet } from './parts/ghostsheet';
import { neckbolts } from './parts/neckbolts';
import { batwings } from './parts/batwings';
import { treestar } from './parts/treestar';
import { christmassweater } from './parts/christmassweater';
import { earmuffs } from './parts/earmuffs';
import { skisuit } from './parts/skisuit';
import { penguincostume } from './parts/penguincostume';
import { seagullhood } from './parts/seagullhood';
import { seagullbody } from './parts/seagullbody';
import { sellerhat } from './parts/sellerhat';
import { stripedapron } from './parts/stripedapron';
import { icecreamcone } from './parts/icecreamcone';
import type { EyeStyle, PartFrame, Skin, SkinPart } from './types';

/** Teile-Katalog nach id. */
export const PARTS: Record<string, SkinPart> = {
  santahat, santabeard, santaoutfit, elfhat, elfoutfit, antlers, carrotnose,
  sunglasses, cap, headband, lei, napoleon, crown, pirate, bikehelmet, soldierhelmet, wizard,
  piratebelt, leatherbelt, goldchain, vampirecape, overalls, tutu, spacesuit, jumpsuit,
  swimring, stripedswimsuit, hawaiishirt, lifevest, herocape,
  shorthair, sidepart, curls, mohawk, longhair, bun,
  pompadour,
  walrus, handlebar, pencil, chevron, fumanchu,
  scarf, bandana,
  nerdglasses, monocle, divingmask, heartglasses, starglasses, glasses3d, skigoggles,
  lipstick, biggrin, tongue, lollipop, fangs,
  whistle, bowtie, goldmedal,
  tophat,
  blacksuit,
  pipe,
  knighthelmet,
  knightarmor,
  robinhoodhat,
  robinhoodtunic,
  cowboyhat,
  cowboyvest,
  vikinghelmet,
  furvest,
  divinghelmet,
  divingsuit,
  chefhat,
  apron,
  sellerhat,
  stripedapron,
  icecreamcone,
  lifeguardswimsuit,
  ninjasuit,
  deerstalker,
  checkedcoat,
  nemes,
  goldcollar,
  firehelmet,
  firejacket,
  headmirror,
  whitecoat,
  stethoscope,
  kabuto,
  samuraiarmor,
  mummywrap,
  mummybody,
  aviatorcap,
  whitescarf,
  laurelwreath,
  toga,
  beeantennae,
  beebody,
  sharkhood,
  sharkbody,
  sandcastlehat,
  bucketspadebelt,
  frogbody,
  pandabody,
  catbody,
  chickenbody,
  crabbody,
  octopusbody,
  giraffebody,
  lionbody,
  sombrero,
  bobblebeanie,
  partyhat,
  propellercap,
  pineapplehat,
  beret,
  gradcap,
  visor,
  halo,
  devilhorns,
  flowercrown,
  froghood,
  catears,
  pandahood,
  chickencomb,
  octopushat,
  crabclawhat,
  giraffehorns,
  showercap,
  plungerhat,
  afro,
  pigtails,
  mullet,
  dreadlocks,
  ponytail,
  combover,
  lionmane,
  spikyhair,
  surferhair,
  eyepatch,
  noseglasses,
  clownnose,
  plaster,
  freckles,
  snorkel,
  camera,
  necktie,
  shellnecklace,
  superherosuit,
  tracksuit,
  wetsuit,
  boardshorts,
  tailcoat,
  volleyballjersey,
  glittertophat,
  heartantennae,
  leprechaunhat,
  leprechaunsuit,
  shamrockheadband,
  bunnyears,
  eastereggcostume,
  chickeggshellhat,
  bunnynose,
  strawsunhat,
  sunflowerhat,
  pumpkinhead,
  witchhat,
  ghostsheet,
  neckbolts,
  batwings,
  treestar,
  christmassweater,
  earmuffs,
  skisuit,
  penguincostume,
  seagullhood,
  seagullbody,
};

export const DEFAULT_SKIN_REF: SkinRef = defaultSkinRef();

/** Je Teil-Item ein vorberechnetes Teil mit Variantenfarbe; Standard-Items teilen das Basisteil. */
const ITEM_PARTS: Record<string, SkinPart> = Object.fromEntries(
  ITEMS.filter((i) => i.slot !== 'headShape' && i.slot !== 'eyes').map((i) => [
    i.id,
    i.tint ? { ...PARTS[i.part], tint: i.tint,
      draw: (ctx, f) => PARTS[i.part].draw(ctx, { ...f, tint: i.tint }),
      ...(PARTS[i.part].drawBehind ? { drawBehind: (ctx: CanvasRenderingContext2D, f: PartFrame) => PARTS[i.part].drawBehind!(ctx, { ...f, tint: i.tint }) } : {}),
    } as SkinPart : PARTS[i.part],
  ]),
);

/** Base colour of a part or eye style for its untinted swatch dot; undefined for an unknown id. */
export function partSwatch(part: string): string | undefined {
  return (PARTS[part] as SkinPart | undefined)?.swatch ?? (EYE_STYLES[part] as EyeStyle | undefined)?.swatch;
}

/** Overlay-Teil eines Items (mit Variantenfarbe); Kopfformen, Augen und unbekannte IDs haben keins. */
export function partForItem(id: string): SkinPart | undefined { return ITEM_PARTS[id]; }

const ITEM_EYES: Record<string, EyeStyle> = Object.fromEntries(
  ITEMS.filter(i => i.slot === 'eyes').map(i => [i.id, { ...EYE_STYLES[i.part], tint: i.tint }]),
);

/** Augen-Item → Augenbeschreibung; kein Overlay-Teil. */
export function eyesForItem(id: string): EyeStyle | undefined { return ITEM_EYES[id]; }

const RESOLVED = new WeakMap<SkinRef, { id: string; parts: readonly string[]; skin: Skin }>();

/** Gespeicherte Auswahl (Item-IDs) → zeichenbarer Skin. Gültigkeit entscheidet `normSkinRef` (Katalog, höchstens ein Augen-Item); jedes Katalog-Item hat eine Zeichnung (items.test.ts).
 *  Je `SkinRef`-Objekt gemerkt: derselbe Verweis liefert dasselbe Skin-Objekt (nicht verändern). Wird ein Verweis an Ort und Stelle geändert, rechnet der Aufruf neu. */
export function resolveSkin(ref: SkinRef): Skin {
  const hit = RESOLVED.get(ref);
  if (hit && hit.id === ref.id && hit.parts.length === ref.parts.length && hit.parts.every((p, i) => p === ref.parts[i])) return hit.skin;
  const { id, parts } = normSkinRef(ref);
  const skinParts = parts.filter(p => !ITEM_EYES[p]).map(p => ITEM_PARTS[p]);
  const headShape = skinParts.find(p => p.headShape)?.headShape ?? HEAD_SHAPES[id];
  const eyes = parts.find(p => ITEM_EYES[p]); // normSkinRef lässt höchstens ein Augen-Item zu
  const skin: Skin = { id: headShape.id, headShape, parts: skinParts,
    ...(eyes ? { eyes: ITEM_EYES[eyes] } : {}) };
  RESOLVED.set(ref, { id: ref.id, parts: [...ref.parts], skin });
  return skin;
}
