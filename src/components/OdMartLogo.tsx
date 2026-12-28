import React, { useState } from 'react';

interface OdMartLogoProps {
  className?: string;
  size?: number | string;
}

export const OD_MART_LOGO_SRC = '/assets/aistudio/image_10ea051__1__2926d5ad.jpg';

export const OdMartLogo: React.FC<OdMartLogoProps> = ({
  className = 'w-10 h-10',
  size,
}) => {
  const [imgError, setImgError] = useState(false);
  const style = size ? { width: size, height: size } : undefined;

  return (
    <div
      className={`inline-flex items-center justify-center shrink-0 select-none overflow-hidden rounded-xl bg-white ${className}`}
      style={style}
    >
      {!imgError ? (
        <img
          src={OD_MART_LOGO_SRC}
          alt="OD MART"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-contain p-0.5"
        />
      ) : (
        <svg
          viewBox="0 0 120 120"
          className="w-full h-full object-contain"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="OD MART Logo"
        >
          <rect width="120" height="120" rx="22" fill="#0f172a" />
          <text
            x="60"
            y="56"
            fontFamily="system-ui, sans-serif"
            fontSize="30"
            fontWeight="900"
            textAnchor="middle"
            fill="#38bdf8"
          >
            OD
          </text>
          <text
            x="60"
            y="84"
            fontFamily="system-ui, sans-serif"
            fontSize="20"
            fontWeight="800"
            textAnchor="middle"
            fill="#f97316"
          >
            MART
          </text>
        </svg>
      )}
    </div>
  );
};
