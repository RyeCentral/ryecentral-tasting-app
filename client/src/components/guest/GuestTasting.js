import React, { useState, useEffect, useCallback, useRef } from 'react';
import TopBar from '../shared/TopBar';
import Celebration from '../shared/Celebration';
import Leaderboard from '../shared/Leaderboard';
import ReviewPoster from '../shared/ReviewPoster';
import CommunityComparison from '../shared/CommunityComparison';
import NoteIcon from '../shared/NoteIcons';
import OwnNotePicker from '../shared/OwnNotePicker';
import wsService from '../../services/websocket';
import usePreventPullToRefresh from '../../hooks/usePreventPullToRefresh';
import { cleanPriceInput, cleanRatingInput, ratingToNumber } from '../../utils/numberInput';
import { safeSession, safeLocal } from '../../services/safeStorage';
import TastingNotesField from '../shared/TastingNotesField';
import { notesStatus, communityNotesLine } from '../../utils/reviewRules';
import ScoreCheck from '../shared/ScoreCheck';

// Every bottle's score box starts at 4.0 (a string, so it shows as "4.0", not "4")
const DEFAULT_RATING = '4.0';

const DEFAULT_FLAVOR_PROFILE = {
  sweetness: 5, ryeSpice: 5, herbalMint: 5, fruit: 5,
  oakVanilla: 5, body: 5, heat: 5, finishLength: 5,
};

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

/** Shape a locally saved answer into the payload the server expects */
function toResponsePayload(r) {
  return {
    noseNotes: r.selectedNose || [],
    palateNotes: r.selectedPalate || [],
    noseOwnNotes: r.selectedNoseOwn || [],
    palateOwnNotes: r.selectedPalateOwn || [],
    flavorProfile: r.flavorProfile,
    priceGuess: parseFloat(r.priceGuess) || null,
    bottleGuess: r.bottleGuess,
    rating: ratingToNumber(r.rating),
    freeNotes: r.freeNotes,
  };
}

