/**
 * Fair wrong notes for the nose and palate boxes.
 *
 * Rule (Kevin, Dec 2026): a wrong note must be clearly wrong for the bottle.
 * Notes are grouped into flavour families. Three sources say what is in it:
 *   - its own community notes, nose and palate together
 *   - its RyeCentral review (read from the live review text, so new bottles
 *     and edited reviews are covered without a code change)
 *   - published reviews and distillery notes (server/data/outside-notes.json)
 * Always: no wrong note shares a family with one of the bottle's own notes, no
 * source names the wrong note, and no two in a box share a family. First
 * choice is a family no source mentions at all. Heavily reviewed bottles run
 * out of those, and only then is a note used whose family got a mention.
 */

const outside = require('../data/outside-notes.json');

// Words that show a family is present in a piece of tasting text.
const FAMILIES = {
  sweet: /caramel|toffee|butterscotch|brown sugar|burnt sugar|cane sugar|maple|molasses|honey|agave|marshmallow|sweet|syrup|candy|candied|sugar|treacle|praline|nougat|fudge|cr[eè]me br[uû]l[eé]e|custard|bubble ?gum|cotton candy|cola/,
  vanilla: /vanill|marshmallow|custard|cr[eè]me br[uû]l[eé]e|cream soda|ice cream/,
  citrus: /citrus|orange|lemon|lime\b|limes\b|grapefruit|tangerine|clementine|mandarin|bergamot|marmalade|\bzest\b/,
  'warm spice': /cinnamon|clove|nutmeg|allspice|cardamom|ginger|baking spice|baking-spice|warm spice|mulling|mulled|pumpkin|holiday spice|christmas|red ?hots|big red|spice cake|mace\b|cassia/,
  pepper: /pepper(?!mint)|rye spice|rye-spice|spicy|chil[il]i?\b|jalape|capsicum/,
  oak: /\boak|\bwood|cedar|sandalwood|barrel char|charred|\bchar\b|tannin|tannic|sawdust|lumber/,
  smoke: /smok|campfire|charcoal|\bash\b|ashy|\bashes\b|incense|\bpeat|\bbbq|barbe[cq]ue|charred|\bchar\b|\btar\b/,
  chocolate: /choco|cocoa|cacao|mocha|fudge|brownie|tootsie/,
  coffee: /coffee|espresso|mocha|latte\b|cappuccino|roasted beans/,
  tea: /\bteas?\b|chai\b|earl gr[ae]y|tannic tea|chamomile/,
  green: /\bmint|peppermint|spearmint|menthol|eucalypt|herb|\bdill\b|grass|\bhay\b|\bpine\b|piney|juniper|\bsage\b|thyme|rosemary|basil(?! hayden)|oregano|botanical|vegetal|parsley|cilantro|coriander|tarragon|evergreen|pickle|caraway|\bfennel|tea leaves|wintergreen/,
  anise: /anise|licori[cs]e|liquorice|root ?beer|sarsaparilla|sassafras|fennel|absinthe|star anise|birch beer/,
  'dark fruit': /dark fruit|dried fruit|dark, dried fruit|raisin|\bfigs?\b|\bfiggy|\bdates\b|\bplums?\b|prune|\bgrapes?\b|\bport\b|\bsherr|vermouth|\bwine|winey|currant|fruit ?cake|sultana|black fruit|\bjam\b|jammy|stewed fruit/,
  berry: /berr(?:y|ies)|cherr|cassis|maraschino|cranberr|red fruit|pomegranate|\bjam\b|jammy/,
  'orchard fruit': /apple(?!wood)|\bpears?\b|orchard|cider|quince/,
  'stone fruit': /stone ?fruit|peach|apricot|nectarine|\bplums?\b/,
  tropical: /tropical|banana|pineapple|mango|papaya|passion ?fruit|guava|melon|kiwi|lychee|plantain/,
  coconut: /coconut/,
  grain: /grain|cereal|bread|\bcorn|biscuit|\bmalt|dough|toast|cracker|\boats?\b|oatmeal|barley|wheat|granola|pastry|pie crust|graham|yeast|cookie|pumpernickel|\bcake/,
  nut: /\bnut(?:s|ty)?\b|nuttiness|almond|walnut|pecan|hazelnut|peanut|cashew|marzipan|amaretto|pistachio|praline|chestnut|macadamia/,
  floral: /floral|flower|\brose\b|\broses\b|rosewater|violet|lavender|honeysuckle|perfum|potpourri|blossom|saffron|jasmine|lilac|hibiscus|elderflower|chamomile/,
  tobacco: /tobacco|leather|cigar|\bpipe\b/,
  earth: /earth|mushroom|\bmusty\b|\bmusk|forest floor|\bsoil\b|\bmoss|\bdusty|dunnage/,
  salt: /\bsalt|saline|briny|\bbrine|maritime|sea ?air|savou?ry|umami|mineral/,
};

// General words that hint at several families without naming one. They push a
// wrong note to the back of the queue instead of ruling it out.
const HINTS = [
  [/fruit(?!\s*(?:cake|\d))/, ['dark fruit', 'berry', 'orchard fruit', 'stone fruit', 'tropical']],
  [/roast/, ['coffee', 'nut', 'chocolate']],
  [/barrel|aged wood/, ['oak', 'coconut']],
];

