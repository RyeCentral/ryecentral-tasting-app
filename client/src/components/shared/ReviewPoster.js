/**
 * ReviewPoster — Post-event component for guests to submit their
 * tasting notes as Judge.me reviews on RyeCentral.
 *
 * Shows all bottles in a scrollable preview list with one big
 * "Post All Reviews" button. Guests can edit any review before
 * submitting the whole batch.
 */
import React, { useState, useEffect, useRef } from 'react';
import { previewReview, submitReview } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { nameError, displayName, notesStatus, NOTES_PROMPT } from '../../utils/reviewRules';

export default function ReviewPoster({ eventId, guestId, bottles, onAllPosted }) {
  const { customer } = useAuth();
  // Reviewer name, asked right under the email. Shown as "First L.".
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const nameProblem = nameError(firstName, lastName);
  const [previews, setPreviews] = useState({});
  const [editing, setEditing] = useState({});
  const [editingLetter, setEditingLetter] = useState(null);
  const [email, setEmail] = useState(customer?.email || '');
  const [submitted, setSubmitted] = useState({});
  const [loading, setLoading] = useState({});
  const [errors, setErrors] = useState({});
  const [expanded, setExpanded] = useState(true);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 });
  const [bulkError, setBulkError] = useState(null);
  const fetchedRef = useRef(new Set());

  // Load previews for all revealed bottles
  useEffect(() => {
    if (!expanded || !bottles?.length) return;
    bottles.forEach((bottle) => {
      if (!bottle.revealed || fetchedRef.current.has(bottle.letter)) return;
      fetchedRef.current.add(bottle.letter);
      previewReview(eventId, guestId, bottle.letter)
        .then((data) => {
          setPreviews((prev) => ({
            ...prev,
            [bottle.letter]: data.preview
              ? { ...data.preview, productTitle: data.productTitle }
              : null,
          }));
          // Group guests gave their name at join: pre-fill it
          if (data.reviewer?.firstName) setFirstName((f) => f || data.reviewer.firstName);
          if (data.reviewer?.lastName) setLastName((l) => l || data.reviewer.lastName);
        })
        .catch(() => {
          setPreviews((prev) => ({ ...prev, [bottle.letter]: null }));
        });
    });
  }, [expanded, bottles, eventId, guestId]);

  const handleEdit = (letter, field, value) => {
    setEditing((prev) => ({
      ...prev,
      [letter]: { ...(prev[letter] || {}), [field]: value },
    }));
  };

  const handleSubmitAll = async () => {
    if (!email) {
      setBulkError('Please enter your email address to post reviews.');
      return;
    }
    if (nameProblem) {
      setBulkError(nameProblem);
      return;
    }
    const shortNotes = revealedBottles.find(
      (b) => !submitted[b.letter] && previews[b.letter] && !notesStatus(editing[b.letter]?.notes ?? previews[b.letter].notes).ok
    );
    if (shortNotes) {
      setEditingLetter(shortNotes.letter);
      setBulkError(`Bottle ${shortNotes.letter}: your notes need at least 2 sentences and 80 characters. Tap Edit to add more.`);
      return;
    }
    const unsubmitted = revealedBottles.filter(
      (b) => !submitted[b.letter] && previews[b.letter]
    );
    if (!unsubmitted.length) return;

    setBulkSubmitting(true);
    setBulkError(null);
    setBulkProgress({ done: 0, total: unsubmitted.length });
    setEditingLetter(null);

    let failCount = 0;
    for (let i = 0; i < unsubmitted.length; i++) {
      const bottle = unsubmitted[i];
      const letter = bottle.letter;
      setLoading((prev) => ({ ...prev, [letter]: true }));
      try {
        const edits = editing[letter] || {};
        await submitReview(eventId, {
          guestId,
          bottleLetter: letter,
          guestEmail: email,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          editedTitle: edits.title || undefined,
          editedNotes: edits.notes ?? undefined,
        });
        setSubmitted((prev) => ({ ...prev, [letter]: true }));
      } catch (err) {
        setErrors((prev) => ({ ...prev, [letter]: err.message }));
        failCount++;
      } finally {
        setLoading((prev) => ({ ...prev, [letter]: false }));
        setBulkProgress({ done: i + 1, total: unsubmitted.length });
      }
    }

    setBulkSubmitting(false);
    if (failCount > 0) {
      setBulkError(failCount + ' review(s) failed to post. You can retry those individually.');
    }
  };

  const revealedBottles = (bottles || []).filter((b) => b.revealed);
  const allPosted = revealedBottles.length > 0 && revealedBottles.every((b) => submitted[b.letter]);
  const readyCount = revealedBottles.filter((b) => previews[b.letter] && !submitted[b.letter]).length;
  const postedCount = revealedBottles.filter((b) => submitted[b.letter]).length;

  // Notify parent when all reviews have been posted
  useEffect(() => {
    if (allPosted && onAllPosted) onAllPosted();
  }, [allPosted, onAllPosted]);

  if (!revealedBottles.length) return null;

  return (
    <div style={{ marginTop: 20 }}>
      {(expanded || allPosted) && (
        <div className="card">
          {/* Big CTA section */}
          {!allPosted && (
            <div style={{
              textAlign: 'center', padding: '20px 16px', marginBottom: 20,
              background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
              borderRadius: 16, border: '2px solid var(--rc-orange)',
            }}>
              <div style={{ fontSize: 22, marginBottom: 4 }}>🥃</div>
              <h3 style={{ color: '#fff', fontSize: 18, fontWeight: 800, margin: '0 0 6px' }}>
                Post Your Reviews to Unlock Your Comparison Cards
              </h3>
              <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, margin: '0 0 16px', lineHeight: 1.5 }}>
                See how your tasting answers stacked up against the community — your comparison breakdown appears below once you post.
              </p>

              {/* Email input */}
              <div style={{ maxWidth: 320, margin: '0 auto 16px' }}>
                <input
                  className="form-input"
                  type="email"
                  placeholder="your@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ textAlign: 'center', fontSize: 16, padding: '10px 14px' }}
                />
                <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', marginTop: 4 }}>
                  Used for Judge.me reviewer identity only
                </p>

                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <input
                    className="form-input"
                    type="text"
                    placeholder="First name"
                    autoComplete="given-name"
                    aria-label="First name"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: 16, padding: '10px 12px' }}
                  />
                  <input
                    className="form-input"
                    type="text"
                    placeholder="Last name"
                    autoComplete="family-name"
                    aria-label="Last name"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: 16, padding: '10px 12px' }}
                  />
                </div>
                <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>
                  {displayName(firstName, lastName)
                    ? <>Your review will show as <strong>{displayName(firstName, lastName)}</strong></>
                    : 'Name shown on your review: first name and last initial'}
                </p>
              </div>

              {bulkError && (
                <div style={{ color: '#ff6b6b', fontSize: 13, marginBottom: 12, fontWeight: 600 }}>
                  {bulkError}
                </div>
              )}

              <button
                className="btn btn-primary"
                onClick={handleSubmitAll}
                disabled={bulkSubmitting || readyCount === 0}
                style={{
                  fontSize: 17, fontWeight: 800, padding: '14px 20px',
                  borderRadius: 12, width: '100%', maxWidth: 360,
                  opacity: (bulkSubmitting || readyCount === 0) ? 0.6 : 1,
                }}
              >
                {bulkSubmitting
                  ? `Posting... ${bulkProgress.done}/${bulkProgress.total}`
                  : postedCount > 0
                    ? `Post Remaining ${readyCount} Review${readyCount !== 1 ? 's' : ''} to RyeCentral`
                    : `Post All ${readyCount} Review${readyCount !== 1 ? 's' : ''} to RyeCentral`}
              </button>

              {bulkSubmitting && (
                <div style={{ marginTop: 12, height: 4, background: 'rgba(255,255,255,0.15)', borderRadius: 2, overflow: 'hidden' }}>
                  <div style={{
                    height: '100%', background: 'var(--rc-orange)', borderRadius: 2,
                    width: (bulkProgress.total ? (bulkProgress.done / bulkProgress.total) * 100 : 0) + '%',
                    transition: 'width 0.3s ease',
                  }} />
                </div>
              )}
            </div>
          )}

          {/* All posted — compact link cards */}
          {allPosted && (
            <>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--rc-gray-500)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 1 }}>
                Your Posted Reviews
              </div>
              {revealedBottles.map((bottle) => (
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
            </>
          )}

          {/* Pre-posting: review preview cards with edit */}
          {!allPosted && (
            <>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--rc-gray-500)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 1 }}>
                Review Preview — tap Edit to change any before posting
              </div>

              {revealedBottles.map((bottle) => {
                const preview = previews[bottle.letter];
                const edits = editing[bottle.letter] || {};
                const isSubmitted = submitted[bottle.letter];
                const isLoading = loading[bottle.letter];
                const error = errors[bottle.letter];
                const isEditing = editingLetter === bottle.letter;

                return (
                  <div
                    key={bottle.letter}
                    style={{
                      marginBottom: 12, padding: 14, borderRadius: 12,
                      border: isSubmitted ? '2px solid var(--rc-green)' : '1px solid var(--rc-gray-300)',
                      background: isSubmitted ? '#f0f9f0' : 'var(--rc-white)',
                    }}
                  >
                    {/* Bottle header row */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className="bottle-letter" style={{ width: 30, height: 30, fontSize: 13, flexShrink: 0 }}>
                        {bottle.letter}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {preview?.productTitle || bottle.product?.title || 'Bottle ' + bottle.letter}
                        </div>
                        {preview && !isSubmitted && (
                          <div style={{ fontSize: 12, color: 'var(--rc-gray-500)', marginTop: 2 }}>
                            {'★'.repeat(Math.min(5, Math.max(0, preview.rating || 3)))}{'☆'.repeat(Math.max(0, 5 - (preview.rating || 3)))}
                            {' · '}{(edits.title ?? preview.title)?.substring(0, 40)}{(edits.title ?? preview.title)?.length > 40 ? '…' : ''}
                          </div>
                        )}
                      </div>
                      {isSubmitted ? (
                        <span style={{ color: 'var(--rc-green)', fontWeight: 700, fontSize: 12, whiteSpace: 'nowrap' }}>✓ Posted</span>
                      ) : isLoading ? (
                        <div className="spinner" style={{ width: 18, height: 18 }} />
                      ) : preview ? (
                        <button
                          className="btn btn-sm"
                          onClick={() => setEditingLetter(isEditing ? null : bottle.letter)}
                          style={{
                            fontSize: 13, padding: '8px 14px', minHeight: 36, borderRadius: 8,
                            background: isEditing ? 'var(--rc-gray-200)' : 'transparent',
                            border: '1px solid var(--rc-gray-300)', color: 'var(--rc-gray-600)',
                            cursor: 'pointer', whiteSpace: 'nowrap',
                          }}
                        >
                          {isEditing ? 'Done' : 'Edit ✏️'}
                        </button>
                      ) : previews[bottle.letter] === null ? (
                        <span style={{ fontSize: 11, color: 'var(--rc-gray-400)' }}>Unavailable</span>
                      ) : (
                        <div className="spinner" style={{ width: 16, height: 16 }} />
                      )}
                    </div>

                    {/* Expanded edit panel */}
                    {isEditing && preview && !isSubmitted && (
                      <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--rc-gray-200)' }}>
                        <div style={{ marginBottom: 8 }}>
                          <label style={{ fontWeight: 600, fontSize: 12, color: 'var(--rc-gray-500)', marginBottom: 4, display: 'block' }}>
                            Review Title
                          </label>
                          <input
                            className="form-input"
                            value={edits.title ?? preview.title}
                            onChange={(e) => handleEdit(bottle.letter, 'title', e.target.value)}
                            style={{ fontSize: 16, fontWeight: 700, padding: '8px 12px' }}
                          />
                        </div>
                        <div style={{ marginBottom: 8 }}>
                          <label style={{ fontWeight: 600, fontSize: 12, color: 'var(--rc-gray-500)', marginBottom: 4, display: 'block' }}>
                            Your Notes (your own words, posted as written)
                          </label>
                          <p style={{ fontSize: 12, color: 'var(--rc-gray-500)', margin: '0 0 6px' }}>{NOTES_PROMPT}</p>
                          <textarea
                            className="form-input"
                            rows={6}
                            value={edits.notes ?? preview.notes ?? ''}
                            onChange={(e) => handleEdit(bottle.letter, 'notes', e.target.value)}
                            style={{ fontSize: 16, lineHeight: 1.5, resize: 'vertical' }}
                          />
                          {(() => {
                            const st = notesStatus(edits.notes ?? preview.notes);
                            return (
                              <div style={{ fontSize: 11, marginTop: 2, color: st.ok ? 'var(--rc-green)' : 'var(--rc-red)' }}>
                                {st.ok ? '✓ Looks good' : `At least 2 sentences and 80 characters (${st.chars}/80)`}
                              </div>
                            );
                          })()}
                        </div>
                        <div style={{ marginBottom: 8 }}>
                          <label style={{ fontWeight: 600, fontSize: 12, color: 'var(--rc-gray-500)', marginBottom: 4, display: 'block' }}>
                            Full review as it will appear
                          </label>
                          <pre style={{
                            whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.45, margin: 0,
                            padding: 10, borderRadius: 8, background: 'var(--rc-gray-100)', color: 'var(--rc-gray-700)',
                          }}>
                            {edits.notes != null && preview.notes
                              ? preview.body.replace(preview.notes, edits.notes.trim())
                              : preview.body}
                          </pre>
                          <p style={{ fontSize: 11, color: 'var(--rc-gray-500)', margin: '4px 0 0' }}>
                            The first lines (how you tasted it, what RyeCentral provided, and your score) are added automatically and can't be edited.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Error for individual bottle */}
                    {error && (
                      <div style={{ marginTop: 8, color: 'var(--rc-red)', fontSize: 12 }}>
                        ⚠ {error}{' '}
                        <button
                          onClick={() => {
                            setErrors((prev) => ({ ...prev, [bottle.letter]: null }));
                            setLoading((prev) => ({ ...prev, [bottle.letter]: true }));
                            const ed = editing[bottle.letter] || {};
                            submitReview(eventId, {
                              guestId, bottleLetter: bottle.letter, guestEmail: email,
                              firstName: firstName.trim(), lastName: lastName.trim(),
                              editedTitle: ed.title || undefined, editedNotes: ed.notes ?? undefined,
                            })
                              .then(() => setSubmitted((prev) => ({ ...prev, [bottle.letter]: true })))
                              .catch((err) => setErrors((prev) => ({ ...prev, [bottle.letter]: err.message })))
                              .finally(() => setLoading((prev) => ({ ...prev, [bottle.letter]: false })));
                          }}
                          style={{
                            background: 'none', border: 'none', color: 'var(--rc-orange)',
                            fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', fontSize: 12,
                          }}
                        >
                          Retry
                        </button>
                      </div>
                    )}

                    {/* Product page link after individual submission */}
                    {isSubmitted && (
                      <div style={{ marginTop: 10, padding: '8px 12px', background: 'var(--rc-gray-100)', borderRadius: 8 }}>
                        <a
                          href={'https://www.ryecentral.com/products/' + (bottle.product?.handle || '')}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#2563eb', fontWeight: 700, fontSize: 13, textDecoration: 'none' }}
                        >
                          🔍 View on RyeCentral →
                        </a>
                        <span style={{ fontSize: 11, color: 'var(--rc-gray-500)', marginLeft: 8 }}>
                          Compare your notes with the community!
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