export default function GuestTasting({ eventId, guestId, guestName }) {
  // Persistence key for sessionStorage (survives pull-to-refresh on mobile)
  const storageKey = `tasting_${eventId}_${guestId}`;

  // Load persisted state from sessionStorage (survives page refresh)
  const loadPersisted = (field, fallback) => {
    try {
      const stored = safeLocal.getItem(storageKey) || safeSession.getItem(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed[field] !== undefined) return parsed[field];
      }
    } catch {}
    return fallback;
  };

  const [event, setEvent] = useState(null);
  const [connected, setConnected] = useState(false);
  const [currentBottle, setCurrentBottle] = useState(null);
  const [leaderboard, setLeaderboard] = useState(null);
  const [prizes, setPrizes] = useState([]);
  const [submitted, setSubmitted] = useState(() => loadPersisted('submitted', {}));
  const [celebrate, setCelebrate] = useState(false);
  const [favoriteBottle, setFavoriteBottle] = useState(() => loadPersisted('favoriteBottle', ''));
  const [favoriteSubmitted, setFavoriteSubmitted] = useState(() => loadPersisted('favoriteSubmitted', false));
  const [allReviewsPosted, setAllReviewsPosted] = useState(() => loadPersisted('allReviewsPosted', false));
    const favoriteRef = useRef(null);

  // Form state for current bottle
  const [selectedNose, setSelectedNose] = useState([]);
  const [selectedPalate, setSelectedPalate] = useState([]);
  // Notes the taster added via "+ Add note" — saved and reviewed, never scored
  const [selectedNoseOwn, setSelectedNoseOwn] = useState([]);
  const [selectedPalateOwn, setSelectedPalateOwn] = useState([]);
  const [flavorProfile, setFlavorProfile] = useState({ ...DEFAULT_FLAVOR_PROFILE });
  const [priceGuess, setPriceGuess] = useState('');
  const [bottleGuess, setBottleGuess] = useState('');
  const [rating, setRating] = useState(DEFAULT_RATING);
  const [freeNotes, setFreeNotes] = useState('');
  const [showNotesError, setShowNotesError] = useState(false);
  // Score check: has the taster touched (or confirmed) the score for this bottle?
  const [ratingTouched, setRatingTouched] = useState(false);
  const [askScore, setAskScore] = useState(false);
  const ratingInputRef = useRef(null);

  // Store all bottle data for go-back editing
  const [allBottleData, setAllBottleData] = useState({}); // { letter: bottleData }
  const [savedResponses, setSavedResponses] = useState(() => loadPersisted('savedResponses', {}));
  const [viewingPrevBottle, setViewingPrevBottle] = useState(null); // letter of previous bottle being edited
  const [showResetTips, setShowResetTips] = useState(false); // palate reset tips between bottles

  // Latest submitted answers, readable from the WebSocket handlers. Used to
  // re-deliver answers after a reconnect: a phone that locked mid-tasting can
  // hold a dead socket that still reports OPEN, so a send can vanish. The
  // server overwrites per guest+bottle, so re-sending is harmless.
  const resendRef = useRef({ submitted: {}, savedResponses: {} });
  resendRef.current = { submitted, savedResponses };

  // Persist critical state to sessionStorage on every change
  useEffect(() => {
    try {
      safeLocal.setItem(storageKey, JSON.stringify({
        savedResponses,
        submitted,
        favoriteBottle,
        favoriteSubmitted,
        allReviewsPosted,
      }));
    } catch {}
  }, [savedResponses, submitted, favoriteBottle, favoriteSubmitted, allReviewsPosted, storageKey]);

  // Block iOS Safari pull-to-refresh (without cancelling slider drags)
  usePreventPullToRefresh();

  // Connect WebSocket
  useEffect(() => {
    wsService.connect({ eventId, role: 'guest', guestId });

    const unsubs = [
      wsService.on('connected', () => setConnected(true)),
      wsService.on('disconnected', () => setConnected(false)),

      wsService.on('sync:state', (msg) => {
        setEvent(msg.event);
        if (msg.event?.status === 'active') {
          const { submitted: done, savedResponses: saved } = resendRef.current;
          Object.keys(done || {}).forEach((letter) => {
            if (done[letter] && saved?.[letter]) {
              wsService.send({
                type: 'guest:response',
                bottleLetter: letter,
                response: toResponsePayload(saved[letter]),
              });
            }
          });
        }
        // Restore currentBottle from sync payload (handles reconnect/refresh)
        if (msg.currentBottle) {
          setCurrentBottle(msg.currentBottle);
        }
        if (msg.leaderboard) {
          setLeaderboard(msg.leaderboard);
          if (msg.event?.status === 'complete') {
            setCelebrate(true);
          }
        }
        if (msg.prizes) {
          setPrizes(msg.prizes);
        }
      }),

      wsService.on('event:started', (msg) => {
        setCurrentBottle(msg.currentBottle);
        setEvent((prev) => prev ? { ...prev, status: 'active' } : prev);
        resetForm();
        setShowResetTips(false);
        setViewingPrevBottle(null);
        // Store bottle data for go-back editing
        if (msg.currentBottle) {
          setAllBottleData((prev) => ({ ...prev, [msg.currentBottle.letter]: msg.currentBottle }));
        }
      }),

      wsService.on('bottle:next', (msg) => {
        setCurrentBottle(msg.currentBottle);
        resetForm();
        setShowResetTips(true); // Show palate reset tips between bottles
        setViewingPrevBottle(null);
        if (msg.currentBottle) {
          setAllBottleData((prev) => ({ ...prev, [msg.currentBottle.letter]: msg.currentBottle }));
        }
      }),

      wsService.on('bottle:reveal', (msg) => {
        setEvent((prev) => {
          if (!prev) return prev;
          const bottles = (prev.bottles || []).map((b) =>
            b.letter === msg.letter ? { ...b, revealed: true, product: msg.product } : b
          );
          return { ...prev, bottles };
        });
      }),

      wsService.on('event:scoring', () => {
        setEvent((prev) => prev ? { ...prev, status: 'scoring' } : prev);
      }),

      wsService.on('event:complete', (msg) => {
        setLeaderboard(msg.leaderboard);
        setPrizes(msg.prizes || []);
        setCelebrate(true); // Fire confetti immediately BEFORE leaderboard reveals
        setEvent((prev) => prev ? {
          ...prev,
          status: 'complete',
          // Use server-provided bottles (includes full product data for reveal)
          // instead of just marking existing (product-less) bottles as revealed
          bottles: msg.bottles || (prev.bottles || []).map((b) => ({ ...b, revealed: true })),
        } : prev);
      }),
    ];

    // Re-sync state when tab becomes visible (handles missed WS messages
    // e.g. when guest's phone screen was off during score calculation)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        wsService.reconnect();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      unsubs.forEach((unsub) => unsub());
      document.removeEventListener('visibilitychange', handleVisibility);
      wsService.disconnect();
    };
  }, [eventId, guestId]);

  const resetForm = useCallback(() => {
    setSelectedNose([]);
    setSelectedPalate([]);
    setSelectedNoseOwn([]);
    setSelectedPalateOwn([]);
    setFlavorProfile({ ...DEFAULT_FLAVOR_PROFILE });
    setPriceGuess('');
    setBottleGuess('');
    setRating(DEFAULT_RATING);
    setRatingTouched(false);
    setAskScore(false);
    setFreeNotes('');
  }, []);

  // Toggle a pill note
  const toggleNote = (type, text) => {
    const setter = type === 'nose' ? setSelectedNose : setSelectedPalate;
    setter((prev) =>
      prev.includes(text) ? prev.filter((n) => n !== text) : [...prev, text]
    );
  };

  // Update a flavor slider
  const setFlavor = (key, value) => {
    setFlavorProfile((prev) => ({ ...prev, [key]: value }));
  };

  // ── Draft autosave ──────────────────────────────────────
  // Half-filled answers are saved on every change, so a phone that locks or
  // reloads the page (switching apps, screen off) doesn't wipe them.
  const draftKey = `${storageKey}_draft`;
  const draftBottleLetter = viewingPrevBottle ? null : currentBottle?.letter;
  const draftRestoredRef = useRef(null);
  useEffect(() => {
    // Editing an earlier bottle: forget which draft is loaded, so coming
    // back restores the current bottle's draft instead of overwriting it
    if (!draftBottleLetter) { draftRestoredRef.current = null; return; }
    if (submitted[draftBottleLetter]) return;
    if (draftRestoredRef.current !== draftBottleLetter) {
      draftRestoredRef.current = draftBottleLetter;
      try {
        const d = JSON.parse(safeLocal.getItem(draftKey) || 'null');
        if (d && d.letter === draftBottleLetter) {
          setSelectedNose(d.selectedNose || []);
          setSelectedPalate(d.selectedPalate || []);
          setSelectedNoseOwn(d.selectedNoseOwn || []);
          setSelectedPalateOwn(d.selectedPalateOwn || []);
          setFlavorProfile({ ...DEFAULT_FLAVOR_PROFILE, ...(d.flavorProfile || {}) });
          setPriceGuess(d.priceGuess || '');
          setBottleGuess(d.bottleGuess || '');
          setRating(d.rating ?? DEFAULT_RATING);
          setRatingTouched(!!d.ratingTouched);
          setFreeNotes(d.freeNotes || '');
        }
      } catch {}
      return;
    }
    try {
      safeLocal.setItem(draftKey, JSON.stringify({
        letter: draftBottleLetter, selectedNose, selectedPalate, selectedNoseOwn, selectedPalateOwn,
        flavorProfile, priceGuess, bottleGuess, rating, ratingTouched, freeNotes,
      }));
    } catch {}
  }, [draftKey, draftBottleLetter, submitted, selectedNose, selectedPalate, selectedNoseOwn, selectedPalateOwn, flavorProfile, priceGuess, bottleGuess, rating, ratingTouched, freeNotes]);

  // Submit response
  const handleSubmit = (confirmed) => {
    const bottle = viewingPrevBottle ? allBottleData[viewingPrevBottle] : currentBottle;
    if (!bottle) return;
    if (!notesStatus(freeNotes).ok) {
      setShowNotesError(true);
      return;
    }
    setShowNotesError(false);
    // The first score is locked: editing a bottle keeps the first score
    // unless the bottle has been revealed (then it's a revision after reveal)
    const firstScore = savedResponses[bottle.letter]?.rating;
    const revealed = (event?.bottles || []).find((b) => b.letter === bottle.letter)?.revealed;
    const ratingToSend = viewingPrevBottle && firstScore != null && !revealed ? firstScore : rating;
    // First submit with the score left at the starting 4.0: ask before posting it
    if (firstScore == null && confirmed !== true && !ratingTouched && ratingToNumber(rating) === ratingToNumber(DEFAULT_RATING)) {
      setAskScore(true);
      return;
    }
    setAskScore(false);
    wsService.send({
      type: 'guest:response',
      bottleLetter: bottle.letter,
      response: toResponsePayload({ selectedNose, selectedPalate, selectedNoseOwn, selectedPalateOwn, flavorProfile, priceGuess, bottleGuess, rating: ratingToSend, freeNotes }),
    });
    setSavedResponses((prev) => ({
      ...prev,
      // Keep the first score locally too, so the lock survives more edits
      [bottle.letter]: { selectedNose, selectedPalate, selectedNoseOwn, selectedPalateOwn, flavorProfile, priceGuess, bottleGuess, rating: prev[bottle.letter]?.rating ?? ratingToSend, freeNotes },
    }));
    if (!viewingPrevBottle) safeLocal.removeItem(draftKey);
    setSubmitted((prev) => ({ ...prev, [bottle.letter]: true }));
    if (viewingPrevBottle) {
      setViewingPrevBottle(null);
      resetForm();
    }
  };

  // Submit favorite bottle pick
  const handleFavoriteSubmit = () => {
    if (!favoriteBottle) return;
    wsService.send({
      type: 'guest:favorite',
      favoriteBottle,
    });
    setFavoriteSubmitted(true);
  };

  // Load a previous bottle's saved responses into the form for editing
  const loadPreviousBottle = (letter) => {
    const saved = savedResponses[letter];
    if (!saved) return;
    setSelectedNose(saved.selectedNose || []);
    setSelectedPalate(saved.selectedPalate || []);
    setSelectedNoseOwn(saved.selectedNoseOwn || []);
    setSelectedPalateOwn(saved.selectedPalateOwn || []);
    setFlavorProfile({ ...DEFAULT_FLAVOR_PROFILE, ...(saved.flavorProfile || {}) });
    setPriceGuess(saved.priceGuess || '');
    setBottleGuess(saved.bottleGuess || '');
    setRating(saved.rating || DEFAULT_RATING);
    setFreeNotes(saved.freeNotes || '');
    setViewingPrevBottle(letter);
    setShowResetTips(false);
  };

  // Once a bottle is revealed its notes, sliders and guesses are locked
  const guessesLocked = !!viewingPrevBottle
    && !!(event?.bottles || []).find((b) => b.letter === viewingPrevBottle)?.revealed;

  // Check if all bottles have been tasted (for favorite prompt)
  const allBottlesTasted = event?.bottleCount && Object.keys(submitted).length >= event.bottleCount;

    // Auto-scroll to favorite section on mobile when all bottles tasted
    useEffect(() => {
          if (allBottlesTasted && !favoriteSubmitted && favoriteRef.current) {
                  setTimeout(() => {
                            favoriteRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }, 300);
          }
    }, [allBottlesTasted, favoriteSubmitted]);

  // ── Render ────────────────────────────────────────────

  if (!event) {
    return (
      <>
        <TopBar />
        <div className="page">
          <div className="container-narrow" style={{ margin: '0 auto' }}>
            <div className="loading">
              <div className="spinner" />
              Connecting...
            </div>
          </div>
        </div>
      </>
    );
  }

  // Waiting for host to start
  if (event.status === 'setup') {
    return (
      <>
        <TopBar eventName={event.name} />
        <div className="page">
          <div className="container-narrow" style={{ margin: '0 auto' }}>
            <div className="card" style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 48, marginBottom: 8 }}>🥃</div>
              <h2 style={{ marginBottom: 8 }}>Waiting for Host</h2>
              <p style={{ color: 'var(--rc-gray-500)', marginBottom: 16 }}>
                Hey {guestName}! The host will start the tasting shortly.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <div className="spinner" style={{ width: 20, height: 20 }} />
                <span style={{ fontSize: 14, color: 'var(--rc-gray-500)' }}>
                  {event.bottleCount} bottle{event.bottleCount !== 1 ? 's' : ''} · {event.guestCount} guest{event.guestCount !== 1 ? 's' : ''}
                </span>
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }

  // Scoring in progress
  if (event.status === 'scoring') {
    return (
      <>
        <TopBar eventName={event.name} />
        <div className="page">
          <div className="container-narrow" style={{ margin: '0 auto' }}>
            <div className="card" style={{ textAlign: 'center' }}>
              <div className="spinner" style={{ margin: '0 auto 16px' }} />
              <h2>Calculating Results...</h2>
              <p style={{ color: 'var(--rc-gray-500)' }}>The host is tallying the scores!</p>
            </div>
          </div>
        </div>
      </>
    );
  }

  // Results / Animated Leaderboard + Celebration
  if (event.status === 'complete' && leaderboard) {
    return (
      <>
        <TopBar eventName={event.name} />
        <Celebration active={celebrate} />
        <div className="page">
          <div className="container-narrow" style={{ margin: '0 auto' }}>
            

            {/* ── Top: Post CTA (before reviews posted) ── */}
            {!allReviewsPosted && (
              <ReviewPoster
                eventId={eventId}
                guestId={guestId}
                bottles={event.bottles}
                onAllPosted={() => setAllReviewsPosted(true)}
              />
            )}

            {/* ── Community Comparison (after posting reviews) ── */}
            {allReviewsPosted && (
              <CommunityComparison
                bottles={event.bottles}
                savedResponses={savedResponses}
                leaderboard={leaderboard}
                guestId={guestId}
              />
            )}

            {/* ── Final Standings ── */}
            <Leaderboard
              leaderboard={leaderboard}
              prizes={prizes}
              highlightGuestId={guestId}
              startDelay={3000}
            />

            {/* ── Your Favorite Bottle Reveal ── */}
            {favoriteBottle && event.bottles && (() => {
              const favBottle = event.bottles.find((b) => b.letter === favoriteBottle);
              const productTitle = favBottle?.product?.title?.replace(/ Review.*$/i, '') || null;
              const productImage = favBottle?.product?.image?.url || null;
              return (
                <div className="card" style={{ marginTop: 20, marginBottom: 20, textAlign: 'center' }}>
                  <div style={{ fontSize: 36, marginBottom: 8 }}>❤️</div>
                  <h3 style={{ fontSize: 18, marginBottom: 4 }}>Your Favorite: Bottle {favoriteBottle}</h3>
                  {productTitle ? (
                    <div style={{ marginTop: 12 }}>
                      {productImage && (
                        <img src={productImage} alt={productTitle}
                          style={{ width: 80, height: 100, objectFit: 'contain', marginBottom: 8 }} />
                      )}
                      <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--rc-orange)' }}>
                        {productTitle}
                      </div>
                      {favBottle?.product?.vendor && (
                        <div style={{ fontSize: 13, color: 'var(--rc-gray-500)', marginTop: 4 }}>
                          {favBottle.product.vendor}
                          {favBottle.product.details?.proof ? ' · ' + favBottle.product.details.proof : ''}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p style={{ color: 'var(--rc-gray-500)', fontSize: 14 }}>
                      Waiting for bottle reveal...
                    </p>
                  )}
                </div>
              );
            })()}

            {/* ── Posted review links (bottom, after posting) ── */}
            {allReviewsPosted && event.bottles && (
              <div className="card" style={{ marginTop: 20 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--rc-gray-500)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 1 }}>
                  Your Posted Reviews
                </div>
                {event.bottles.filter(b => b.revealed && b.product).map((bottle) => (
                  <a
                    key={bottle.letter}
                    href={'https://www.ryecentral.com/products/' + (bottle.product?.handle || '')}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      marginBottom: 8, padding: '10px 14px', borderRadius: 10,
                      border: '1px solid var(--rc-gray-200)', background: '#f9fafb',
                      textDecoration: 'none', color: 'inherit',
                    }}
                  >
                    <span className="bottle-letter" style={{ width: 28, height: 28, fontSize: 12, flexShrink: 0 }}>
                      {bottle.letter}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {bottle.product?.title?.replace(/ Review.*$/i, '') || 'Bottle ' + bottle.letter}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--rc-gray-500)', marginTop: 1 }}>
                        See your review on RyeCentral →
                      </div>
                    </div>
                    <span style={{ color: 'var(--rc-green)', fontSize: 14, flexShrink: 0 }}>✓</span>
                  </a>
                ))}
                <p style={{ fontSize: 11, color: 'var(--rc-gray-400)', textAlign: 'center', marginTop: 8, marginBottom: 0 }}>
                  It can take up to 10 minutes for reviews to appear on the live pages.
                </p>
              </div>
            )}
          </div>
        </div>
      </>
    );
  }

  // ── Active Tasting — Bottle Card + Form ────────────────

  const activeBottle = viewingPrevBottle ? allBottleData[viewingPrevBottle] : currentBottle;
  const alreadySubmitted = !viewingPrevBottle && currentBottle && submitted[currentBottle.letter];

  return (
    <>
      <TopBar eventName={event.name} />
      {!connected && (
        <div role="status" style={{
          position: 'sticky', top: 0, zIndex: 30, padding: '8px 12px', textAlign: 'center',
          background: '#7a4b00', color: '#fff', fontSize: 13, fontWeight: 600,
        }}>
          Reconnecting… your answers are saved and will send automatically.
        </div>
      )}
      <div className="page">
        <div className="container-narrow" style={{ margin: '0 auto' }}>

          {/* Bottle Header */}
          {activeBottle && (
            <div className="card" style={{ marginBottom: 16, textAlign: 'center' }}>
              <div className="bottle-letter" style={{ width: 64, height: 64, fontSize: 28, margin: '0 auto 12px' }}>
                {activeBottle.letter}
              </div>
              <h2 style={{ fontSize: 22 }}>
                {viewingPrevBottle ? 'Editing: ' : ''}Bottle {activeBottle.letter}
              </h2>
              <p style={{ fontSize: 14, color: 'var(--rc-gray-500)' }}>
                Taste, rate, and guess what this rye is!
              </p>
              {viewingPrevBottle && (
                <button
                  onClick={() => { setViewingPrevBottle(null); resetForm(); }}
                  style={{
                    marginTop: 8, padding: '6px 16px', borderRadius: 8, fontSize: 13,
                    fontWeight: 600, border: '1px solid var(--rc-gray-400)', background: 'var(--rc-white)',
                    color: 'var(--rc-gray-700)', cursor: 'pointer',
                  }}
                >
                  ← Back to Current Bottle
                </button>
              )}
            </div>
          )}

          {alreadySubmitted ? (
            <div>
              <div className="card" style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 48, marginBottom: 8 }}>✅</div>
                <h3>Response Submitted!</h3>
                {allBottlesTasted ? (
                  <p style={{ color: 'var(--rc-gray-500)', fontSize: 14 }}>
                    All bottles tasted! Pick your favorite while the host wraps up.
                  </p>
                ) : (
                  <div style={{
                    marginTop: 16,
                    padding: '16px 20px',
                    background: 'var(--rc-orange-light)',
                    borderRadius: 12,
                    border: '2px solid var(--rc-orange)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                      <div className="spinner" style={{ width: 20, height: 20 }} />
                      <span style={{ fontWeight: 700, fontSize: 16, color: 'var(--rc-orange)' }}>
                        Waiting for the host...
                      </span>
                    </div>
                    <p style={{ color: 'var(--rc-gray-500)', fontSize: 13, marginTop: 8, marginBottom: 0 }}>
                      Sit tight — the next bottle is coming up shortly!
                    </p>
                  </div>
                )}
              </div>

              {/* Favorite Bottle Prompt — shows after all bottles tasted */}
              {allBottlesTasted && !favoriteSubmitted && (
                <div className="card" ref={favoriteRef} style={{ marginTop: 16, textAlign: 'center' }}>
                  <div style={{ fontSize: 40, marginBottom: 8 }}>❤️</div>
                  <h3 style={{ marginBottom: 8 }}>Pick Your Favorite!</h3>
                  <p style={{ color: 'var(--rc-gray-500)', fontSize: 14, marginBottom: 16 }}>
                    Of all the bottles tonight, which was your favorite pour?
                  </p>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
                    {(event.bottles || []).map((bottle) => (
                      <button
                        key={bottle.letter}
                        type="button"
                        onClick={() => setFavoriteBottle(bottle.letter)}
                        style={{
                          width: 56,
                          height: 56,
                          borderRadius: 12,
                          border: '2px solid',
                          borderColor: favoriteBottle === bottle.letter ? 'var(--rc-orange)' : 'var(--rc-gray-300)',
                          background: favoriteBottle === bottle.letter ? 'var(--rc-orange)' : 'var(--rc-white)',
                          color: favoriteBottle === bottle.letter ? '#fff' : 'var(--rc-black)',
                          fontSize: 20,
                          fontWeight: 700,
                          cursor: 'pointer',
                          transition: 'all 0.15s',
                        }}
                      >
                        {bottle.letter}
                      </button>
                    ))}
                  </div>
                  <button
                    className="btn btn-primary"
                    onClick={handleFavoriteSubmit}
                    disabled={!favoriteBottle}
                  >
                    Lock In Favorite
                  </button>
                </div>
              )}

              {allBottlesTasted && favoriteSubmitted && (
                <div className="card" style={{ marginTop: 16, textAlign: 'center' }}>
                  <div style={{ fontSize: 40, marginBottom: 8 }}>🔒</div>
                  <h3>Favorite Locked: Bottle {favoriteBottle}</h3>
                  <p style={{ color: 'var(--rc-gray-500)', fontSize: 14 }}>
                    Great pick! Waiting for the host to reveal the results...
                  </p>
                </div>
              )}
            </div>
          ) : (currentBottle || viewingPrevBottle) ? (
            <div>

              {/* Palate Reset Tips — shown between bottles */}
              {showResetTips && (
                <div className="card" style={{ marginTop: 16, border: '2px solid var(--rc-orange)', background: 'var(--rc-orange-light)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <h3 style={{ fontSize: 15, color: 'var(--rc-orange)', margin: 0 }}>Reset Your Palate</h3>
                    <button onClick={() => setShowResetTips(false)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, lineHeight: 1, width: 40, height: 40, margin: '-8px -8px -8px 0', color: 'var(--rc-gray-500)' }}>✕</button>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--rc-gray-700)', lineHeight: 1.6 }}>
                    <div style={{ marginBottom: 6 }}><strong>Sip water</strong> — still, room temperature (not sparkling)</div>
                    <div style={{ marginBottom: 6 }}><strong>Eat a plain cracker</strong> — unsalted crackers or bread reset taste buds</div>
                    <div style={{ marginBottom: 6 }}><strong>Breathe fresh air</strong> — step away from the glasses briefly to reset your nose</div>
                    <div><strong>Wait 1-2 minutes</strong> — give your palate time to recover before the next pour</div>
                  </div>
                </div>
              )}

              {/* Go Back & Edit Previous Bottles */}
              {Object.keys(savedResponses).length > 0 && (
                <div className="card" style={{ marginTop: 16 }}>
                  <h3 style={{ fontSize: 15, marginBottom: 8 }}>Edit a Previous Bottle</h3>
                  <p style={{ fontSize: 12, color: 'var(--rc-gray-500)', marginBottom: 10 }}>
                    Want to change your answer? Tap a bottle to re-edit your response.
                  </p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {Object.keys(savedResponses).map((letter) => (
                      <button
                        key={letter}
                        onClick={() => loadPreviousBottle(letter)}
                        style={{
                          padding: '8px 16px', borderRadius: 8, fontSize: 14, fontWeight: 600,
                          border: '2px solid var(--rc-orange)', background: 'var(--rc-white)',
                          color: 'var(--rc-orange)', cursor: 'pointer',
                        }}
                      >
                        Bottle {letter}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {guessesLocked && (
                <div className="card" style={{ margin: '12px 0', textAlign: 'center' }}>
                  <p style={{ fontSize: 14, margin: 0 }}>
                    This bottle has been revealed, so your notes and guesses are locked. You can still change your score and written notes.
                  </p>
                </div>
              )}

              <fieldset disabled={guessesLocked} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, opacity: guessesLocked ? 0.6 : 1 }}>
              {/* Nose Notes Pill Box */}
              {activeBottle?.noseNotePills?.length > 0 && (
                <div className="card" style={{ marginBottom: 12 }}>
                  <h3 style={{ fontSize: 16, marginBottom: 4 }}>Nose — What do you smell?</h3>
                <p style={{ fontSize: 12, color: 'var(--rc-gray-500)', fontWeight: 600, marginBottom: 8 }}>
                  {communityNotesLine(activeBottle.noseCommunityCount)}
                </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {activeBottle.noseNotePills.map((pill) => (
                      <button
                        key={pill.text}
                        type="button"
                        onClick={() => {
                      const limit = activeBottle.noseCommunityCount || 6;
                      if (selectedNose.includes(pill.text) || selectedNose.length < limit) {
                        toggleNote('nose', pill.text);
                      }
                    }}
                        title={pill.desc || ''}
                        style={{
                          padding: '8px 14px', minHeight: 40,
                          borderRadius: 20,
                          border: '2px solid',
                          borderColor: selectedNose.includes(pill.text) ? 'var(--rc-orange)' : 'var(--rc-gray-300)',
                          background: selectedNose.includes(pill.text) ? 'var(--rc-orange-light)' : 'var(--rc-pure-white)',
                          cursor: 'pointer',
                          fontSize: 13,
                          fontWeight: 500,
                          transition: 'all 0.15s',
                        }}
                      >
                        <NoteIcon name={pill.text} size={14} /><span style={{ marginLeft: 4 }}>{pill.text}</span>
                      </button>
                    ))}
                    <OwnNotePicker
                      label="nose"
                      options={activeBottle.noseExtraOptions || []}
                      selected={selectedNoseOwn}
                      onChange={setSelectedNoseOwn}
                    />
                  </div>
                  <p style={{ fontSize: 12, color: 'var(--rc-gray-500)', marginTop: 10, marginBottom: 0, fontStyle: 'italic' }}>
                    TIP: Cup the glass, swirl gently, and take short sniffs. Let the alcohol fade before nosing again.
                  </p>
                </div>
              )}

              {/* Palate Notes Pill Box */}
              {activeBottle?.palateNotePills?.length > 0 && (
                <div className="card" style={{ marginBottom: 12 }}>
                  <h3 style={{ fontSize: 16, marginBottom: 4 }}>Palate — What do you taste?</h3>
                <p style={{ fontSize: 12, color: 'var(--rc-gray-500)', fontWeight: 600, marginBottom: 8 }}>
                  {communityNotesLine(activeBottle.palateCommunityCount)}
                </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {activeBottle.palateNotePills.map((pill) => (
                      <button
                        key={pill.text}
                        type="button"
                        onClick={() => {
                      const limit = activeBottle.palateCommunityCount || 6;
                      if (selectedPalate.includes(pill.text) || selectedPalate.length < limit) {
                        toggleNote('palate', pill.text);
                      }
                    }}
                        title={pill.desc || ''}
                        style={{
                          padding: '8px 14px', minHeight: 40,
                          borderRadius: 20,
                          border: '2px solid',
                          borderColor: selectedPalate.includes(pill.text) ? 'var(--rc-orange)' : 'var(--rc-gray-300)',
                          background: selectedPalate.includes(pill.text) ? 'var(--rc-orange-light)' : 'var(--rc-pure-white)',
                          cursor: 'pointer',
                          fontSize: 13,
                          fontWeight: 500,
                          transition: 'all 0.15s',
                        }}
                      >
                        <NoteIcon name={pill.text} size={14} /><span style={{ marginLeft: 4 }}>{pill.text}</span>
                      </button>
                    ))}
                    <OwnNotePicker
                      label="palate"
                      options={activeBottle.palateExtraOptions || []}
                      selected={selectedPalateOwn}
                      onChange={setSelectedPalateOwn}
                    />
                  </div>
                  <p style={{ fontSize: 12, color: 'var(--rc-gray-500)', marginTop: 10, marginBottom: 0, fontStyle: 'italic' }}>
                    TIP: Take a small sip and let it coat your tongue. Wait 20 seconds, then sip again — you'll pick up different notes.
                  </p>
                </div>
              )}

              {/* Flavor Profile Sliders */}
              {activeBottle?.flavorProfileKeys?.length > 0 && (
                <div className="card" style={{ marginBottom: 12 }}>
                  <h3 style={{ fontSize: 16, marginBottom: 4 }}>Flavor Profile</h3>
                  <p style={{ fontSize: 13, color: 'var(--rc-gray-500)', fontStyle: 'italic', marginBottom: 12 }}>
                    Use the sliders to match what you taste
                  </p>
                  {activeBottle.flavorProfileKeys.map((key) => (
                    <div key={key} style={{ marginBottom: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                        <span style={{ fontWeight: 600 }}>{FLAVOR_LABELS[key] || key}</span>
                        <span style={{ color: 'var(--rc-orange)', fontWeight: 700 }}>
                          {flavorProfile[key] || 5}/10
                        </span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max="10"
                        value={flavorProfile[key] || 5}
                        onChange={(e) => setFlavor(key, parseInt(e.target.value))}
                        style={{ width: '100%', accentColor: 'var(--rc-orange)' }}
                      />
                    </div>
                  ))}
                </div>
              )}

              </fieldset>

              {/* Price Guess + Bottle Guess + Rating */}
              <div className="card" style={{ marginBottom: 12 }}>
                <div className="form-grid-2">
                  <div>
                    <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>
                      Price Guess ($)
                    </label>
                    <input
                      className="form-input"
    type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="e.g. 65"
                      value={priceGuess}
                      disabled={guessesLocked}
                      onChange={(e) => setPriceGuess(cleanPriceInput(e.target.value))}
                    />
                  </div>
                  <div>
                    <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>
                      Your Rating (out of 5)
                    </label>
                    {(() => {
                      const locked = !!viewingPrevBottle && savedResponses[viewingPrevBottle]?.rating != null
                        && !(event?.bottles || []).find((b) => b.letter === viewingPrevBottle)?.revealed;
                      return (
                        <>
                          <input
                            className="form-input"
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            placeholder="e.g. 4.2"
                            value={locked ? savedResponses[viewingPrevBottle].rating : rating}
                            disabled={locked}
                            ref={ratingInputRef}
                            onChange={(e) => { setRating(cleanRatingInput(e.target.value)); setRatingTouched(true); setAskScore(false); }}
                          />
                          <span style={{ fontSize: 11, color: 'var(--rc-gray-500)', marginTop: 2, display: 'block' }}>
                            {locked
                              ? 'Your first score is locked.'
                              : viewingPrevBottle
                                ? 'Changing it now shows as "revised after reveal" on your review.'
                                : 'Use decimals — 3.8, 4.2, etc. Your first score is locked once you submit.'}
                          </span>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Bottle Guess */}
                {activeBottle?.bottleOptions?.length > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>
                      Which bottle is this?
                    </label>
                    <select
                      className="form-input"
                      value={bottleGuess}
                      disabled={guessesLocked}
                      onChange={(e) => setBottleGuess(e.target.value)}
                    >
                      <option value="">— Take your best guess —</option>
                      {activeBottle.bottleOptions.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* The guest's own words (required) */}
              <TastingNotesField value={freeNotes} onChange={setFreeNotes} showError={showNotesError} />

              {/* Submit */}
              {showNotesError && (
                <p className="error-msg" style={{ textAlign: 'center' }}>Add your tasting notes above (at least 2 sentences, 80 characters).</p>
              )}
              {askScore && (
                <ScoreCheck
                  score={DEFAULT_RATING}
                  onConfirm={() => { setRatingTouched(true); handleSubmit(true); }}
                  onChange={() => { setAskScore(false); if (ratingInputRef.current) { ratingInputRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' }); ratingInputRef.current.focus(); } }}
                />
              )}
              <button className="btn btn-primary btn-lg btn-block" onClick={() => handleSubmit()}>
                Submit Tasting for Bottle {activeBottle?.letter || currentBottle?.letter}
              </button>
            </div>
          ) : (
            <div className="card" style={{ textAlign: 'center' }}>
              <div className="spinner" style={{ margin: '0 auto 16px' }} />
              <p style={{ color: 'var(--rc-gray-500)' }}>Waiting for the next bottle...</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
