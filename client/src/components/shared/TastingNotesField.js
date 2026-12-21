/**
 * TastingNotesField — the guest's own words, required for every bottle.
 * Posted to the review exactly as typed (never generated or rewritten).
 */
import React from 'react';
import { NOTES_MIN_CHARS, NOTES_MIN_SENTENCES, NOTES_PROMPT, notesStatus } from '../../utils/reviewRules';

export default function TastingNotesField({ value, onChange, showError }) {
  const st = notesStatus(value);
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <label htmlFor="tasting-notes" style={{ fontWeight: 700, fontSize: 14, display: 'block', marginBottom: 4 }}>
        Your tasting notes (required)
      </label>
      <p style={{ fontSize: 13, color: 'var(--rc-gray-600)', marginTop: 0, marginBottom: 8, lineHeight: 1.45 }}>
        {NOTES_PROMPT}
      </p>
      <textarea
        id="tasting-notes"
        className="form-input"
        rows={5}
        placeholder="In your own words…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ resize: 'vertical', fontSize: 16, lineHeight: 1.45 }}
      />
      <div style={{
        fontSize: 12, marginTop: 4,
        color: st.ok ? 'var(--rc-green)' : showError ? 'var(--rc-red)' : 'var(--rc-gray-500)',
      }}>
        {st.ok
          ? '✓ Looks good'
          : `At least ${NOTES_MIN_SENTENCES} sentences and ${NOTES_MIN_CHARS} characters (${st.chars}/${NOTES_MIN_CHARS})`}
      </div>
    </div>
  );
}
