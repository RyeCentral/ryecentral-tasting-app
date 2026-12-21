/**
 * Judge.me Integration Service
 *
 * Submits guest tasting reviews to Judge.me for RyeCentral products.
 *
 * Flow:
 *  1. Guest finishes tasting event
 *  2. Guest opts in to post review for each bottle
 *  3. App generates review title + body from tasting data
 *  4. Submits via Judge.me API (POST /api/v1/reviews)
 *
 * NOTE: cf_answers (custom form fields) have a known duplication bug in
 * Judge.me's API, so flavor profile data is formatted into the review body
 * text instead.
 */

const config = require('../config/env');
const { disclosureLines, scoreLines, starRating } = require('./reviewPolicy');

const JUDGE_ME_API = 'https://judge.me/api/v1';
const SHOP_DOMAIN = config.SHOPIFY_STORE_DOMAIN; // mrmjjs-tu.myshopify.com

const FLAVOR_LABELS = {
  sweetness: 'Sweetness',
  ryeSpice: 'Rye Spice',
  herbalMint: 'Herbal/Mint',
  fruit: 'Fruit',
  oakVanilla: 'Oak/Vanilla',
  body: 'Body',
  heat: 'Heat',
  finishLength: 'Finish Length',
};

// ── Title Generation ────────────────────────────────────────────

/**
 * Generate a catchy review title from the guest's tasting data.
 * Uses dominant flavor attributes + overall impression.
 */
function generateReviewTitle(response, product) {
  const fp = response.flavorProfile || {};
  const rating = response.rating || 3;

  // Find the top 2 dominant flavors (highest rated by the guest)
  const ranked = Object.entries(fp)
    .filter(([, v]) => v != null)
    .sort(([, a], [, b]) => b - a);

  const top1 = ranked[0];
  const top2 = ranked[1];

  // Rating sentiment
  const sentiment =
    rating >= 4.5 ? 'Outstanding' :
    rating >= 4   ? 'Excellent' :
    rating >= 3.5 ? 'Really Good' :
    rating >= 3   ? 'Solid' :
    rating >= 2   ? 'Decent' :
    'Not For Me';

  // Flavor descriptors
  const descriptorMap = {
    sweetness:    ['Sweet', 'Caramel-Forward', 'Honeyed'],
    ryeSpice:     ['Spicy', 'Peppery', 'Rye-Forward'],
    herbalMint:   ['Herbal', 'Minty', 'Fresh'],
    fruit:        ['Fruity', 'Berry-Rich', 'Orchard Fruit'],
    oakVanilla:   ['Oaky', 'Vanilla-Rich', 'Woody'],
    body:         ['Full-Bodied', 'Rich', 'Thick'],
    heat:         ['Hot', 'Warm', 'Fiery'],
    finishLength: ['Long Finish', 'Lingering', 'Lasting'],
  };

  if (top1 && top2) {
    const d1 = descriptorMap[top1[0]]?.[0] || FLAVOR_LABELS[top1[0]];
    const d2 = descriptorMap[top2[0]]?.[0] || FLAVOR_LABELS[top2[0]];
    return `${sentiment} — ${d1} and ${d2}`;
  }

  if (top1) {
    const d1 = descriptorMap[top1[0]]?.[0] || FLAVOR_LABELS[top1[0]];
    return `${sentiment} — ${d1} Pour`;
  }

  // Fallback
  return `${sentiment} Rye — Tasting Notes`;
}

// ── Body Generation ─────────────────────────────────────────────

/**
 * Build the review body from nose/palate pills, flavor profile, and free notes.
 * Formatted for readability as a Judge.me text review.
 */
function mergeNotes(picked, own) {
  const out = [];
  const seen = new Set();
  [...(picked || []), ...(Array.isArray(own) ? own.slice(0, 5) : [])].forEach((n) => {
    if (typeof n !== 'string') return;
    const t = n.trim().toLowerCase().slice(0, 40);
    if (t && !seen.has(t)) { seen.add(t); out.push(t); }
  });
  return out;
}

