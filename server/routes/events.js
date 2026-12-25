/**
 * Event Routes — Create and manage tasting events
 */

const express = require('express');
const router = express.Router();
const QRCode = require('qrcode');
const config = require('../config/env');
const { createEvent, getEvent, getEventByInviteCode, getAllEvents, deleteEvent } = require('../models/TastingEvent');
const { previewReview, submitReview, submitStoreReview } = require('../services/judgeService');
const { scheduleReminders, sendRemindersNow } = require('../services/reminderService');
const { verifyAppToken } = require('../services/authService');
const { ensureBottlePills } = require('../services/pillService');
const { findProductByHandle } = require('../services/productCache');
const {
  validateReviewerName, isDisplayName, isStaffEmail, isValidEmail, validateNotes,
} = require('../services/reviewPolicy');

/** Read first/last name from a join request and build the "First L." name. */
function nameFromBody(body) {
  const v = validateReviewerName(body?.firstName, body?.lastName);
  return v.ok ? v : null;
}

/**
 * Extract user email from JWT (optional — returns null if no valid token).
 */
function getUserEmail(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;
  const payload = verifyAppToken(authHeader.substring(7));
  return payload?.email?.toLowerCase().trim() || null;
}

/**
 * True when the request carries the login of the person who created the event.
 */
function isOwner(req, event) {
  const email = getUserEmail(req);
  return !!email && email === event.adminId;
}

/**
 * Middleware: only the host of this event may continue.
 */
function hostOnly(req, res, next) {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });
  if (!getUserEmail(req)) return res.status(401).json({ error: 'Please sign in again to host this tasting.' });
  if (!isOwner(req, event)) return res.status(403).json({ error: 'Only the host can do that.' });
  next();
}

/**
 * In a group tasting a bottle's name stays secret until it is revealed.
 */
function stillBlind(event, bottle) {
  return event.mode !== 'solo' && !bottle.revealed;
}

/**
 * POST /api/events
 * Create a new tasting event (stores creator's email for ownership)
 */
router.post('/', (req, res) => {
  const { name, mode, settings } = req.body;
  const userEmail = getUserEmail(req);
  if (!userEmail) return res.status(401).json({ error: 'Please sign in to create a tasting.' });
  const event = createEvent({ name, mode: mode || 'group', adminId: userEmail, settings });
  res.status(201).json({ event: event.toJSON('admin') });
});

/**
 * GET /api/events
 * List events owned by the logged-in user only
 */
router.get('/', (req, res) => {
  const userEmail = getUserEmail(req);
  const mine = userEmail ? getAllEvents().filter((e) => e.adminId === userEmail) : [];
  res.json({ events: mine.map((e) => e.toJSON('admin')) });
});

/**
 * POST /api/events/solo-from-product
 * Create (or reuse) a solo tasting event for a single product handle.
 * Used by the /taste/:handle deep-link route.
 * Requires JWT — returns { event, reused }.
 */
router.post('/solo-from-product', async (req, res) => {
  const userEmail = getUserEmail(req);
  if (!userEmail) return res.status(401).json({ error: 'Authentication required' });

  const { handle } = req.body;
  if (!handle) return res.status(400).json({ error: 'Product handle is required' });

  try {
    // Look up product in shared cache
    const product = await findProductByHandle(handle);
    if (!product) return res.status(404).json({ error: 'Product not found' });

    // Reuse an existing unfinished solo event for the same bottle + user
    const existing = getAllEvents().find((e) =>
      e.mode === 'solo' &&
      e.adminId === userEmail &&
      e.status !== 'ended' &&
      e.status !== 'complete' &&
      e.bottles.length === 1 &&
      e.bottles[0].product?.handle === handle
    );

    if (existing) {
      return res.json({ event: existing.toJSON('admin'), reused: true });
    }

    // Create a new solo event with auto-generated name
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const name = `Solo Tasting · ${dateStr}`;
    const event = createEvent({ name, mode: 'solo', adminId: userEmail });
    event.addBottle(product);

    res.status(201).json({ event: event.toJSON('admin'), reused: false });
  } catch (err) {
    console.error('solo-from-product error:', err);
    res.status(500).json({ error: 'Failed to create solo tasting' });
  }
});

/**
 * GET /api/events/:id
 * Get event details
 */
router.get('/:id', (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  // The host's view names every bottle, so only the host gets it
  const role = req.query.role === 'admin' && isOwner(req, event) ? 'admin' : 'guest';
  res.json({ event: event.toJSON(role) });
});

/**
 * POST /api/events/:id/bottles
 * Add a bottle to the tasting event
 */
