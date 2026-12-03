import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { allowedIdsFromProcess, userSummaryLine } from '../lib/users.js';
import { UserEditorDialog } from './UserEditorDialog.jsx';

export function ManageUsers() {
  const [users, setUsers] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState('add');
  const [editingUser, setEditingUser] = useState(null);

  const load = useCallback(async () => {
    const [usersRes, custRes] = await Promise.all([api('/api/users'), api('/api/customers')]);
    const usersData = await usersRes.json().catch(() => ({}));
    const custData = await custRes.json().catch(() => ({}));
    if (!usersRes.ok) throw new Error(usersData.error || 'Couldn’t load users.');
    if (!custRes.ok) throw new Error(custData.error || 'Couldn’t load customers.');
    setUsers(usersData.users || []);
    setCustomers(custData.customers || []);
  }, []);

  useEffect(() => {
    load().catch((err) => setError(err.message || 'Couldn’t load users.'));
  }, [load]);

  const openAdd = () => {
    setEditingUser(null);
    setDialogMode('add');
    setDialogOpen(true);
    setError('');
  };

  const openEdit = (u) => {
    setEditingUser(u);
    setDialogMode('edit');
    setDialogOpen(true);
    setError('');
  };

  const closeDialog = () => {
    if (busy) return;
    setDialogOpen(false);
    setEditingUser(null);
  };

  const saveUser = async ({ username, password, role, processId, wordQuota }) => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (dialogMode === 'add') {
        const res = await api('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            password,
            role,
            allowedCustomerIds: role === 'admin' ? null : allowedIdsFromProcess(processId),
            wordQuota: role === 'admin' ? null : wordQuota,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Couldn’t add user.');
        setInfo(`Added ${data.username}.`);
      } else {
        const payload = {
          role,
          allowedCustomerIds: role === 'admin' ? null : allowedIdsFromProcess(processId),
          wordQuota: role === 'admin' ? null : wordQuota,
        };
        if (password) payload.password = password;
        const res = await api(`/api/users/${encodeURIComponent(editingUser.username)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Couldn’t update user.');
        setInfo(`Updated ${editingUser.username}.`);
      }
      setDialogOpen(false);
      setEditingUser(null);
      await load();
    } catch (err) {
      setError(err.message || 'Couldn’t save user.');
    } finally {
      setBusy(false);
    }
  };

  const removeUser = async (name) => {
    if (!window.confirm(`Remove user “${name}”?`)) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await api(`/api/users/${encodeURIComponent(name)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Couldn’t remove user.');
      setInfo(`Removed ${name}.`);
      await load();
    } catch (err) {
      setError(err.message || 'Couldn’t remove user.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="card-head-row">
        <div>
          <h2>Manage users</h2>
          <p className="sub">Add accounts or edit role, process, and word quota in one place.</p>
        </div>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={openAdd}>
          Add user
        </button>
      </div>
      {error && <div className="error-banner" style={{ marginBottom: 14 }}>{error}</div>}
      {info && <p className="sub" style={{ color: 'var(--ok)', marginBottom: 14 }}>{info}</p>}

      <div className="files" style={{ marginTop: 8 }}>
        {users.map((u) => (
          <div key={u.username} className="file-row">
            <div className="file-ic">{u.role === 'admin' ? 'ADM' : 'USR'}</div>
            <div className="file-meta">
              <div className="nm">{u.username}</div>
              <div className="mt">{userSummaryLine(u, customers)}</div>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '8px 12px' }}
              disabled={busy}
              onClick={() => openEdit(u)}
            >
              Edit
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '8px 12px' }}
              disabled={busy}
              onClick={() => removeUser(u.username)}
            >
              Remove
            </button>
          </div>
        ))}
        {!users.length && <p className="sub">No users yet.</p>}
      </div>

      <UserEditorDialog
        open={dialogOpen}
        mode={dialogMode}
        user={editingUser}
        customers={customers}
        busy={busy}
        onClose={closeDialog}
        onSave={saveUser}
      />
    </section>
  );
}
