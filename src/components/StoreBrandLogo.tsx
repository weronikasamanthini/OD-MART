import React, { useState } from 'react';
import { Store } from 'lucide-react';
import { OdMartLogo } from './OdMartLogo';
import { SahanyaLogo } from './SahanyaLogo';
import { cleanPhoneDigits, PRIMARY_STORE_PHONE, SHARED_STORE_PHONE } from '../utils/storage';

interface StoreBrandLogoProps {
  storePhone?: string | null;
  logoUrl?: string | null;
  storeName?: string | null;
  className?: string;
  iconClassName?: string;
}

/**
 * Renders the appropriate logo for a store or the OD MART Master App:
 * - 0761402409 -> OD MART Master App Logo (unless a custom logo was explicitly uploaded)
 * - 0777535270 -> Sahanya Cool House Logo (registered store; unless custom logo uploaded)
 * - Other registered stores -> Custom uploaded logoUrl, or clean Store badge fallback
 */
export const StoreBrandLogo: React.FC<StoreBrandLogoProps> = ({
  storePhone,
  logoUrl,
  storeName,
  className = 'w-full h-full',
  iconClassName = 'w-5 h-5 text-emerald-400',
}) => {
  const [imgError, setImgError] = useState(false);
  const cleanPhone = cleanPhoneDigits(storePhone);
  const cleanLogo = (logoUrl || '').trim();

  const isCustomUploadedLogo =
    Boolean(cleanLogo) &&
    cleanLogo !== '/sahanya_logo.png' &&
    cleanLogo !== '/sahanya_logo.svg' &&
    cleanLogo !== '/odmart_logo.svg' &&
    cleanLogo !== '/assets/aistudio/image_10ea051__1__2926d5ad.jpg' &&
    !imgError;

  if (isCustomUploadedLogo) {
    return (
      <img
        src={cleanLogo}
        alt={storeName || 'Store Logo'}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${className} object-contain rounded-lg bg-white/95 p-0.5`}
      />
    );
  }

  if (cleanPhone === SHARED_STORE_PHONE) {
    return <OdMartLogo className={className} />;
  }

  if (cleanPhone === PRIMARY_STORE_PHONE) {
    if (cleanLogo === '/sahanya_logo.png' && !imgError) {
      return (
        <img
          src="/sahanya_logo.png"
          alt={storeName || 'Sahanya Cool House'}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className={`${className} object-contain rounded-full bg-white/95 p-0.5`}
        />
      );
    }
    return <SahanyaLogo className={className} />;
  }

  return <Store className={iconClassName} />;
};