router.post('/:id/bottles', hostOnly, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const { product } = req.body;
  const letter = event.addBottle(product);
  res.json({ letter, event: event.toJSON('admin') });
});

/**
 * DELETE /api/events/:id/bottles/:letter
 * Remove a bottle from the event
 */
router.delete('/:id/bottles/:letter', hostOnly, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  event.removeBottle(req.params.letter.toUpperCase());
  res.json({ event: event.toJSON('admin') });
});

/**
 * POST /api/events/:id/prizes
 * Set prizes for the event
 */
router.post('/:id/prizes', hostOnly, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  event.setPrizes(req.body.prizes || []);
  res.json({ event: event.toJSON('admin') });
});

/**
 * POST /api/events/:id/settings
 * Host sets what the review disclosure may say: { blind }
 */
router.post('/:id/settings', hostOnly, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });
  event.setSettings(req.body.settings || req.body);
  res.json({ event: event.toJSON('admin') });
});

/**
 * POST /api/events/:id/start
 * Start the tasting event
 */
router.post('/:id/start', hostOnly, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  if (event.bottles.length === 0) {
    return res.status(400).json({ error: 'Add at least one bottle before starting' });
  }

  const firstBottle = event.startTasting();
  res.json({ event: event.toJSON('admin'), currentBottle: firstBottle });
});

/**
 * POST /api/events/:id/next-bottle
 * Advance to the next bottle
 */
router.post('/:id/next-bottle', hostOnly, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const nextBottle = event.advanceToNextBottle();
  if (!nextBottle) {
    event.status = 'scoring';
    return res.json({ event: event.toJSON('admin'), allComplete: true });
  }

  res.json({ event: event.toJSON('admin'), currentBottle: nextBottle });
});

/**
 * POST /api/events/:id/join
 * Guest joins the event via invite code
 */
router.post('/:id/join', (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const n = nameFromBody(req.body);
  if (!n) return res.status(400).json({ error: 'Please enter your first and last name.' });

  const guest = event.addGuest(n.display, { firstName: n.first, lastName: n.last });
  res.json({ guest, event: event.toJSON('guest') });
});

/**
 * POST /api/events/join-by-code
 * Join an event using the invite code.
 * If guestId is provided, tries to rejoin as an existing guest first.
 */
router.post('/join-by-code', (req, res) => {
  const { inviteCode, guestName, guestId } = req.body;
  const event = getEventByInviteCode(inviteCode);
  if (!event) return res.status(404).json({ error: 'Invalid invite code' });

  // Try to rejoin as existing guest
  if (guestId) {
    const existingGuest = event.guests.get(guestId);
    if (existingGuest) {
      existingGuest.connected = true;
      return res.json({ guest: existingGuest, event: event.toJSON('guest'), rejoined: true });
    }
  }

  // New guests must give a real first and last name; shown as "First L."
  const n = nameFromBody(req.body) || (isDisplayName(guestName) ? { display: guestName.trim() } : null);
  if (!n) return res.status(400).json({ error: 'Please enter your first and last name.' });

  const guest = event.addGuest(n.display, { firstName: n.first, lastName: n.last });
  res.json({ guest, event: event.toJSON('guest') });
});

/**
 * POST /api/events/:id/solo-start
 * Start a solo tasting — creates a guest for the user and returns all bottles with product data.
 * Idempotent: if the event is already active with a guest, returns that guest instead of creating a new one.
 */
router.post('/:id/solo-start', (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });
  if (event.mode !== 'solo') return res.status(400).json({ error: 'Not a solo tasting event' });
  if (event.bottles.length === 0) return res.status(400).json({ error: 'Add at least one bottle first' });

  // Idempotent: if already started with a guest, return that guest
  let guest;
  const existingGuests = event.getGuests();
  if (existingGuests.length > 0 && event.status !== 'setup') {
    guest = existingGuests[0]; // Solo mode only has one guest
  } else {
    // The reviewer's real name is asked on the review screen; never the email
    guest = event.addGuest('Solo Taster');
    event.status = 'active';
    event.currentBottleIndex = 0;
  }

  // Solo mode: generate pills and return ALL bottles with full product data (not blind)
  event.bottles.forEach((b) => ensureBottlePills(b));

  // Community data stays on the server until the tasting is submitted
  const bottles = event.bottles.map((b) => ({
    letter: b.letter,
    revealed: b.revealed || false,
    product: b.product && event.status !== 'complete' ? { ...b.product, community: undefined } : b.product,
    noseNotePills: b._cachedPills.noseNotePills,
    palateNotePills: b._cachedPills.palateNotePills,
    noseCommunityCount: b._cachedPills.noseCommunityCount,
    palateCommunityCount: b._cachedPills.palateCommunityCount,
    noseExtraOptions: b._cachedPills.noseExtraOptions,
    palateExtraOptions: b._cachedPills.palateExtraOptions,
  }));

  res.json({ guest, bottles, event: { ...event.toJSON('admin'), bottles: undefined } });
});

