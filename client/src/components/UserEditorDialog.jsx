import React, { useEffect, useState } from 'react';
import { PASSWORD_HINT, validatePasswordClient } from '../lib/passwords.js';
import { processIdFromUser } from '../lib/users.js';

export function UserEditorDialog({
  open,
  mode,
  user,
  customers,
  busy,
  onClose,
  onSave,
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('user');
  const [processId, setProcessId] = useState('all');
  const [wordQuota, setWordQuota] = useState('');
  const [passwordError, setPasswordError] = useState('');

  useEffect(() => {
    if (!open) return;
    setPasswordError('');
    if (mode === 'edit' && user) {
      setUsername(user.username);
      setPassword('');
      setRole(user.role);
      setProcessId(processIdFromUser(user));
      setWordQuota(user.wordQuota ?? '');
    } else {
      setUsername('');
      setPassword('');
      setRole('user');
      setProcessId('all');
      setWordQuota('');
    }
  }, [open, mode, user]);

  if (!open) return null;

  const submit = (e) => {
    e.preventDefault();
    if (mode === 'add' || password) {
      const strength = validatePasswordClient(password, username);
      if (!strength.ok) {
        setPasswordError(strength.error);
        return;
      }
    }
    setPasswordError('');
    onSave({
      username: username.trim(),
      password,
      role,
      processId,
      wordQuota: String(wordQuota).trim() ? Number(wordQuota) : null,
    });
  };

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-editor-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="user-editor-title">{mode === 'edit' ? `Edit ${user?.username || 'user'}` : 'Add user'}</h3>
        <form className="user-editor-form" onSubmit={submit}>
          <label className="field">
            <span>Username</span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={busy || mode === 'edit'}
              required
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span>{mode === 'edit' ? 'New password (optional)' : 'Password'}</span>
            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (passwordError) setPasswordError('');
              }}
              disabled={busy}
              required={mode === 'add'}
              minLength={12}
              autoComplete="new-password"
              aria-invalid={passwordError ? 'true' : undefined}
              aria-describedby="password-policy-hint"
            />
            <span id="password-policy-hint" className="field-hint">
              {PASSWORD_HINT}
            </span>
            {passwordError ? <span className="field-error">{passwordError}</span> : null}
          </label>
          <label className="field">
            <span>Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value)} disabled={busy}>
              <option value="user">User</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          {role !== 'admin' && (
            <>
              <label className="field">
                <span>Process</span>
                <select value={processId} onChange={(e) => setProcessId(e.target.value)} disabled={busy}>
                  <option value="all">All processes</option>
                  <option value="none">No processes assigned</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.mode === 'workflow' ? 'three-step' : 'one pass'})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Word quota</span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  placeholder="Unlimited"
                  value={wordQuota}
                  onChange={(e) => setWordQuota(e.target.value)}
                  disabled={busy}
                  autoComplete="off"
                />
              </label>
            </>
          )}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !username || (mode === 'add' && !password)}
            >
              {mode === 'edit' ? 'Save changes' : 'Add user'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
