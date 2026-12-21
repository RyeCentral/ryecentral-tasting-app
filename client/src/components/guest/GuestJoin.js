import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import TopBar from '../shared/TopBar';
import * as api from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { safeLocal } from '../../services/safeStorage';
import { nameError, displayName } from '../../utils/reviewRules';

const SESSION_KEY = 'rc_tasting_session';

function getSavedSession() {
  try {
    return JSON.parse(safeLocal.getItem(SESSION_KEY)) || null;
  } catch { return null; }
}

function saveSession(data) {
  try {
    safeLocal.setItem(SESSION_KEY, JSON.stringify(data));
  } catch { /* ignore */ }
}

export default function GuestJoin() {
  const { inviteCode: urlCode } = useParams();
  const navigate = useNavigate();
  useAuth();
  const [code, setCode] = useState(urlCode || '');
  // Real first + last name, shown on reviews as "First L.". Never pre-filled
  // from the login email (that is how email prefixes ended up on reviews).
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const nameProblem = nameError(firstName, lastName);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(!!urlCode); // Check for saved session if we have a code

  // On mount, try to restore a saved session for this invite code
  useEffect(() => {
    if (!urlCode) { setChecking(false); return; }

    const saved = getSavedSession();
    if (saved && saved.inviteCode === urlCode.toUpperCase() && saved.guestId && saved.eventId) {
      // Try to rejoin with saved credentials
      api.joinByCode(urlCode.toUpperCase(), saved.guestName, saved.guestId)
        .then((result) => {
          const eventId = result.event.id;
          const guestId = result.guest.id;
          const guestName = encodeURIComponent(result.guest.name);
          // Update saved session in case anything changed
          saveSession({
            inviteCode: urlCode.toUpperCase(),
            eventId,
            guestId,
            guestName: result.guest.name,
          });
          navigate(`/tasting/${eventId}?guestId=${guestId}&name=${guestName}`, { replace: true });
        })
        .catch(() => {
          // Session expired or event gone — let them join fresh
          setChecking(false);
        });
    } else {
      setChecking(false);
    }
  }, [urlCode, navigate]);

  const handleJoin = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    if (nameProblem) { setError(nameProblem); return; }
    setLoading(true);
    setError('');
    try {
      const result = await api.joinByCode(code.trim().toUpperCase(), { firstName: firstName.trim(), lastName: lastName.trim() });
      const eventId = result.event.id;
      const guestId = result.guest.id;
      const guestName = encodeURIComponent(result.guest.name);

      // Save session for future reconnections
      saveSession({
        inviteCode: code.trim().toUpperCase(),
        eventId,
        guestId,
        guestName: result.guest.name,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      });

      navigate(`/tasting/${eventId}?guestId=${guestId}&name=${guestName}`);
    } catch (err) {
      setError(err.message);
    }
    setLoading(false);
  };

  if (checking) {
    return (
      <>
        <TopBar />
        <div className="page">
          <div className="container-narrow" style={{ margin: '0 auto' }}>
            <div className="loading">
              <div className="spinner" />
              Reconnecting...
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar />
      <div className="page">
        <div className="container-narrow" style={{ margin: '0 auto' }}>
          <div className="card">
            <div style={{ textAlign: 'center', marginBottom: 24 }}>
              <div style={{ fontSize: 48, marginBottom: 8 }}>🥃</div>
              <h1 className="page-title" style={{ marginBottom: 8 }}>Join a Tasting</h1>
              <p className="page-subtitle" style={{ marginBottom: 0 }}>
                Enter the code from your host to join the blind tasting.
              </p>
            </div>
            <form onSubmit={handleJoin}>
              <div className="form-group">
                <label htmlFor="code">Invite Code</label>
                <input
                  id="code"
                  className="form-input"
                  type="text"
                  placeholder="e.g. ABC123"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  maxLength={6}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  style={{ textAlign: 'center', fontSize: 24, letterSpacing: 4, fontFamily: 'monospace' }}
                  autoFocus={!urlCode}
                />
              </div>
              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor="firstName">First name</label>
                  <input
                    id="firstName"
                    className="form-input"
                    type="text"
                    placeholder="e.g. Alan"
                    autoComplete="given-name"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    autoFocus={!!urlCode}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="lastName">Last name</label>
                  <input
                    id="lastName"
                    className="form-input"
                    type="text"
                    placeholder="e.g. Light"
                    autoComplete="family-name"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </div>
              </div>
              <p style={{ fontSize: 12, color: 'var(--rc-gray-500)', marginTop: -8, marginBottom: 12 }}>
                {displayName(firstName, lastName)
                  ? <>Your reviews will show as <strong>{displayName(firstName, lastName)}</strong></>
                  : 'Your reviews show your first name and last initial, e.g. "Alan L."'}
              </p>
              {error && <p className="error-msg">{error}</p>}
              <button
                className="btn btn-primary btn-lg btn-block"
                type="submit"
                disabled={loading || !code.trim() || !!nameProblem}
              >
                {loading ? 'Joining...' : 'Join Tasting'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
