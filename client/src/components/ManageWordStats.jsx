import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { formatStatDate } from '../lib/users.js';

export function ManageWordStats() {
  const [summary, setSummary] = useState({ totals: { fileCount: 0, totalWords: 0, jobCount: 0 }, byDate: [] });
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const load = useCallback(async () => {
    const res = await api('/api/word-stats');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Couldn’t load word counts.');
    setSummary({
      totals: data.totals || { fileCount: 0, totalWords: 0, jobCount: 0 },
      byDate: data.byDate || [],
    });
  }, []);

  useEffect(() => {
    load().catch((err) => setError(err.message || 'Couldn’t load word counts.'));
  }, [load]);

  const removePeriod = async () => {
    if (!fromDate || !toDate) {
      setError('Pick a start and end date.');
      return;
    }
    if (!window.confirm(`Delete word counts from ${fromDate} through ${toDate}?`)) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const q = `from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`;
      const res = await api(`/api/word-stats?${q}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Couldn’t delete that period.');
      setSummary({
        totals: data.totals || { fileCount: 0, totalWords: 0, jobCount: 0 },
        byDate: data.byDate || [],
      });
      setInfo(`Removed ${data.removed || 0} record(s).`);
      setFromDate('');
      setToDate('');
    } catch (err) {
      setError(err.message || 'Couldn’t delete that period.');
    } finally {
      setBusy(false);
    }
  };

  const totals = summary.totals || { fileCount: 0, totalWords: 0, jobCount: 0 };

  return (
    <section className="card">
      <h2>Word counts</h2>
      <p className="sub">
        Totals from TMS analysis after each translate job — same numbers as Summary (files) and All → Words.
      </p>
      {error && <div className="error-banner" style={{ marginBottom: 14 }}>{error}</div>}
      {info && <div className="info-banner" style={{ marginBottom: 14 }}>{info}</div>}

      <div className="word-stats-totals">
        <div className="word-stat-pill">
          <span className="label">All time · files</span>
          <strong>{totals.fileCount.toLocaleString()}</strong>
        </div>
        <div className="word-stat-pill">
          <span className="label">All time · words</span>
          <strong>{totals.totalWords.toLocaleString()}</strong>
        </div>
        <div className="word-stat-pill">
          <span className="label">Jobs tracked</span>
          <strong>{totals.jobCount.toLocaleString()}</strong>
        </div>
      </div>

      <div className="word-stats-table-wrap">
        <table className="word-stats-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Summary (files)</th>
              <th>Words (All)</th>
            </tr>
          </thead>
          <tbody>
            {summary.byDate.map((row) => (
              <tr key={row.date}>
                <td>{formatStatDate(row.date)}</td>
                <td>{row.fileCount.toLocaleString()}</td>
                <td>{row.totalWords.toLocaleString()}</td>
              </tr>
            ))}
            {!summary.byDate.length && (
              <tr>
                <td colSpan={3} className="sub">No word counts yet. Run a translate job first.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="word-stats-delete">
        <h3>Delete a period</h3>
        <p className="sub">Remove stored counts for jobs created between two dates (inclusive).</p>
        <div className="word-stats-delete-form">
          <label className="field">
            <span>From</span>
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} disabled={busy} />
          </label>
          <label className="field">
            <span>To</span>
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} disabled={busy} />
          </label>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={removePeriod}>
            Delete period
          </button>
        </div>
      </div>
    </section>
  );
}
