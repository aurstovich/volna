import { useEffect, useId, useState } from 'react';
import { initialsFromTitle } from '@shared/format';
import { coverCssVars, coverUrl, getCoverVariant } from '../lib/cover';
import { cn } from '../lib/cn';

interface CoverArtProps {
  seed: string;
  label: string;
  coverKey?: string | null;
  /** Direct image URL (used by the Android build for MediaStore artwork thumbnails). */
  src?: string | null;
  className?: string;
  radius?: number | string;
  round?: boolean;
  forceGenerated?: boolean;
}

function Pattern({ variant, uid }: { variant: number; uid: string }) {
  switch (variant) {
    case 0:
      return (
        <>
          <g fill="none" stroke="var(--cover-accent)" strokeLinecap="round">
            <path d="M-20 208 C 40 168, 100 248, 162 208 S 284 168, 330 208" strokeWidth="16" opacity="0.3" />
            <path d="M-20 238 C 40 198, 100 278, 162 238 S 284 198, 330 238" strokeWidth="10" opacity="0.22" />
            <path d="M-20 178 C 40 138, 100 218, 162 178 S 284 138, 330 178" strokeWidth="4" opacity="0.4" />
          </g>
          <circle cx="236" cy="74" r="34" fill="var(--cover-accent)" opacity="0.92" />
          <circle cx="236" cy="74" r="52" fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="2" />
        </>
      );
    case 1:
      return (
        <>
          <g fill="none" transform="translate(232 88)">
            <circle r="120" strokeOpacity="0.1" strokeWidth="28" stroke="#fff" />
            <circle r="82" strokeOpacity="0.18" strokeWidth="16" stroke="#fff" />
            <circle r="46" stroke="var(--cover-accent)" strokeOpacity="0.92" strokeWidth="10" />
            <circle r="19" fill="var(--cover-accent)" opacity="0.92" />
          </g>
          <path d="M0 242 L300 150" stroke="var(--cover-accent)" strokeOpacity="0.34" strokeWidth="2" />
          <path d="M0 258 L300 166" stroke="#fff" strokeOpacity="0.14" strokeWidth="1.5" />
        </>
      );
    case 2:
      return (
        <>
          <g transform="rotate(-32 150 150)">
            <rect x="86" y="-40" width="44" height="380" rx="22" fill="var(--cover-accent)" opacity="0.26" />
            <rect x="148" y="-40" width="118" height="380" rx="59" fill="#fff" opacity="0.08" />
            <rect x="22" y="-40" width="18" height="380" rx="9" fill="var(--cover-accent)" opacity="0.52" />
            <rect x="286" y="-40" width="8" height="380" rx="4" fill="#fff" opacity="0.32" />
          </g>
          <circle cx="62" cy="62" r="10" fill="var(--cover-accent)" opacity="0.95" />
        </>
      );
    case 3:
      return (
        <>
          <g fill="none">
            <path d="M40 300 V150 a110 110 0 0 1 220 0 V300" stroke="#fff" strokeOpacity="0.15" strokeWidth="26" />
            <path d="M82 300 V166 a68 68 0 0 1 136 0 V300" stroke="var(--cover-accent)" strokeOpacity="0.6" strokeWidth="14" />
            <circle cx="150" cy="166" r="28" fill="var(--cover-accent)" opacity="0.8" />
            <circle cx="150" cy="166" r="44" stroke="#fff" strokeOpacity="0.24" strokeWidth="1.5" />
          </g>
        </>
      );
    case 4:
      return (
        <>
          <defs>
            <pattern id={`dots-${uid}`} width="26" height="26" patternUnits="userSpaceOnUse">
              <circle cx="3" cy="3" r="2.4" fill="#fff" opacity="0.38" />
            </pattern>
          </defs>
          <rect x="128" y="20" width="180" height="184" fill={`url(#dots-${uid})`} />
          <circle cx="242" cy="64" r="56" fill="var(--cover-accent)" opacity="0.86" />
          <circle cx="242" cy="64" r="82" fill="none" stroke="#fff" strokeOpacity="0.26" strokeWidth="1.5" strokeDasharray="4 8" />
          <rect x="168" y="104" width="86" height="86" rx="26" fill="#fff" opacity="0.12" />
        </>
      );
    default:
      return (
        <>
          <circle cx="222" cy="80" r="60" fill="var(--cover-accent)" opacity="0.93" />
          <circle cx="222" cy="80" r="86" fill="none" stroke="var(--cover-accent)" strokeOpacity="0.42" strokeWidth="2" />
          <g stroke="#fff" strokeOpacity="0.22" strokeWidth="2">
            <path d="M0 164 H300" />
            <path d="M0 186 H300" />
            <path d="M0 212 H300" />
          </g>
          <rect x="196" y="150" width="160" height="160" rx="36" fill="#fff" opacity="0.09" transform="rotate(18 276 230)" />
        </>
      );
  }
}

function GeneratedCover({
  seed,
  label,
  uid,
  centered = false
}: {
  seed: string;
  label: string;
  uid: string;
  centered?: boolean;
}) {
  const variant = getCoverVariant(seed);
  const monogram = initialsFromTitle(label || 'Волна', 2);
  const single = Array.from(monogram).length <= 1;

  return (
    <svg viewBox="0 0 300 300" preserveAspectRatio="xMidYMid slice" className="cover-svg" aria-hidden="true">
      <defs>
        <linearGradient id={`bg-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--cover-a)" />
          <stop offset="0.52" stopColor="var(--cover-b)" />
          <stop offset="1" stopColor="var(--cover-c)" />
        </linearGradient>
        <radialGradient id={`glow-${uid}`} cx="0.12" cy="0.08" r="0.9">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.26" />
          <stop offset="0.55" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="300" fill={`url(#bg-${uid})`} />
      <rect width="300" height="300" fill={`url(#glow-${uid})`} />
      <Pattern variant={variant} uid={uid} />
      {centered ? (
        <text
          x="150"
          y="152"
          textAnchor="middle"
          dominantBaseline="central"
          fill="var(--cover-ink)"
          fontFamily="'Inter Variable', 'Segoe UI', sans-serif"
          fontSize={single ? 124 : 104}
          fontWeight="820"
          letterSpacing="-5"
          style={{ userSelect: 'none' }}
        >
          {monogram}
        </text>
      ) : (
        <text
          x="20"
          y={single ? 280 : 274}
          fill="var(--cover-ink)"
          fontFamily="'Inter Variable', 'Segoe UI', sans-serif"
          fontSize={single ? 136 : 116}
          fontWeight="820"
          letterSpacing="-6"
          style={{ userSelect: 'none' }}
        >
          {monogram}
        </text>
      )}
    </svg>
  );
}

export function CoverArt({
  seed,
  label,
  coverKey,
  src,
  className,
  radius = 14,
  round = false,
  forceGenerated = false
}: CoverArtProps) {
  const reactId = useId();
  const uid = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [coverKey, src]);

  const imageSrc = !failed && !forceGenerated ? (src || (coverKey ? coverUrl(coverKey) : null)) : null;

  return (
    <div
      className={cn('cover-art', className)}
      style={{ ...coverCssVars(seed), borderRadius: round ? '50%' : radius }}
    >
      {imageSrc ? (
        <img src={imageSrc} alt="" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <GeneratedCover seed={seed} label={label} uid={uid} centered={round} />
      )}
    </div>
  );
}