/**
 * POST /api/events/:id/solo-complete
 * Complete a solo tasting — reveal bottles, calculate scores, return results
 */
router.post('/:id/solo-complete', (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  // Solo only: on a group tasting this would hand any guest every bottle
  if (event.mode !== 'solo') return res.status(400).json({ error: 'Not a solo tasting event' });

  // Reveal all bottles
  event.bottles.forEach((b) => { b.revealed = true; });

  // Calculate scores
  const leaderboard = event.calculateScores();
  event.status = 'complete';

  const revealedBottles = event.bottles.map((b) => ({
    letter: b.letter,
    revealed: true,
    product: b.product,
  }));

  res.json({ leaderboard, bottles: revealedBottles, event: event.toJSON('admin') });
});

/**
 * GET /api/events/:id/qr
 * Generate QR code for the event invite link
 */
router.get('/:id/qr', async (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  // Auto-detect base URL from request if APP_URL not configured
  const baseUrl = config.APP_URL || `${req.protocol}://${req.get('host')}`;
  const inviteUrl = `${baseUrl}/join/${event.inviteCode}`;
  const qr = await QRCode.toDataURL(inviteUrl, { width: 300, margin: 2 });

  res.json({ qr, inviteUrl, inviteCode: event.inviteCode });
});

/**
 * POST /api/events/:id/responses
 * Save a guest's response for a bottle
 */
router.post('/:id/responses', (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const { guestId, bottleLetter, response } = req.body;
  if (!event.guests.has(guestId)) return res.status(404).json({ error: 'Guest not found' });
  event.saveResponse(guestId, bottleLetter, response);

  res.json({
    saved: true,
    allResponded: event.hasAllGuestsResponded(bottleLetter),
  });
});

/**
 * POST /api/events/:id/calculate-scores
 * Calculate final scores for all guests
 */
router.post('/:id/calculate-scores', hostOnly, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const leaderboard = event.calculateScores();
  event.status = 'complete';

  res.json({ leaderboard, prizes: event.prizes });
});

/**
 * POST /api/events/:id/review-preview
 * Preview what the Judge.me review will look like for a specific bottle
 */
router.post('/:id/review-preview', (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const { guestId, bottleLetter } = req.body;
  const response = event.getResponse(guestId, bottleLetter);
  if (!response) return res.status(404).json({ error: 'No response found for this bottle' });

  const bottle = event.bottles.find((b) => b.letter === bottleLetter);
  if (!bottle) return res.status(404).json({ error: 'Bottle not found' });
  if (stillBlind(event, bottle)) return res.status(409).json({ error: 'This bottle has not been revealed yet.' });

  const guest = event.guests.get(guestId);
  const preview = previewReview({ ...response, _mode: event.mode, _settings: event.settings }, bottle.product, guest?.name || '');

  res.json({
    preview,
    reviewer: { firstName: guest?.firstName || '', lastName: guest?.lastName || '' },
    productTitle: bottle.product.title,
    bottleLetter,
  });
});

/**
 * POST /api/events/:id/submit-review
 * Submit a guest's tasting review to Judge.me for a specific bottle
 */
router.post('/:id/submit-review', async (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  if (!config.JUDGEME_API_TOKEN) {
    return res.status(500).json({ error: 'Judge.me API token not configured' });
  }

  const { guestId, bottleLetter, guestEmail, editedTitle, editedNotes, firstName, lastName } = req.body;
  const response = event.getResponse(guestId, bottleLetter);
  if (!response) return res.status(404).json({ error: 'No response found for this bottle' });

  const bottle = event.bottles.find((b) => b.letter === bottleLetter);
  if (!bottle) return res.status(404).json({ error: 'Bottle not found' });
  if (stillBlind(event, bottle)) return res.status(409).json({ error: 'This bottle has not been revealed yet.' });

  const guest = event.guests.get(guestId);

  // Reviewer name: always "First L." from a real first + last name
  const n = validateReviewerName(firstName ?? guest?.firstName, lastName ?? guest?.lastName);
  if (!n.ok) return res.status(400).json({ error: n.error, field: 'name' });

  // Real email required (no made-up fallback), and no staff/shared accounts
  const email = (guestEmail || '').trim().toLowerCase();
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter your email address.', field: 'email' });
  if (isStaffEmail(email)) {
    return res.status(403).json({
      error: 'Staff and shared RyeCentral accounts can\'t post public product reviews. Please use your personal email.',
      field: 'email',
    });
  }

  // The guest's own words are required, posted exactly as typed
  const notes = typeof editedNotes === 'string' ? editedNotes : response.freeNotes;
  const nv = validateNotes(notes);
  if (!nv.ok) return res.status(400).json({ error: nv.error, field: 'notes' });

  try {
    const modifiedResponse = {
      ...response,
      _mode: event.mode,
      _settings: event.settings,
      _editedTitle: editedTitle || undefined,
      _editedNotes: notes,
    };

    const result = await submitReview({
      apiToken: config.JUDGEME_API_TOKEN,
      response: modifiedResponse,
      product: bottle.product,
      guestName: n.display,
      guestEmail: email,
    });

    // Track email and review submission for reminder system
    event.setGuestEmail(guestId, email);
    event.markReviewSubmitted(guestId, bottleLetter);

    res.json(result);
  } catch (err) {
    console.error('Judge.me submit error:', err);
    res.status(500).json({ error: 'Failed to submit review', message: err.message });
  }
});

