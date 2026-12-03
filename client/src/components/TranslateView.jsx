import React from 'react';
import { bytes, extOf } from '../lib/format.js';
import { LangName } from './Lang.jsx';

export function TranslateView({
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
}) {
  return (
    <>
    {(error || metaError || fileNote || pollNote) && (
      <div className="error-banner">{error || metaError || fileNote || pollNote}</div>
    )}

    {wordQuota && !wordQuota.unlimited && !isAdmin && (
      <section className="card quota-card">
        <h2>Word quota</h2>
        <p className="sub">
          {quotaBlocked
            ? 'You’ve used your word allowance. Contact admin for more.'
            : `${wordQuota.remaining.toLocaleString()} words left of ${wordQuota.limit.toLocaleString()}.`}
        </p>
        <div className="progress-wrap">
          <div className="progress-label">
            <span>Used</span>
            <span>{wordQuota.used.toLocaleString()} / {wordQuota.limit.toLocaleString()}</span>
          </div>
          <div className="progress-bar">
            <i className={quotaBlocked ? 'quota-full' : ''} style={{ width: `${quotaPct}%` }} />
          </div>
        </div>
      </section>
    )}

    {noCustomer ? (
      <section className="card">
        <h2>Template Type</h2>
        <p className="sub">No process is assigned to this account. Ask an admin to assign one before you translate.</p>
      </section>
    ) : (
      <section className="card">
        <h2>Template Type</h2>
        <p className="sub">
          Hit the template tailored to your required workflow, selected package, and project expectations.
        </p>
        <div className="setup-grid">
          {customerOptions.map((s) => {
            const on = customerId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                className={`setup-option${on ? ' on' : ''}`}
                disabled={translating || customerOptions.length === 1}
                aria-pressed={on}
                onClick={() => setCustomerId(s.id)}
              >
                <strong>{s.name || s.label}</strong>
                <span>{s.hint}</span>
              </button>
            );
          })}
        </div>
      </section>
    )}

    <section className="card">
      <h2>Languages</h2>
      <p className="sub">Pick the source language and one or more target languages.</p>
      <div className="row langs-row">
        <div className="field" ref={sourceDropRef}>
          <span>From</span>
          <div className={`multi-select${sourceOpen ? ' open' : ''}${translating ? ' disabled' : ''}`}>
            <button
              type="button"
              className="multi-select-trigger"
              disabled={translating}
              aria-haspopup="listbox"
              aria-expanded={sourceOpen}
              onClick={() => {
                if (translating) return;
                setSourceOpen((o) => !o);
                setTargetOpen(false);
                setTargetQuery('');
                if (sourceOpen) setSourceQuery('');
              }}
            >
              <LangName code={sourceLang} name={sourceName} />
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {sourceOpen && (
              <div className="multi-select-panel" role="listbox">
                <input
                  className="multi-select-search"
                  type="search"
                  placeholder="Search languages…"
                  value={sourceQuery}
                  autoFocus
                  onChange={(e) => setSourceQuery(e.target.value)}
                />
                <div className="multi-select-list">
                  {filteredSources.map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      role="option"
                      aria-selected={l.code === sourceLang}
                      className={`multi-select-option${l.code === sourceLang ? ' on' : ''}`}
                      onClick={() => setSource(l.code)}
                    >
                      <LangName code={l.code} name={l.name} />
                    </button>
                  ))}
                  {!filteredSources.length && (
                    <p className="lang-empty">No languages match.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="field" ref={targetDropRef}>
          <span>To{targetLangs.length ? ` · ${targetLangs.length} selected` : ''}</span>
          <div className={`multi-select${targetOpen ? ' open' : ''}${translating ? ' disabled' : ''}`}>
            <button
              type="button"
              className="multi-select-trigger"
              disabled={translating}
              aria-haspopup="listbox"
              aria-expanded={targetOpen}
              onClick={() => {
                if (translating) return;
                setTargetOpen((o) => !o);
                setSourceOpen(false);
                setSourceQuery('');
                if (targetOpen) setTargetQuery('');
              }}
            >
              {targetLangs.length ? (
                <span className="lang-summary">
                  {shownTargets.map((item) => (
                    <LangName key={item.code} code={item.code} name={item.name} />
                  ))}
                  {targetLangs.length > 2 && <span className="lang-more">+{targetLangs.length - 2}</span>}
                </span>
              ) : (
                <span className="placeholder">Select languages…</span>
              )}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {targetOpen && (
              <div className="multi-select-panel" role="listbox" aria-multiselectable="true">
                <input
                  className="multi-select-search"
                  type="search"
                  placeholder="Search languages…"
                  value={targetQuery}
                  autoFocus
                  onChange={(e) => setTargetQuery(e.target.value)}
                />
                <div className="multi-select-list">
                  {filteredTargets.map((l) => {
                    const checked = targetLangs.includes(l.code);
                    return (
                      <label key={l.code} className={`multi-select-option${checked ? ' on' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTarget(l.code)}
                        />
                        <LangName code={l.code} name={l.name} />
                      </label>
                    );
                  })}
                  {!filteredTargets.length && (
                    <p className="lang-empty">No languages match.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>

    <section className="card">
      <h2>Files</h2>
      <p className="sub">
        Supported formats match our translation engine
        {meta.maxUploadMb ? ` · up to ${meta.maxUploadMb} MB each` : ''}.
      </p>
      <div
        className="drop"
        onClick={() => !translating && inputRef.current?.click()}
        onDragEnter={(e) => { e.preventDefault(); e.currentTarget.classList.add('drag'); }}
        onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('drag'); }}
        onDragLeave={(e) => { e.preventDefault(); e.currentTarget.classList.remove('drag'); }}
        onDrop={onDrop}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept={accept}
          disabled={translating}
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ margin: '0 auto', color: 'var(--brand)' }}>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <path d="M17 8l-5-5-5 5" />
          <path d="M12 3v12" />
        </svg>
        <h3>Drop files here or click to browse</h3>
        <p>Office Documents, CAT Tool Files, DTP Files, Bilingual Files, Subtitle Files, and Localization Packages</p>
        <div className="formats">
          {previewFormats.map((f) => (
            <span className="fmt" key={f}>{f}</span>
          ))}
          {(meta.fileExtensions || []).length > previewFormats.length && (
            <span className="fmt">+more</span>
          )}
        </div>
      </div>

      {files.length > 0 && (
        <div className="files">
          {files.map((f) => (
            <div className="file-row" key={f.id}>
              <div className="file-ic">{extOf(f.name).slice(0, 4).toUpperCase()}</div>
              <div className="file-meta">
                <div className="nm">{f.name}</div>
                <div className="mt">{bytes(f.size)}</div>
              </div>
              {!translating && (
                <button className="xbtn" type="button" aria-label="Remove" onClick={() => setFiles((p) => p.filter((x) => x.id !== f.id))}>
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!files.length || translating || !targetLangs.length || quotaBlocked || noCustomer || !customerId || !!(run && (run.status === 'completed' || run.status === 'failed'))}
          onClick={startTranslate}
        >
          {translating ? 'Translating…' : 'Translate'}
        </button>
      </div>
    </section>

    {run && (
      <section className="card">
        <h2>Progress</h2>
        <p className="sub">
          {run.status === 'completed'
            ? 'Done — download your files below.'
            : run.status === 'failed'
              ? ((run.files || []).map((f) => f.error).filter(Boolean).join(' ')
                || 'The translation failed, and no reason was returned.')
              : 'Working on your files…'}
        </p>
        <div className="progress-wrap">
          <div className="progress-label">
            <span>{run.status === 'completed' ? 'Complete' : 'Translating'}</span>
            <span>{smoothProgress}%</span>
          </div>
          <div className="progress-bar"><i style={{ width: `${smoothProgress}%` }} /></div>
        </div>

        <div className="files" style={{ marginTop: 16 }}>
          {(run.files || []).map((f) => (
            <div key={f.id} style={{ marginBottom: 12 }}>
              <div className="file-row">
                <div className="file-ic">{extOf(f.name).slice(0, 4).toUpperCase()}</div>
                <div className="file-meta">
                  <div className="nm">{f.name}</div>
                  <div className="mt">
                    {f.error
                      || (run.singleStep
                        ? (f.downloadName || 'Ready')
                        : (f.downloads?.length
                          ? `${f.downloads.length} ${f.downloads.length === 1 ? 'file' : 'versions'}`
                          : f.downloadName || '—'))}
                  </div>
                </div>
                <span className={`status-pill ${f.status}`}>{f.status}</span>
              </div>
              {f.status === 'ready' && (f.downloads?.length > 1 && !run.singleStep ? (
                <div className="files" style={{ marginTop: 8, marginLeft: 8 }}>
                  {f.downloads.map((d) => (
                    <div className="file-row" key={d.id}>
                      <div className="file-ic">W{d.step}</div>
                      <div className="file-meta">
                        <div className="nm">{d.name}</div>
                        <div className="mt">{d.stepName || `Step ${d.step}`}{d.lang ? ` · ${d.lang}` : ''}</div>
                      </div>
                      <a
                        className="btn btn-ghost"
                        style={{ padding: '8px 12px', textDecoration: 'none' }}
                        href={`/api/translate/${run.id}/files/${f.id}/download?downloadId=${encodeURIComponent(d.id)}`}
                      >
                        Download
                      </a>
                    </div>
                  ))}
                </div>
              ) : f.status === 'ready' ? (
                <div className="actions" style={{ marginTop: 8 }}>
                  <a className="btn btn-ghost" style={{ padding: '8px 12px', textDecoration: 'none' }} href={`/api/translate/${run.id}/files/${f.id}/download`}>
                    Download
                  </a>
                </div>
              ) : null)}
            </div>
          ))}
        </div>

        <div className="actions" style={{ marginTop: 16 }}>
          {run.files?.some((f) => f.status === 'ready') &&
            (run.files.filter((f) => f.status === 'ready').reduce((n, f) => n + Math.max(f.downloads?.length || 0, 1), 0) > 1) && (
            <a className="btn btn-primary" style={{ textDecoration: 'none' }} href={`/api/translate/${run.id}/download-all`}>
              Download all
            </a>
          )}
          {(run.status === 'completed' || run.status === 'failed') && (
            <button type="button" className="btn btn-primary" onClick={startNewTranslate}>
              New translate
            </button>
          )}
        </div>
      </section>
    )}

      </>
  );
}
