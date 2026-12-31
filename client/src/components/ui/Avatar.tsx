'use client';

import React, { useEffect, useState } from 'react';
import { assetUrl, initials } from '@/lib/api';

/** The signed-in person's photo, or their initials. */
export function Avatar({ user, className = '' }: { user: any; className?: string }) {
  const [failed, setFailed] = useState(false);
  const src = user?.profile_photo_available
    ? `${assetUrl('/account/profile/photo')}?v=${user.photo_version || '1'}`
    : user?.avatar_url || null;
  useEffect(() => setFailed(false), [src]);
  return (
    <span className={`avatar ${className}`.trim()}>
      {src && !failed ? (
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden="true">{initials(user.full_name)}</span>
      )}
    </span>
  );
}