/**
 * Review body, top to bottom:
 *   1. Disclosure (only what is true for this event, from the event settings)
 *   2. "Score: 4.7 / 5" (the guest's own decimal score, locked at first submit)
 *   3. The guest's own notes, exactly as typed (never generated or rewritten)
 *   4. Nose / palate picks and the flavor sliders
 *
 * `notesOverride` is the guest's edit of their own notes on the preview
 * screen. The disclosure and score lines can't be edited by the guest.
 */
function generateReviewBody(response, product, guestName, notesOverride) {
  const parts = [];

  parts.push(disclosureLines(response._mode, response._settings).join('\n'));
  parts.push(scoreLines(response).join('\n'));

  const notes = (typeof notesOverride === 'string' ? notesOverride : response.freeNotes || '').trim();
  if (notes) parts.push(notes);

  // Nose / palate notes: picked pills plus any the taster added themselves
  // ("+ Add note" — catalogue words only, never scored)
  const picks = [];
  const nose = mergeNotes(response.noseNotes, response.noseOwnNotes);
  if (nose.length) picks.push(`Nose: ${nose.join(', ')}`);
  const palate = mergeNotes(response.palateNotes, response.palateOwnNotes);
  if (palate.length) picks.push(`Palate: ${palate.join(', ')}`);
  if (picks.length) parts.push(picks.join('\n'));

  // Flavor Profile
  const fp = response.flavorProfile || {};
  const fpEntries = Object.entries(fp).filter(([, v]) => v != null);
  if (fpEntries.length > 0) {
    const fpLines = fpEntries.map(([k, v]) => `${FLAVOR_LABELS[k] || k}: ${v}/10`);
    parts.push(`Flavor Profile:\n${fpLines.join('\n')}`);
  }

  return parts.filter(Boolean).join('\n\n');
}

// ── Judge.me Product ID Lookup ──────────────────────────────────

/**
 * Convert a Shopify product ID to a Judge.me internal product ID.
 * The Shopify ID is the numeric part of the gid://shopify/Product/XXXXX string.
 */
