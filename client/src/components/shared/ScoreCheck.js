import React from 'react';

/**
 * Shown when a taster submits a bottle without touching the score box, so
 * nobody posts the 4.0 starting score without choosing it.
 */
export default function ScoreCheck({ score, onConfirm, onChange }) {
  return (
    <div className="card" role="alertdialog" aria-label="Confirm your score"
      style={{ marginBottom: 12, border: '2px solid var(--rc-orange)', textAlign: 'center' }}>
      <p style={{ fontSize: 16, fontWeight: 700, margin: '0 0 6px' }}>Is {score} your score?</p>
      <p style={{ fontSize: 13, color: 'var(--rc-gray-500)', margin: '0 0 12px' }}>
        You left the score at the starting value. Your first score is locked once you submit.
      </p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={onConfirm}>Yes, submit {score}</button>
        <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={onChange}>Change my score</button>
      </div>
    </div>
  );
}
