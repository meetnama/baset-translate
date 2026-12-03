import React from 'react';
import { userInitials } from '../lib/users.js';

export function UserAvatar({ name, hasAvatar, rev, busy, onPick, onRemove, onBroken }) {
  return (
    <span className="user-avatar-wrap">
      <label className="user-avatar-btn">
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={onPick}
          disabled={busy}
        />
        <span className="user-avatar" title={name}>
          {hasAvatar ? (
            <img src={`/api/me/avatar?v=${rev}`} alt="" onError={onBroken} />
          ) : (
            userInitials(name)
          )}
        </span>
      </label>
      <button
        type="button"
        className="user-avatar-change"
        onClick={(e) => e.currentTarget.previousElementSibling.querySelector('input')?.click()}
        disabled={busy}
      >
        {hasAvatar ? 'Change photo' : 'Upload photo'}
      </button>
      {hasAvatar && (
        <button type="button" className="user-avatar-change" onClick={onRemove} disabled={busy}>
          Remove photo
        </button>
      )}
    </span>
  );
}
