/**
 * Client copy of the review rules in server/services/reviewPolicy.js.
 * The server checks everything again; these are for instant feedback.
 */

export const NOTES_MIN_CHARS = 80;
export const NOTES_MIN_SENTENCES = 2;
export const NOTES_PROMPT =
  "Write it like you're texting a friend: 1) What hit you first? 2) How did it change, with water or as it sat? " +
  "3) Who's it for: would you buy it, sip or mix, and what does it remind you of?";

export function countSentences(text) {
  return (text || '')
    .split(/[.!?…]+|\n+|\s\d\)\s?/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).filter(Boolean).length >= 2).length;
}

export function notesStatus(text) {
  const t = (text || '').trim();
  const chars = t.length;
  const sentences = countSentences(t);
  return {
    chars,
    sentences,
    ok: chars >= NOTES_MIN_CHARS && sentences >= NOTES_MIN_SENTENCES,
  };
}

const NAME_PART = /^[\p{L}][\p{L}'’ -]*$/u;

export function nameError(first, last) {
  const f = (first || '').trim();
  const l = (last || '').trim();
  if (!f || !l) return 'Please enter your first and last name.';
  if (!NAME_PART.test(f) || !NAME_PART.test(l)) {
    return 'Please use your real first and last name (letters only, no email or username).';
  }
  return '';
}

export function displayName(first, last) {
  const f = (first || '').trim();
  const l = (last || '').trim();
  if (!f || !l) return '';
  return `${f.charAt(0).toUpperCase()}${f.slice(1)} ${l.charAt(0).toUpperCase()}.`;
}

// Hint above the pill boxes: how many top notes the community recorded for
// this bottle (from its Shopify metafields). Count only, never which ones.
export function communityNotesLine(count) {
  if (!count) return 'Community notes: none recorded yet for this bottle';
  return `Community notes: ${count} top flavor${count === 1 ? '' : 's'}`;
}
