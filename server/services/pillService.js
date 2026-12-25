/**
 * Pill Box Service — Generate nose/palate note pills with decoys for tastings.
 *
 * Shared by both WebSocket (group tasting) and REST (solo tasting) flows.
 * Pills are cached on the bottle object to prevent refresh-cheating.
 */

const { WRONG_NOTES, NEIGHBOURS, familiesIn, namedIn, outside } = require('./fairNotes');

// Emoji icons and descriptions for tasting note pills
const NOTE_META = {
  'caramel': { emoji: '🍮', desc: 'Rich, sweet, buttery burnt sugar' },
  'vanilla': { emoji: '🍦', desc: 'Sweet, creamy, warm extract note' },
  'cinnamon': { emoji: '🫚', desc: 'Warm, sweet bark spice' },
  'black pepper': { emoji: '🌶️', desc: 'Sharp, biting heat on the tongue' },
  'clove': { emoji: '🫚', desc: 'Intense warm spice, slightly numbing' },
  'nutmeg': { emoji: '🫚', desc: 'Warm, nutty, slightly sweet spice' },
  'oak': { emoji: '🪵', desc: 'Woody, dry, tannic — from barrel aging' },
  'honey': { emoji: '🍯', desc: 'Sweet, floral, golden nectar' },
  'maple syrup': { emoji: '🍁', desc: 'Rich, earthy sweetness' },
  'brown sugar': { emoji: '🟫', desc: 'Deep molasses-tinged sweetness' },
  'toffee': { emoji: '🍬', desc: 'Buttery, caramelized sugar candy' },
  'butterscotch': { emoji: '🍬', desc: 'Creamy, rich butter-and-sugar' },
  'cherry': { emoji: '🍒', desc: 'Sweet-tart stone fruit' },
  'apple': { emoji: '🍎', desc: 'Crisp, fresh fruit — green or red' },
  'pear': { emoji: '🍐', desc: 'Soft, sweet, juicy fruit' },
  'dried fruit': { emoji: '🍇', desc: 'Concentrated, sweet, raisin-like' },
  'raisin': { emoji: '🍇', desc: 'Sun-dried grape, deep sweetness' },
  'citrus zest': { emoji: '🍋', desc: 'Bright, tangy, aromatic peel oils' },
  'orange peel': { emoji: '🍊', desc: 'Bitter-sweet, aromatic citrus rind' },
  'dark chocolate': { emoji: '🍫', desc: 'Bitter, rich, cocoa-forward' },
  'cocoa': { emoji: '🍫', desc: 'Dry, roasted chocolate powder' },
  'leather': { emoji: '🪶', desc: 'Earthy, musky, aged tannin note' },
  'tobacco': { emoji: '🍂', desc: 'Dried leaf, sweet pipe tobacco aroma' },
  'smoke': { emoji: '💨', desc: 'Campfire, charred wood, ash' },
  'char': { emoji: '🔥', desc: 'Deep charcoal, blackened barrel interior' },
  'mint': { emoji: '🌿', desc: 'Cool, refreshing menthol note' },
  'herbal': { emoji: '🌿', desc: 'Green, leafy, garden-herb character' },
  'dill': { emoji: '🌿', desc: 'Fresh, grassy — classic young rye note' },
  'anise': { emoji: '⭐', desc: 'Sweet licorice, star anise warmth' },
  'licorice': { emoji: '⭐', desc: 'Dark, sweet, root-like flavor' },
  'baking spice': { emoji: '🧁', desc: 'Cinnamon-nutmeg-allspice blend' },
  'allspice': { emoji: '🫚', desc: 'Tastes like clove+cinnamon+nutmeg combined' },
  'ginger': { emoji: '🫚', desc: 'Spicy, zesty, warming root' },
  'floral': { emoji: '🌸', desc: 'Light, perfumy, flower petal notes' },
  'rose': { emoji: '🌹', desc: 'Fragrant, sweet flower petal' },
  'grass': { emoji: '🌾', desc: 'Fresh-cut, green, hay-like' },
  'grain': { emoji: '🌾', desc: 'Cereal, raw grain, bready' },
  'bread': { emoji: '🍞', desc: 'Yeasty, warm, baked dough' },
  'corn': { emoji: '🌽', desc: 'Sweet, starchy, cornbread-like' },
  'rye spice': { emoji: '🌶️', desc: 'Peppery bite unique to rye grain' },
  'white pepper': { emoji: '⚪', desc: 'Sharp but more delicate than black pepper' },
  'molasses': { emoji: '🫗', desc: 'Dark, thick, bittersweet sugar' },
  'walnut': { emoji: '🥜', desc: 'Slightly bitter, earthy nut' },
  'almond': { emoji: '🥜', desc: 'Sweet, marzipan-like nut' },
  'pecan': { emoji: '🥜', desc: 'Buttery, rich, toasted nut' },
  'coconut': { emoji: '🥥', desc: 'Tropical, creamy, sweet' },
  'banana': { emoji: '🍌', desc: 'Sweet, fruity ester note' },
  'tropical fruit': { emoji: '🥭', desc: 'Mango, pineapple, passion fruit' },
  'stone fruit': { emoji: '🍑', desc: 'Peach, apricot, plum family' },
  'peach': { emoji: '🍑', desc: 'Sweet, juicy, fuzzy stone fruit' },
  'apricot': { emoji: '🍑', desc: 'Tangy-sweet, delicate stone fruit' },
  'plum': { emoji: '🫐', desc: 'Rich, dark, sweet-tart fruit' },
  'fig': { emoji: '🫐', desc: 'Dense, jammy, honey-sweet fruit' },
  'date': { emoji: '🫐', desc: 'Very sweet, chewy, caramel-like dried fruit' },
  'sage': { emoji: '🌿', desc: 'Earthy, slightly peppery herb with musky aroma' },
  'eucalyptus': { emoji: '🌿', desc: 'Menthol-forward, medicinal cooling sensation' },
  'cedar': { emoji: '🪵', desc: 'Aromatic wood, pencil shavings, dry' },
  'coffee': { emoji: '☕', desc: 'Roasted, bitter, dark-brewed' },
  'black tea': { emoji: '🍵', desc: 'Dry, brisk, brewed leaves' },
  'pine': { emoji: '🌲', desc: 'Resin, evergreen needles' },
  'grape': { emoji: '🍇', desc: 'Juicy, sweet, purple fruit' },
  'sea salt': { emoji: '🧂', desc: 'Briny, savory, mineral' },
  'root beer': { emoji: '🍺', desc: 'Sassafras, sweet root soda' },
  'strawberry': { emoji: '🍓', desc: 'Bright, sweet red berry' },
  'peanut': { emoji: '🥜', desc: 'Roasted, earthy, savory nut' },
  'sandalwood': { emoji: '🪵', desc: 'Soft, creamy, exotic woodiness' },
};


