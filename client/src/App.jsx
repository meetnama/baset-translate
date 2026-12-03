import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_APP_NAME, productHeading, checkUploadFiles } from './lib/format.js';
import { rememberRun, forgetRun, recalledRunId, POLL_MAX_FAILURES } from './lib/runs.js';
import { api } from './lib/api.js';
import { UserAvatar } from './components/UserAvatar.jsx';
import { BrandLogo } from './components/BrandLogo.jsx';
import { useSmoothProgress } from './hooks/useSmoothProgress.js';
import { LoginScreen } from './components/LoginScreen.jsx';
import { ManageUsers } from './components/ManageUsers.jsx';
import { ManageCustomers } from './components/ManageCustomers.jsx';
import { ManageWordStats } from './components/ManageWordStats.jsx';
import { TranslateView } from './components/TranslateView.jsx';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [user, setUser] = useState(null);
  const [hasAvatar, setHasAvatar] = useState(false);
  const [avatarRev, setAvatarRev] = useState(0);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [meta, setMeta] = useState({
    languages: [],
    fileExtensions: [],
    maxUploadMb: 50,
    customers: [],
    setups: [],
    defaultCustomer: 'premium-ai',
    defaultSetup: 'premium-ai',
  });
  const [customerId, setCustomerId] = useState('premium-ai');
  const [metaError, setMetaError] = useState('');
  const [fileNote, setFileNote] = useState('');
  const [files, setFiles] = useState([]);
  const [sourceLang, setSourceLang] = useState('en');
  const [targetLangs, setTargetLangs] = useState(['ar']);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [sourceQuery, setSourceQuery] = useState('');
  const [targetOpen, setTargetOpen] = useState(false);
  const [targetQuery, setTargetQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(null);
  const [error, setError] = useState('');
  const [pollNote, setPollNote] = useState('');
  const [wordQuota, setWordQuota] = useState(null);
  const [appName, setAppName] = useState(DEFAULT_APP_NAME);
  const inputRef = useRef(null);
  const pollRef = useRef(null);
  const sourceDropRef = useRef(null);
  const targetDropRef = useRef(null);

  const signedIn = !authRequired || !!user;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api('/api/me');
        const data = await res.json();
        if (cancelled) return;
        setAuthRequired(!!data.authRequired);
        setUser(data.user || null);
        setHasAvatar(!!data.hasAvatar);
        setIsAdmin(!!data.isAdmin);
        setWordQuota(data.wordQuota || null);
        if (data.appName) setAppName(data.appName);
      } catch {
        if (!cancelled) setAuthRequired(false);
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const name = appName || DEFAULT_APP_NAME;
    document.title = name;
    document.documentElement.dataset.product = name === DEFAULT_APP_NAME ? 'default' : 'custom';
  }, [appName]);

  // Local: keep server alive while this tab is open; stop it when the tab/window closes.
  // Grace on the server cancels exit if we come back quickly (refresh / React remount).
  useEffect(() => {
    const ping = () => {
      fetch('/api/heartbeat', { method: 'POST', credentials: 'include', keepalive: true }).catch(() => {});
    };
    ping();
    const id = setInterval(ping, 3000);
    const onVis = () => {
      if (document.visibilityState === 'visible') ping();
    };
    document.addEventListener('visibilitychange', onVis);
    const shutdown = () => {
      try {
        navigator.sendBeacon('/api/shutdown');
      } catch {
        fetch('/api/shutdown', { method: 'POST', keepalive: true }).catch(() => {});
      }
    };
    window.addEventListener('pagehide', shutdown);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', shutdown);
    };
  }, []);

  const refreshQuota = useCallback(async () => {
    try {
      const res = await api('/api/me');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.wordQuota) setWordQuota(data.wordQuota);
    } catch {
      /* ignore */
    }
  }, []);

  const stopPolling = useCallback(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);

  /** Check one run until it ends. Short connection drops are retried, not fatal. */
  const pollRun = useCallback((id) => {
    stopPolling();
    let failures = 0;
    const transient = (message) => {
      failures += 1;
      if (failures >= POLL_MAX_FAILURES) {
        stopPolling();
        setBusy(false);
        setPollNote('');
        setError(message);
        return;
      }
      setPollNote('Lost contact with the server. Retrying…');
    };
    pollRef.current = setInterval(async () => {
      let s;
      let body;
      try {
        s = await api(`/api/translate/${id}`);
        body = await s.json().catch(() => ({}));
      } catch {
        transient('Lost contact with the server. The translation may still be running: reload the page to check again.');
        return;
      }
      if (s.status === 401) {
        stopPolling();
        setBusy(false);
        setPollNote('');
        setUser(null);
        setIsAdmin(false);
        return;
      }
      if (s.status >= 500) {
        transient(body.error || `Couldn’t check translation progress (HTTP ${s.status}).`);
        return;
      }
      failures = 0;
      setPollNote('');
      if (!s.ok) {
        stopPolling();
        setBusy(false);
        if (s.status === 404) forgetRun();
        setError(body.error || `Couldn’t check translation progress (HTTP ${s.status}).`);
        return;
      }
      setRun(body);
      if (body.status === 'completed' || body.status === 'failed') {
        stopPolling();
        setBusy(false);
        refreshQuota();
      }
    }, 1200);
  }, [stopPolling, refreshQuota]);

  // After a reload or a restart, show the last run again (and keep following it if it still runs).
  useEffect(() => {
    if (!authReady || !signedIn) return undefined;
    const id = recalledRunId(user);
    if (!id) return undefined;
    let cancelled = false;
    api(`/api/translate/${id}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (cancelled) return;
        if (!r.ok) {
          if (r.status === 404) forgetRun();
          return;
        }
        setRun(body);
        if (body.status === 'queued' || body.status === 'processing') {
          setBusy(true);
          pollRun(id);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [authReady, signedIn, user, pollRun]);

  useEffect(() => {
    if (!signedIn) return undefined;
    let cancelled = false;
    api('/api/meta')
      .then(async (r) => {
        const data = await r.json();
        if (r.status === 401) {
          setUser(null);
          setIsAdmin(false);
          throw new Error('Please sign in.');
        }
        if (data.error) throw new Error(data.error);
        if (cancelled) return;
        setMeta(data);
        if (data.wordQuota) setWordQuota(data.wordQuota);
        const list = data.customers || data.setups || [];
        const preferred = data.defaultCustomer || data.defaultSetup;
        const nextId = list.some((s) => s.id === preferred)
          ? preferred
          : (list[0]?.id || '');
        setCustomerId(nextId);
        const codes = (data.languages || []).map((l) => l.code);
        const src = codes.includes('en') ? 'en' : (codes[0] || 'en');
        setSourceLang(src);
        if (codes.includes('ar') && 'ar' !== src) setTargetLangs(['ar']);
        else {
          const fallback = codes.find((c) => c !== src);
          setTargetLangs(fallback ? [fallback] : []);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err?.message === 'Please sign in.') {
          setMetaError('Your sign-in expired. Sign in again.');
          return;
        }
        setMetaError(err?.message || 'Couldn’t load the language list. Refresh the page.');
      });
    return () => { cancelled = true; };
  }, [signedIn, showAdmin]);

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
  }, []);

  useEffect(() => {
    if (!targetOpen && !sourceOpen) return undefined;
    const onDoc = (e) => {
      if (targetOpen && targetDropRef.current && !targetDropRef.current.contains(e.target)) {
        setTargetOpen(false);
        setTargetQuery('');
      }
      if (sourceOpen && sourceDropRef.current && !sourceDropRef.current.contains(e.target)) {
        setSourceOpen(false);
        setSourceQuery('');
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setTargetOpen(false);
        setTargetQuery('');
        setSourceOpen(false);
        setSourceQuery('');
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [targetOpen, sourceOpen]);

  const accept = useMemo(
    () => (meta.fileExtensions || []).map((e) => `.${e}`).join(','),
    [meta.fileExtensions]
  );

  const previewFormats = useMemo(
    () => (meta.fileExtensions || []).slice(0, 8),
    [meta.fileExtensions]
  );
  const customerOptions = meta.customers || meta.setups || [];
  const noCustomer = customerOptions.length === 0;

  const addFiles = useCallback((list) => {
    const { next, skipped } = checkUploadFiles(list, meta.fileExtensions);
    if (skipped.length) {
      setFileNote(`Skipped: ${skipped.join('; ')}`);
    } else {
      setFileNote('');
    }
    if (next.length) setFiles((prev) => [...prev, ...next]);
  }, [meta.fileExtensions]);

  const onDrop = (e) => {
    e.preventDefault();
    e.currentTarget.classList.remove('drag');
    if (busy) return;
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  };

  const quotaBlocked = wordQuota && !wordQuota.unlimited && wordQuota.exhausted;
  const quotaPct = wordQuota && !wordQuota.unlimited && wordQuota.limit
    ? Math.min(100, Math.round((wordQuota.used / wordQuota.limit) * 100))
    : 0;

  const startTranslate = async () => {
    if (!files.length || busy || quotaBlocked || noCustomer || !customerId) return;
    const checked = checkUploadFiles(files.map((f) => f.file), meta.fileExtensions);
    if (checked.skipped.length) {
      setFileNote(`Fix these files first: ${checked.skipped.join('; ')}`);
      setFiles(checked.next);
      if (!checked.next.length) return;
    }
    const toSend = checked.next.length ? checked.next : files;
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    setBusy(true);
    setError('');
    setRun(null);
    try {
      const fd = new FormData();
      toSend.forEach((f) => fd.append('files', f.file));
      fd.append('sourceLang', sourceLang);
      fd.append('targetLangs', JSON.stringify(targetLangs));
      fd.append('setupId', customerId);
      fd.append('customerId', customerId);
      const res = await api('/api/translate', { method: 'POST', body: fd });
      const data = await res.json();
      if (res.status === 401) {
        setUser(null);
        setIsAdmin(false);
        throw new Error('Please sign in.');
      }
      if (!res.ok) {
        if (data.wordQuota) setWordQuota(data.wordQuota);
        throw new Error(data.error || `Couldn’t start translation (HTTP ${res.status}).`);
      }
      setRun(data);
      rememberRun(data.id, user);
      pollRun(data.id);
    } catch (err) {
      setBusy(false);
      setError(err.message || 'Translation stopped, and no reason was returned.');
    }
  };

  const startNewTranslate = () => {
    forgetRun();
    setFiles([]);
    setRun(null);
    setError('');
    setPollNote('');
    setFileNote('');
    setBusy(false);
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const uploadAvatar = async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setAvatarBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const res = await api('/api/me/avatar', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Couldn’t save the photo (HTTP ${res.status}).`);
      setHasAvatar(true);
      setAvatarRev((n) => n + 1);
    } catch (err) {
      setError(err.message || 'Couldn’t save the photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const removeAvatar = async () => {
    setAvatarBusy(true);
    setError('');
    try {
      const res = await api('/api/me/avatar', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Couldn’t remove the photo (HTTP ${res.status}).`);
      setHasAvatar(false);
      setAvatarRev((n) => n + 1);
    } catch (err) {
      setError(err.message || 'Couldn’t remove the photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const logout = async () => {
    startNewTranslate();
    try {
      await api('/api/logout', { method: 'POST' });
    } catch {
      /* ignore */
    }
    setUser(null);
    setHasAvatar(false);
    setIsAdmin(false);
    setShowAdmin(false);
  };

  const translating = busy || (run && run.status === 'processing') || (run && run.status === 'queued');
  const runInProgress = run && (run.status === 'queued' || run.status === 'processing');
  const runCompleted = run?.status === 'completed';
  const smoothProgress = useSmoothProgress(run?.progress, {
    active: !!runInProgress,
    done: runCompleted,
  });

  const targetOptions = useMemo(
    () => (meta.languages || []).filter((l) => l.code !== sourceLang),
    [meta.languages, sourceLang]
  );

  const filteredTargets = useMemo(() => {
    const q = targetQuery.trim().toLowerCase();
    if (!q) return targetOptions;
    return targetOptions.filter(
      (l) => l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q)
    );
  }, [targetOptions, targetQuery]);

  const filteredSources = useMemo(() => {
    const q = sourceQuery.trim().toLowerCase();
    const list = meta.languages || [];
    if (!q) return list;
    return list.filter(
      (l) => l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q)
    );
  }, [meta.languages, sourceQuery]);

  const sourceName = useMemo(
    () => (meta.languages || []).find((l) => l.code === sourceLang)?.name || sourceLang,
    [meta.languages, sourceLang]
  );

  const shownTargets = useMemo(() => {
    return targetLangs.slice(0, 2).map((code) => ({
      code,
      name: targetOptions.find((l) => l.code === code)?.name || code,
    }));
  }, [targetLangs, targetOptions]);

  const setSource = (code) => {
    setSourceLang(code);
    setTargetLangs((prev) => prev.filter((c) => c !== code));
    setTargetOpen(false);
    setTargetQuery('');
    setSourceOpen(false);
    setSourceQuery('');
  };

  const toggleTarget = (code) => {
    setTargetLangs((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  if (!authReady) {
    return (
      <div className="loading-screen" aria-busy="true" aria-label="Loading">
        <div className="loading-skeleton">
          <div className="skel lg" />
          <div className="skel md" />
          <div className="skel sm" />
        </div>
      </div>
    );
  }

  if (authRequired && !user) {
    return (
      <LoginScreen
        appName={appName}
        onLoggedIn={({ user: u, isAdmin: admin }) => {
          setUser(u);
          setIsAdmin(!!admin);
          setMetaError('');
          setError('');
          api('/api/me')
            .then((r) => r.json())
            .then((data) => {
              if (data.wordQuota) setWordQuota(data.wordQuota);
              setHasAvatar(!!data.hasAvatar);
            })
            .catch(() => {});
        }}
      />
    );
  }

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <BrandLogo appName={appName} />
          <div>
            <h1>{productHeading(appName)}</h1>
            <p>Upload a file. Get it translated. Download the result.</p>
          </div>
        </div>
        {authRequired && user && (
          <div className="auth-bar">
            <span className="auth-user">{user}{isAdmin ? ' · admin' : ''}</span>
            {isAdmin && (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: '8px 12px' }}
                onClick={() => setShowAdmin((v) => !v)}
              >
                {showAdmin ? 'Back to translate' : 'Manage'}
              </button>
            )}
            <button type="button" className="btn btn-ghost" style={{ padding: '8px 12px' }} onClick={logout}>
              Sign out
            </button>
            <UserAvatar
              name={user}
              hasAvatar={hasAvatar}
              rev={avatarRev}
              busy={avatarBusy}
              onPick={uploadAvatar}
              onRemove={removeAvatar}
              onBroken={() => setHasAvatar(false)}
            />
          </div>
        )}
      </header>

      {showAdmin && isAdmin ? (
        <>
          <ManageWordStats />
          <ManageCustomers />
          <ManageUsers />
        </>
      ) : (
        <TranslateView
          {...{
            error,
            metaError,
            fileNote,
            pollNote,
            wordQuota,
            isAdmin,
            quotaBlocked,
            quotaPct,
            noCustomer,
            customerOptions,
            customerId,
            translating,
            setCustomerId,
            sourceDropRef,
            sourceOpen,
            setSourceOpen,
            setTargetOpen,
            setTargetQuery,
            setSourceQuery,
            sourceLang,
            sourceName,
            sourceQuery,
            filteredSources,
            setSource,
            targetDropRef,
            targetLangs,
            targetOpen,
            shownTargets,
            targetQuery,
            filteredTargets,
            toggleTarget,
            meta,
            inputRef,
            onDrop,
            accept,
            addFiles,
            previewFormats,
            files,
            setFiles,
            run,
            startTranslate,
            smoothProgress,
            startNewTranslate,
          }}
        />
      )}

      <p className="footer-note">{appName || DEFAULT_APP_NAME}</p>
    </div>
  );
}
