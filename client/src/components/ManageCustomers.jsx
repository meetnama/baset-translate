import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';

export function ManageCustomers() {
  const empty = { name: '', hint: '', templateUid: '', mode: 'single' };
  const [customers, setCustomers] = useState([]);
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const load = useCallback(async () => {
    const res = await api('/api/customers');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Couldn’t load customers.');
    setCustomers(data.customers || []);
  }, []);

  useEffect(() => {
    load().catch((err) => setError(err.message || 'Couldn’t load customers.'));
  }, [load]);

  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const url = editId ? `/api/customers/${encodeURIComponent(editId)}` : '/api/customers';
      const res = await api(url, {
        method: editId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Couldn’t save customer.');
      setForm(empty);
      setEditId('');
      setInfo(editId ? `Updated ${data.name}.` : `Added ${data.name}.`);
      await load();
    } catch (err) {
      setError(err.message || 'Couldn’t save customer.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (c) => {
    setEditId(c.id);
    setForm({
      name: c.name || '',
      hint: c.hint || '',
      templateUid: c.templateUid || '',
      mode: c.mode === 'workflow' ? 'workflow' : 'single',
    });
    setInfo('');
    setError('');
  };

  const removeCustomer = async (c) => {
    if (!window.confirm(`Remove customer “${c.name}”?`)) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await api(`/api/customers/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Couldn’t remove customer.');
      if (editId === c.id) {
        setEditId('');
        setForm(empty);
      }
      setInfo(`Removed ${c.name}.`);
      await load();
    } catch (err) {
      setError(err.message || 'Couldn’t remove customer.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>Customers</h2>
      <p className="sub">
        Name shown on screen, plus which translation template to run. Set memory, terms, and writing rules in your translation setup first, then paste that template ID here.
      </p>
      {error && <div className="error-banner" style={{ marginBottom: 14 }}>{error}</div>}
      {info && <p className="sub" style={{ color: 'var(--ok)', marginBottom: 14 }}>{info}</p>}

      <form className="user-admin-form customer-admin-form" onSubmit={save}>
        <label className="field">
          <span>Name</span>
          <input
            type="text"
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            disabled={busy}
            required
          />
        </label>
        <label className="field">
          <span>Template ID</span>
          <input
            type="text"
            value={form.templateUid}
            onChange={(e) => setForm((p) => ({ ...p, templateUid: e.target.value }))}
            disabled={busy}
            required
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span>Process</span>
          <select
            value={form.mode}
            onChange={(e) => setForm((p) => ({ ...p, mode: e.target.value }))}
            disabled={busy}
          >
            <option value="single">One pass</option>
            <option value="workflow">Three-step</option>
          </select>
        </label>
        <div className="field user-admin-actions">
          <span>&nbsp;</span>
          <button type="submit" className="btn btn-primary" disabled={busy || !form.name || !form.templateUid}>
            {editId ? 'Save' : 'Add customer'}
          </button>
        </div>
        <label className="field" style={{ gridColumn: '1 / -1' }}>
          <span>Short note (optional)</span>
          <input
            type="text"
            value={form.hint}
            onChange={(e) => setForm((p) => ({ ...p, hint: e.target.value }))}
            disabled={busy}
            placeholder="Shown under the customer name"
          />
        </label>
      </form>
      {editId && (
        <div className="actions" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => { setEditId(''); setForm(empty); }}
          >
            Cancel edit
          </button>
        </div>
      )}

      <div className="files" style={{ marginTop: 16 }}>
        {customers.map((c) => (
          <div className="file-row" key={c.id}>
            <div className="file-ic">{c.mode === 'workflow' ? '3S' : '1P'}</div>
            <div className="file-meta">
              <div className="nm">{c.name}</div>
              <div className="mt">{c.mode === 'workflow' ? 'Three-step' : 'One pass'} · template {c.templateUid}</div>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '8px 12px' }}
              disabled={busy}
              onClick={() => startEdit(c)}
            >
              Edit
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '8px 12px' }}
              disabled={busy}
              onClick={() => removeCustomer(c)}
            >
              Remove
            </button>
          </div>
        ))}
        {!customers.length && <p className="sub">No customers yet.</p>}
      </div>
    </section>
  );
}