async function getJudgeMeProductId(shopifyProductId, apiToken) {
  // Extract numeric ID if it's a GID
  const numericId = shopifyProductId.toString().replace(/^gid:\/\/shopify\/Product\//, '');

  const url = `${JUDGE_ME_API}/products/-1?shop_domain=${SHOP_DOMAIN}&api_token=${apiToken}&external_id=${numericId}`;
  console.log('Judge.me product lookup:', { numericId, url: url.replace(apiToken, '[REDACTED]') });

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Judge.me product lookup failed: ${response.status}`);
  }

  const data = await response.json();
  console.log('Judge.me product lookup result:', { productId: data.product?.id, externalId: data.product?.external_id });
  return data.product?.id || null;
}

// ── Submit Review ───────────────────────────────────────────────

/**
 * Submit a tasting review to Judge.me.
 *
 * @param {Object} params
 * @param {string} params.apiToken       - Judge.me private API token
 * @param {Object} params.response       - Guest's tasting response (noseNotes, palateNotes, flavorProfile, etc.)
 * @param {Object} params.product        - Product data (id, title, handle, etc.)
 * @param {string} params.guestName      - Guest's display name
 * @param {string} params.guestEmail     - Guest's email (for Judge.me reviewer)
 * @param {number} [params.rating]       - Star rating (1-5), defaults to response.rating
 *
 * @returns {Object} { success: bool, title, body, rating }
 */
async function submitReview({ apiToken, response, product, guestName, guestEmail, rating, titleOverride, bodyOverride }) {
  // Title: the guest may edit it. Body: built here; the guest can only edit
  // their own notes (response._editedNotes), never the disclosure or score.
  const title = titleOverride || response._editedTitle || generateReviewTitle(response, product);
  const body = bodyOverride || generateReviewBody(response, product, guestName, response._editedNotes);
  // Judge.me stars are whole numbers; the decimal score is in the body
  const stars = rating != null ? Math.min(5, Math.max(1, Math.round(rating))) : starRating(response);

  // Get Judge.me internal product ID
  let judgeMeProductId;
  try {
    judgeMeProductId = await getJudgeMeProductId(product.id, apiToken);
  } catch (err) {
    console.error('Judge.me product lookup error:', err.message);
    // Fall back: try submitting with external_id
    judgeMeProductId = null;
  }

  // Extract numeric Shopify ID (strip gid:// prefix if present)
  const numericId = product.id.toString().replace(/^gid:\/\/shopify\/Product\//, '');

  // Build flat payload — Judge.me POST /reviews uses flat structure.
  // CRITICAL: Per Judge.me API docs (https://judge.me/api/docs), for POST /reviews
  // the "id" field in the REQUEST BODY is the External (Shopify) ID of the Product.
  // This is different from GET endpoints where "id" means Judge.me internal ID.
  // The docs state: "in the request body of your create requests, id is the external ID"
  // If blank/omitted, the review is considered a shop-level review.
  const payload = {
    shop_domain: SHOP_DOMAIN,
    api_token: apiToken,
    platform: 'shopify',
    name: guestName,
    email: guestEmail,
    rating: stars,
    title,
    body,
    // NOTE: Omitting cf_answers due to known Judge.me duplication bug.
  };

  // Set the Shopify external product ID — this is what Judge.me POST /reviews
  // uses to associate the review with a product (the "id" field in request body).
  // Without this, the review becomes a store-level review.
  if (numericId) {
    payload.id = parseInt(numericId, 10);
  } else {
    console.warn('Judge.me: No Shopify product ID — review will go to store, not product');
  }

  // Include product_url as additional context
  if (product.handle) {
    payload.product_url = `https://${SHOP_DOMAIN}/products/${product.handle}`;
  }

  console.log('Judge.me submit payload:', JSON.stringify({
    ...payload,
    api_token: '[REDACTED]',
    body: body.substring(0, 100) + '...',
  }));

  // Submit to Judge.me
  const url = `${JUDGE_ME_API}/reviews`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  // Judge.me always returns 200 even on errors — reviews are processed async
  const result = await res.json().catch(() => ({}));

  return {
    success: true,
    title,
    body,
    rating: stars,
    judgeMeProductId,
    result,
  };
}

// ── Preview (for showing guest before submission) ───────────────

function previewReview(response, product, guestName) {
  return {
    title: generateReviewTitle(response, product),
    body: generateReviewBody(response, product, guestName),
    notes: (response.freeNotes || '').trim(),
    rating: starRating(response),
    score: response.firstRating ?? response.rating ?? null,
  };
}

// ── Submit Store-Level Review (host feedback) ────────────────────

/**
 * Submit a store-level review to Judge.me (no product association).
 * Used for the host's post-event feedback about the tasting app experience.
 */
async function submitStoreReview({ apiToken, name, email, rating, title, body }) {
  const payload = {
    shop_domain: SHOP_DOMAIN,
    api_token: apiToken,
    platform: 'shopify',
    name,
    email,
    rating: Math.round(rating),
    title: title || 'Home Tasting Event Feedback',
    body: body || '',
    // No "id" field = store-level review (not associated with a product)
  };

  console.log('Judge.me store review payload:', JSON.stringify({
    ...payload,
    api_token: '[REDACTED]',
  }));

  const url = `${JUDGE_ME_API}/reviews`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const result = await res.json().catch(() => ({}));
  return { success: true, result };
}

module.exports = {
  generateReviewTitle,
  generateReviewBody,
  submitReview,
  previewReview,
  getJudgeMeProductId,
  submitStoreReview,
};