/**
 * POST /api/events/:id/end
 * End/close an event (marks it as ended so it no longer appears in the active list)
 */
router.post('/:id/end', hostOnly, (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  event.status = 'ended';

  // Auto-schedule reminder emails for guests who haven't posted reviews
  const appUrl = config.APP_URL || req.protocol + '://' + req.get('host');
  const reminderResult = scheduleReminders(event, appUrl);
  console.log('[Event End] Reminders scheduled for', event.name, reminderResult);

  res.json({ event: event.toJSON('admin') });
});

/**
 * POST /api/events/:id/feedback
 * Submit host feedback about the tasting app experience
 */
router.post('/:id/feedback', hostOnly, async (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const { rating, comment, hostName, hostEmail } = req.body;
  console.log(`Host feedback for event "${event.name}" (${req.params.id}): ${rating}/5 stars${comment ? ` — "${comment}"` : ''}`);

  // Store feedback on the event
  event.hostFeedback = { rating, comment, submittedAt: new Date().toISOString() };

  // Submit as a product-level Judge.me review on the "Home Rye Whiskey Tasting Experience" product
  // This makes reviews visible via the Judge.me widget on the tasting event pages
  // Public review only with a real "First L." name and a non-staff email
  const nameWords = (hostName || '').trim().split(/\s+/);
  const hostN = validateReviewerName(nameWords[0], nameWords.slice(1).join(' '));
  const hostEmailOk = isValidEmail(hostEmail) && !isStaffEmail(hostEmail);
  if (!hostN.ok || !hostEmailOk) {
    console.log('Host feedback kept private (no real first + last name, or staff/missing email)');
  }

  if (config.JUDGEME_API_TOKEN && hostN.ok && hostEmailOk) {
    try {
      const reviewTitle = `Home Tasting Event: ${event.name}`;
      const kind = event.settings?.blind ? 'a blind rye whiskey tasting event' : 'a rye whiskey tasting event';
      const reviewBody = comment
        ? `Hosted ${kind} "${event.name}" using the RyeCentral Home Tasting App.\n\n${comment}`
        : `Hosted ${kind} "${event.name}" using the RyeCentral Home Tasting App.`;

      const tastingProduct = {
        id: 'gid://shopify/Product/9929296216312',
        handle: 'home-rye-whiskey-tasting-experience',
      };

      await submitReview({
        apiToken: config.JUDGEME_API_TOKEN,
        guestName: hostN.display,
        guestEmail: hostEmail.trim().toLowerCase(),
        response: { rating },
        product: tastingProduct,
        titleOverride: reviewTitle,
        bodyOverride: reviewBody,
      });
      console.log('Host feedback submitted to Judge.me on tasting experience product');
    } catch (err) {
      console.error('Judge.me product review error (non-critical):', err.message);
    }
  }

  res.json({ success: true });
});

/**
 * POST /api/events/:id/send-reminders
 * Manually send reminder emails to guests who haven't posted reviews
 */
router.post('/:id/send-reminders', hostOnly, async (req, res) => {
  const event = getEvent(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const appUrl = config.APP_URL || req.protocol + '://' + req.get('host');
  const isSecond = req.body.isSecondReminder || false;

  try {
    const results = await sendRemindersNow(event, appUrl, isSecond);
    res.json({ success: true, ...results });
  } catch (err) {
    console.error('Send reminders error:', err);
    res.status(500).json({ error: 'Failed to send reminders', message: err.message });
  }
});

/**
 * DELETE /api/events/:id
 * Delete an event
 */
router.delete('/:id', hostOnly, (req, res) => {
  deleteEvent(req.params.id);
  res.json({ deleted: true });
});

module.exports = router;
