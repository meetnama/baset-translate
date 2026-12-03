import React, { useState } from 'react';
import { DEFAULT_APP_NAME, productHeading } from '../lib/format.js';
import { api } from '../lib/api.js';
import { BrandLogo } from './BrandLogo.jsx';

export function LoginScreen({ onLoggedIn, appName = DEFAULT_APP_NAME }) {
  const heading = productHeading(appName);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Sign-in failed (HTTP ${res.status}). Check the username and password.`);
      onLoggedIn({ user: data.user, isAdmin: !!data.isAdmin });
    } catch (err) {
      setError(err.message || 'Couldn’t sign in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-shell">
        <aside className="login-aside" aria-hidden="true">
          <div>
            <BrandLogo appName={appName} onBrand />
            <h1>{heading}</h1>
            <p>Upload a file. Get it translated. Download the result.</p>
          </div>
          <div className="login-aside-meta">
            <span>Multi-language</span>
            <span>Secure sign-in</span>
            <span>Download ready</span>
          </div>
        </aside>

        <div className="login-main">
          <section className="card login-card">
            <h2>Sign in</h2>
            <p className="sub">Use the username and password provided to you.</p>
            {error && <div className="error-banner" style={{ marginBottom: 14 }}>{error}</div>}
            <form className="login-form" onSubmit={submit}>
              <label className="field">
                <span>Username</span>
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={busy}
                  required
                />
              </label>
              <label className="field">
                <span>Password</span>
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  required
                />
              </label>
              <div className="actions" style={{ marginTop: 8 }}>
                <button type="submit" className="btn btn-primary" disabled={busy || !username || !password}>
                  {busy ? 'Signing in…' : 'Sign in'}
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>

      <p className="footer-note">{appName || DEFAULT_APP_NAME}</p>
    </div>
  );
}
