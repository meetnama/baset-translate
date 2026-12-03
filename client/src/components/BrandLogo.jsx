import React from 'react';
import { DEFAULT_APP_NAME } from '../lib/format.js';

export function BrandLogo({ className = 'logo', appName = DEFAULT_APP_NAME, onBrand = false }) {
  if (appName !== DEFAULT_APP_NAME) {
    return <span className={`${className} baset-wordmark`} role="img" aria-label="BasetLoc">BasetL<img src="/basetloc-mark.svg" alt="" />c</span>;
  }
  return (
    <picture className={className}>
      <img
        src={onBrand ? '/lingotrust-logo-dark.png?v=20261012-brand2' : '/lingotrust-logo.png?v=20261012-brand2'}
        alt="LingoTrust"
        width={1024}
        height={190}
        decoding="async"
      />
    </picture>
  );
}
