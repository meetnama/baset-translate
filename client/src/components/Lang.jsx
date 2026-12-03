import React from 'react';
import { flagIso } from '../lib/flags.js';

export function LangFlag({ code }) {
  const iso = flagIso(code);
  if (!iso) return null;
  return <span className={`lang-flag fi fi-${iso}`} aria-hidden="true" />;
}

export function LangName({ code, name }) {
  return (
    <span className="lang-name">
      <LangFlag code={code} />
      <span>{name}</span>
    </span>
  );
}
