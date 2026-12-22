/**
 * Review policy — rules every public Judge.me review from the tasting app
 * must follow (Dec 2026):
 *
 *  - Reviewer name is always "First L." built from a real first and last name.
 *    Never an email, username or email prefix.
 *  - Staff and shared RyeCentral accounts can't post public product reviews.
 *  - The guest's own notes are required (2+ sentences, 80+ characters) and are
 *    posted exactly as typed. Nothing in this app generates or rewrites them.
 *  - Disclosure lines say only what is true for that event.
 *  - Note pills come from one fixed list, the same for every bottle.
 */

// ── Reviewer name ────────────────────────────────────────────────

const NAME_PART = /^[\p{L}][\p{L}'’ -]*$/u;

function cleanNamePart(s) {
  return (typeof s === 'string' ? s : '').replace(/\s+/g, ' ').trim();
}

function capitalise(s) {
  // Leave names the guest already capitalised alone ("McKenzie", "de la Cruz")
  if (s !== s.toLowerCase()) return s;
  return s.replace(/(^|[\s'’-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());
}

/**
 * Check a first + last name. Returns { ok: true, first, last, display } or
 * { ok: false, error }.
 */
function validateReviewerName(first, last) {
  const f = cleanNamePart(first);
  const l = cleanNamePart(last);
  if (!f || !l) return { ok: false, error: 'Please enter your first and last name.' };
  if (f.length > 30 || l.length > 40) return { ok: false, error: 'Please use a shorter name.' };
  if (!NAME_PART.test(f) || !NAME_PART.test(l)) {
    return { ok: false, error: 'Please use your real first and last name (letters only, no email or username).' };
  }
  const first_ = capitalise(f);
  const lastInitial = capitalise(l).charAt(0).toUpperCase();
  return { ok: true, first: first_, last: capitalise(l), display: `${first_} ${lastInitial}.` };
}

/**
 * Is this already a "First L." display name? Used for names stored at join.
 */
function isDisplayName(name) {
  return typeof name === 'string' && /^[\p{L}][\p{L}'’ -]{0,29} \p{Lu}\.$/u.test(name.trim());
}

// ── Staff / shared accounts ──────────────────────────────────────

// Shared mailbox names. Any address at a RyeCentral domain is blocked too.
const STAFF_LOCAL_PARTS = new Set([
  'support', 'mixologist', 'mixologists', 'editor', 'editors', 'admin', 'info',
  'hello', 'tasting', 'team', 'orders', 'sales', 'partners', 'sponsors',
  'noreply', 'no-reply', 'ryecentral',
]);

function extraStaffEmails() {
  return new Set(
    (process.env.STAFF_REVIEW_BLOCKLIST || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

function isStaffEmail(email) {
  const e = (email || '').toLowerCase().trim();
  const at = e.lastIndexOf('@');
  if (at < 1) return false;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  if (domain === 'ryecentral.com' || domain.endsWith('.ryecentral.com')) return true;
  if (STAFF_LOCAL_PARTS.has(local) && /ryecentral/.test(domain)) return true;
  return extraStaffEmails().has(e);
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

// ── Guest notes ──────────────────────────────────────────────────

const NOTES_MIN_CHARS = 80;
const NOTES_MIN_SENTENCES = 2;
const NOTES_PROMPT =
  "Write it like you're texting a friend: 1) What hit you first? 2) How did it change, with water or as it sat? " +
  "3) Who's it for: would you buy it, sip or mix, and what does it remind you of?";

function countSentences(text) {
  // Split on sentence ends, line breaks and numbered answers ("1)", "2.")
  return (text || '')
    .split(/[.!?…]+|\n+|\s\d\)\s?/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).filter(Boolean).length >= 2).length;
}

function validateNotes(text) {
  const t = (text || '').trim();
  if (t.length < NOTES_MIN_CHARS || countSentences(t) < NOTES_MIN_SENTENCES) {
    return {
      ok: false,
      error: `Your notes need at least ${NOTES_MIN_SENTENCES} sentences and ${NOTES_MIN_CHARS} characters, in your own words.`,
    };
  }
  return { ok: true };
}

// ── Disclosure ───────────────────────────────────────────────────

// Only "blind" is set per event. Incentives (free pours, Lab points, review
// coupons) are disclosed by Judge.me's own review badges, because the host
// can't always know them when the event is set up.
const DEFAULT_GROUP_SETTINGS = { blind: false };
const DEFAULT_SOLO_SETTINGS = { blind: false };

function normaliseSettings(input, mode) {
  const base = mode === 'solo' ? DEFAULT_SOLO_SETTINGS : DEFAULT_GROUP_SETTINGS;
  const s = { ...base };
  if (input && typeof input === 'object') {
    Object.keys(base).forEach((k) => {
      if (typeof input[k] === 'boolean') s[k] = input[k];
    });
  }
  if (mode === 'solo') s.blind = false; // a solo taster picks the bottle, so never blind
  return s;
}

/**
 * Disclosure line for the top of the review body: blind or not (host's
 * event setting). Incentive disclosure is left to Judge.me's badges.
 */
function disclosureLines(mode, settings) {
  const s = normaliseSettings(settings, mode);
  const lines = [];
  if (mode === 'solo') {
    lines.push('Solo tasting via the RyeCentral tasting app.');
  } else {
    lines.push(s.blind ? 'Tasted blind at a RyeCentral tasting event.' : 'Tasted at a RyeCentral tasting event.');
  }
  return lines;
}

// ── Note pills ───────────────────────────────────────────────────

// One fixed list for every bottle (not the bottle's community notes)
const GENERIC_PILLS = [
  'caramel', 'vanilla', 'honey', 'brown sugar', 'baking spice', 'cinnamon',
  'black pepper', 'rye spice', 'mint', 'herbal', 'dill', 'cherry',
  'dried fruit', 'citrus zest', 'apple', 'oak', 'leather', 'tobacco',
  'dark chocolate', 'grain',
];

// Community notes (Shopify metafield names) that are the same thing as one of
// the fixed pills, worded differently. Used only for the "Community notes: N"
// count and for scoring; guests still see the same 20 pills. True synonyms
// only. To undo, empty this map.
const PILL_SYNONYMS = {
  'pepper': 'black pepper',
  'spicy rye': 'rye spice',
  'citrus': 'citrus zest',
  'orange peel': 'citrus zest',
  'orange zest': 'citrus zest',
  'lemon peel': 'citrus zest',
  'lemon zest': 'citrus zest',
  'chocolate': 'dark chocolate',
  'cocoa': 'dark chocolate',
  'toasted oak': 'oak',
  'charred oak': 'oak',
  'dark cherry': 'cherry',
  'black cherry': 'cherry',
  'raisin': 'dried fruit',
  'dried raisin': 'dried fruit',
  'dried fig': 'dried fruit',
  'cereal': 'grain',
  'peppermint': 'mint',
  'spearmint': 'mint',
  'green apple': 'apple',
  'baked apple': 'apple',
  'tobacco leaf': 'tobacco',
};

/** The fixed pill a community note can be found under, or null. */
function pillFor(note) {
  const n = String(note || '').trim().toLowerCase();
  if (GENERIC_PILLS.includes(n)) return n;
  const mapped = PILL_SYNONYMS[n];
  return mapped && GENERIC_PILLS.includes(mapped) ? mapped : null;
}

/** Distinct pills a guest can actually pick for these community notes. */
function reachablePills(notes) {
  return [...new Set((notes || []).map(pillFor).filter(Boolean))];
}
const PILL_PICK_LIMIT = 6;

// ── Score ────────────────────────────────────────────────────────

function formatScore(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  return (Math.round(v * 10) / 10).toFixed(1);
}

function scoreLines(response) {
  const first = response.firstRating ?? response.rating;
  const shown = formatScore(first);
  if (shown == null) return [];
  const lines = [`Score: ${shown} / 5`];
  const revised = formatScore(response.revisedRating);
  if (response.revisedAfterReveal && revised != null && revised !== shown) {
    lines.push(`Score revised after reveal: ${revised} / 5`);
  }
  return lines;
}

function starRating(response) {
  const v = Number(response.firstRating ?? response.rating);
  if (!Number.isFinite(v)) return 3;
  return Math.min(5, Math.max(1, Math.round(v)));
}

module.exports = {
  PILL_SYNONYMS,
  pillFor,
  reachablePills,
  validateReviewerName,
  isDisplayName,
  isStaffEmail,
  isValidEmail,
  validateNotes,
  countSentences,
  NOTES_MIN_CHARS,
  NOTES_MIN_SENTENCES,
  NOTES_PROMPT,
  normaliseSettings,
  disclosureLines,
  GENERIC_PILLS,
  PILL_PICK_LIMIT,
  scoreLines,
  starRating,
  formatScore,
};