// Families close enough to be argued over: a cherry bottle never gets Grape.
const NEIGHBOURS = {
  'dark fruit': ['berry'],
  berry: ['dark fruit'],
  'orchard fruit': ['stone fruit'],
  'stone fruit': ['orchard fruit', 'dark fruit'],
  tropical: ['coconut'],
  coconut: ['tropical'],
  chocolate: ['coffee'],
  coffee: ['chocolate'],
  smoke: ['oak'],
};

// The notes a wrong pill can show, by family. Each has its own icon in
// NoteIcons.js: a wrong note with the plain fallback drop would give itself away.
const WRONG_NOTES = {
  sweet: ['Honey', 'Molasses', 'Maple Syrup'],
  vanilla: ['Vanilla'],
  citrus: ['Orange Peel', 'Citrus Zest'],
  'warm spice': ['Ginger', 'Clove'],
  pepper: ['White Pepper'],
  oak: ['Cedar', 'Sandalwood'],
  smoke: ['Smoke'],
  chocolate: ['Dark Chocolate', 'Cocoa'],
  coffee: ['Coffee'],
  tea: ['Black Tea'],
  green: ['Dill', 'Grass', 'Eucalyptus', 'Mint', 'Pine', 'Sage'],
  anise: ['Anise', 'Licorice', 'Root Beer'],
  'dark fruit': ['Grape', 'Fig', 'Raisin'],
  berry: ['Cherry', 'Strawberry'],
  'orchard fruit': ['Apple', 'Pear'],
  'stone fruit': ['Peach', 'Apricot', 'Plum'],
  tropical: ['Banana', 'Tropical Fruit'],
  coconut: ['Coconut'],
  grain: ['Corn', 'Bread'],
  nut: ['Almond', 'Walnut', 'Pecan', 'Peanut'],
  floral: ['Rose'],
  tobacco: ['Tobacco', 'Leather'],
  salt: ['Sea Salt'],
};

// Words that name a wrong note itself, where they are wider than its own name.
const NOTE_WORDS = {
  'Citrus Zest': /zest|citrus|lemon|lime\b|orange/,
  'Orange Peel': /orange|citrus|zest|tangerine|marmalade/,
  'White Pepper': /pepper(?!mint)/,
  'Dark Chocolate': /choco|cocoa|cacao/,
  Cocoa: /choco|cocoa|cacao/,
  Coffee: /coffee|espresso|mocha/,
  'Black Tea': /\bteas?\b/,
  Smoke: /smok|campfire|\bash\b/,
  Mint: /\bmint|spearmint|peppermint|menthol|wintergreen/,
  Grass: /grass|\bhay\b/,
  Dill: /\bdill|pickle/,
  Eucalyptus: /eucalypt|menthol/,
  Pine: /\bpine\b|piney|juniper|evergreen/,
  Anise: /anise|licori|liquorice|fennel/,
  Licorice: /licori|liquorice|anise|root ?beer/,
  Fig: /\bfigs?\b|\bfiggy|dried fruit|dark fruit/,
  Raisin: /raisin|dried fruit|dark fruit|fruit ?cake/,
  Grape: /grape(?!fruit)|\bport\b|\bwine|raisin/,
  Cherry: /cherr|red fruit/,
  Peach: /peach|stone ?fruit/,
  Apricot: /apricot|stone ?fruit/,
  Banana: /banana|tropical/,
  'Tropical Fruit': /tropical|pineapple|mango|papaya|passion ?fruit|guava|banana/,
  Rose: /\broses?\b|rosewater|floral|flower/,
  Almond: /almond|marzipan|amaretto|\bnut(?:s|ty)?\b/,
  Walnut: /walnut|\bnut(?:s|ty)?\b/,
  Sage: /\bsage\b|\bherb/,
  'Root Beer': /root ?beer|sassafras|sarsaparilla|birch beer|licori|anise/,
  Strawberry: /strawberr|\bberry|\bberries|red fruit/,
  Plum: /\bplum|prune|stone ?fruit|dark fruit/,
  Pecan: /pecan|praline|\bnut(?:s|ty)?\b/,
  Peanut: /peanut|\bnut(?:s|ty)?\b/,
  Bread: /bread|dough|toast|pumpernickel/,
  Corn: /\bcorn/,
  Cedar: /cedar|\bwood/,
  Sandalwood: /sandalwood|\bwood/,
  Clove: /clove|baking spice|allspice/,
  'Maple Syrup': /maple|syrup/,
  Pear: /\bpears?\b|orchard/,
  Apple: /apple(?!wood)|orchard|cider/,
  'Sea Salt': /\bsalt|saline|\bbrin(?:e|y)|maritime/,
};

const ALL_WRONG = Object.values(WRONG_NOTES).flat();

/** Wrong notes that a piece of tasting text names outright. */
function namedIn(text) {
  const t = lower(text);
  return ALL_WRONG.filter((n) => (NOTE_WORDS[n] || new RegExp(`\\b${n.toLowerCase()}`)).test(t));
}

// Names that read like flavours but are not.
const NOT_FLAVOURS = /four roses|coffee ?(?:house|shop)s?|port charlotte|wood(?:inville|ford)|cherry ?wood smoked/g;
const lower = (text) => String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(NOT_FLAVOURS, ' ');

function familiesIn(text) {
  const t = lower(text);
  return Object.keys(FAMILIES).filter((f) => FAMILIES[f].test(t));
}

function hintsIn(text) {
  const t = lower(text);
  return [...new Set(HINTS.filter(([re]) => re.test(t)).flatMap(([, fams]) => fams))];
}

module.exports = { FAMILIES, NEIGHBOURS, WRONG_NOTES, familiesIn, hintsIn, namedIn, outside };
