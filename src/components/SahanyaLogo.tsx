import React from 'react';

interface SahanyaLogoProps {
  className?: string;
  size?: number | string;
}

export const SahanyaLogo: React.FC<SahanyaLogoProps> = ({
  className = 'w-10 h-10',
  size,
}) => {
  const style = size ? { width: size, height: size } : undefined;

  return (
    <div
      className={`inline-flex items-center justify-center shrink-0 rounded-full select-none ${className}`}
      style={style}
    >
      <svg
        viewBox="0 0 500 500"
        className="w-full h-full object-contain filter drop-shadow-md"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="chromeRingComp" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7a7f85" />
            <stop offset="25%" stopColor="#f2f5f8" />
            <stop offset="45%" stopColor="#9aa0a6" />
            <stop offset="60%" stopColor="#2d3136" />
            <stop offset="75%" stopColor="#ffffff" />
            <stop offset="90%" stopColor="#60666d" />
            <stop offset="100%" stopColor="#22252a" />
          </linearGradient>

          <linearGradient id="chromeBevelComp" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#15171a" />
            <stop offset="30%" stopColor="#707780" />
            <stop offset="50%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#4a5057" />
            <stop offset="100%" stopColor="#e2e8f0" />
          </linearGradient>

          <filter id="metallic3DComp" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="2" dy="4" stdDeviation="3" floodColor="#000000" floodOpacity="0.5"/>
          </filter>
        </defs>

        {/* Outer White Base */}
        <circle cx="250" cy="250" r="236" fill="#ffffff" />

        {/* Outer Metallic Border Rings */}
        <circle cx="250" cy="250" r="230" fill="none" stroke="url(#chromeRingComp)" strokeWidth="14" filter="url(#metallic3DComp)" />
        <circle cx="250" cy="250" r="217" fill="none" stroke="#2b2f36" strokeWidth="3" />
        <circle cx="250" cy="250" r="211" fill="none" stroke="url(#chromeBevelComp)" strokeWidth="5" />

        {/* Center Ornate 'S' Monogram */}
        <g filter="url(#metallic3DComp)" transform="translate(0, -20)">
          {/* Main S Body */}
          <path
            d="M295 105 C335 125 345 165 315 200 C290 230 235 240 215 260 C185 290 195 330 235 345 C275 360 315 340 330 315 C335 305 345 305 348 315 C340 350 295 375 235 370 C175 365 145 320 160 270 C175 225 225 210 255 190 C290 168 300 135 270 115 C240 98 195 110 180 140 C175 150 165 150 160 140 C175 95 235 75 295 105 Z"
            fill="url(#chromeRingComp)"
            stroke="#1e2329"
            strokeWidth="3.5"
          />
          {/* Top Left Flourish */}
          <path
            d="M245 95 C220 85 200 95 190 115 C182 132 195 145 208 138 C218 132 215 118 202 118 C198 118 192 122 195 115 C200 102 225 98 245 105 Z"
            fill="url(#chromeBevelComp)"
            stroke="#111827"
            strokeWidth="1.5"
          />
          {/* Top Right Flourish */}
          <path
            d="M285 100 C315 85 345 100 355 125 C362 142 345 158 330 150 C318 142 325 125 338 128 C342 128 348 132 345 125 C338 110 310 102 285 110 Z"
            fill="url(#chromeBevelComp)"
            stroke="#111827"
            strokeWidth="1.5"
          />
          {/* Mid Swirl Left */}
          <path
            d="M195 240 C170 230 150 250 160 275 C168 292 190 288 195 272 C198 258 182 252 178 262 C175 268 170 265 170 258 C172 245 188 238 200 245 Z"
            fill="url(#chromeBevelComp)"
            stroke="#111827"
            strokeWidth="1.5"
          />
          {/* Mid Swirl Right */}
          <path
            d="M310 220 C335 210 355 225 350 250 C345 268 322 270 315 255 C310 242 325 232 332 242 C335 248 340 245 338 238 C332 225 318 222 305 228 Z"
            fill="url(#chromeBevelComp)"
            stroke="#111827"
            strokeWidth="1.5"
          />
          {/* Core metallic ridge shine */}
          <path
            d="M285 115 C315 132 320 160 300 188 C275 220 225 230 205 255 C180 285 188 318 225 335 C258 348 295 335 310 315"
            fill="none"
            stroke="#ffffff"
            strokeWidth="3.5"
            strokeLinecap="round"
            opacity="0.85"
          />
        </g>

        {/* Text "sahanya" */}
        <g filter="url(#metallic3DComp)" transform="translate(0, 50)">
          <text
            x="250"
            y="305"
            fontFamily="'Times New Roman', 'Playfair Display', serif"
            fontSize="64"
            fontWeight="900"
            letterSpacing="2"
            textAnchor="middle"
            fill="url(#chromeRingComp)"
            stroke="#181c22"
            strokeWidth="2.5"
          >
            sahanya
          </text>
          <text
            x="250"
            y="303"
            fontFamily="'Times New Roman', 'Playfair Display', serif"
            fontSize="64"
            fontWeight="900"
            letterSpacing="2"
            textAnchor="middle"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1"
            opacity="0.75"
          >
            sahanya
          </text>
        </g>

        {/* Subtext "— cool house —" */}
        <g filter="url(#metallic3DComp)" transform="translate(0, 50)">
          <line x1="120" y1="340" x2="165" y2="340" stroke="url(#chromeRingComp)" strokeWidth="4" strokeLinecap="round" />
          <circle cx="115" cy="340" r="3" fill="#2d3136" />

          <text
            x="250"
            y="348"
            fontFamily="'Arial Black', 'Montserrat', sans-serif"
            fontSize="28"
            fontWeight="bold"
            letterSpacing="4"
            textAnchor="middle"
            fill="url(#chromeRingComp)"
            stroke="#111827"
            strokeWidth="1.5"
          >
            cool house
          </text>

          <line x1="335" y1="340" x2="380" y2="340" stroke="url(#chromeRingComp)" strokeWidth="4" strokeLinecap="round" />
          <circle cx="385" cy="340" r="3" fill="#2d3136" />
        </g>

        {/* Bottom Arc Accent Rings */}
        <path d="M 120 395 A 190 190 0 0 0 380 395" fill="none" stroke="url(#chromeBevelComp)" strokeWidth="6" filter="url(#metallic3DComp)" />
        <path d="M 140 410 A 195 195 0 0 0 360 410" fill="none" stroke="#2b2f36" strokeWidth="2.5" />
      </svg>
    </div>
  );
};