function getNoteMeta(text) {
  const key = text.toLowerCase();
  return NOTE_META[key] || { emoji: '👃', desc: '' };
}

function shuffleArray(arr) {
  const shuffled = [...arr];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

/**
 * Mix real community notes with wrong notes.
 * Returns { pills: [...], realCount: N }
 * Pills contain { text, emoji, desc } — isDecoy is NOT included!
 */
const ALL_POSSIBLE_NOTES = [
    'caramel', 'vanilla', 'cinnamon', 'black pepper', 'clove', 'nutmeg',
    'oak', 'honey', 'maple syrup', 'brown sugar', 'toffee', 'butterscotch',
    'cherry', 'apple', 'pear', 'dried fruit', 'raisin', 'citrus zest',
    'orange peel', 'dark chocolate', 'cocoa', 'leather', 'tobacco', 'smoke',
    'char', 'mint', 'herbal', 'dill', 'anise', 'licorice',
    'baking spice', 'allspice', 'ginger', 'floral', 'rose', 'grass',
    'grain', 'bread', 'corn', 'rye spice', 'white pepper', 'molasses',
    'walnut', 'almond', 'pecan', 'coconut', 'banana', 'tropical fruit',
    'stone fruit', 'peach', 'apricot', 'plum', 'fig', 'date',
    'sage', 'eucalyptus', 'cedar', 'sandalwood',
    'coffee', 'black tea', 'grape', 'pine', 'sea salt',
    'root beer', 'strawberry', 'peanut',
];

// Every pill box shows the bottle's real notes plus up to this many wrong ones
// (Kevin, Oct 2026: "+5 on whatever the real count is", so 10-11 in most cases).
const DECOY_COUNT = 5;

function titleCase(text) {
  return String(text).trim().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

/**
 * Pick this many wrong notes for a bottle under the rule in fairNotes.js, one
 * per flavour family. If a bottle has too few fair ones, the box simply gets
 * fewer wrong notes: a short box is fairer than an arguable one.
 */
function pickWrongNotes(product, count = DECOY_COUNT) {
  const c = (product && product.community) || {};
  const published = outside[product && product.handle] || {};
  const prose = [c.noseProse, c.palateProse, c.finishProse].join(' ');

  const own = new Set([...(c.noseNotes || []), ...(c.palateNotes || [])].flatMap(familiesIn));
  const mentioned = new Set([...(c.reviewFamilies || familiesIn(prose)), ...(published.families || [])]);
  const named = new Set([...(c.reviewNamed || namedIn(prose)), ...(published.named || [])]);
  const doubtful = new Set([
    ...(c.reviewHints || []),
    ...[...own, ...mentioned].flatMap((f) => NEIGHBOURS[f] || []),
  ]);

  // 0: no source mentions the family. 1: a source hints at it, or mentions a
  // neighbouring family. 2: the family is mentioned, but never this note.
  const rank = (f) => (mentioned.has(f) ? 2 : doubtful.has(f) ? 1 : 0);
  return shuffleArray(Object.keys(WRONG_NOTES))
    .filter((f) => !own.has(f))
    .map((f) => ({ rank: rank(f), notes: WRONG_NOTES[f].filter((n) => !named.has(n)) }))
    .filter((f) => f.notes.length)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, count)
    .map((f) => shuffleArray(f.notes)[0]);
}

/**
 * The bottle's real community notes (exact Shopify metafield names) mixed
 * with wrong notes, shuffled. All pills look the same: nothing marks which
 * are real until the taster submits.
 */
function buildPillBoxNotes(realNotes, product) {
  const real = [...new Set((realNotes || []).map(titleCase))];
  const pill = (text) => ({ text, emoji: getNoteMeta(text).emoji, desc: getNoteMeta(text).desc });
  return { pills: shuffleArray([...real, ...pickWrongNotes(product)].map(pill)), realCount: real.length };
}

/**
 * Notes a taster can add themselves ("+ Add note"): the catalogue minus the
 * pills already on screen. Every real note is always among the visible
 * pills, so this list never leaks an answer. Added notes are saved and go in
 * the taster's review but are never scored.
 */
function buildExtraOptions(pills) {
  const shown = new Set((pills || []).map((p) => p.text.toLowerCase()));
  return ALL_POSSIBLE_NOTES
    .filter((n) => !shown.has(n))
    .map(titleCase)
    .sort()
    .map((text) => ({ text, emoji: getNoteMeta(text).emoji, desc: getNoteMeta(text).desc }));
}

/**
 * Ensure a bottle has its pill boxes (nose + palate), generated once per
 * bottle and cached, so a taster who leaves and comes back sees the same
 * pills. Real notes come only from the product's metafields
 * (profile_nose_notes / profile_flavor_notes), never guessed from prose.
 */
function ensureBottlePills(bottle) {
  if (bottle._cachedPills && bottle._cachedPills.v === 2) return;
  const c = (bottle.product && bottle.product.community) || {};
  const nose = buildPillBoxNotes(c.noseFromMetafield ? c.noseNotes : [], bottle.product);
  const palate = buildPillBoxNotes(c.palateFromMetafield ? c.palateNotes : [], bottle.product);
  bottle._cachedPills = {
    v: 2,
    noseNotePills: nose.pills,
    palateNotePills: palate.pills,
    // "Community notes: N top flavors" and the pick limit for each box
    noseCommunityCount: nose.realCount,
    palateCommunityCount: palate.realCount,
    noseExtraOptions: buildExtraOptions(nose.pills),
    palateExtraOptions: buildExtraOptions(palate.pills),
  };
}

module.exports = {
  buildPillBoxNotes,
  buildExtraOptions,
  ensureBottlePills,
  getNoteMeta,
  shuffleArray,
  NOTE_META,
  pickWrongNotes,
};
