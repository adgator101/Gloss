import { useId } from 'react';

interface GlossLogoProps {
  size?: number;
}

export const GlossLogo = ({ size = 22 }: GlossLogoProps) => {
  const rawId = useId();
  const gradientId = `gloss-bg-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="116" height="116" rx="28" fill={`url(#${gradientId})`} />
      <path
        d="M64 42 C54 33, 38 31, 25 36 C22 37.2, 20 39.8, 20 43 L20 87 C20 90.4, 23.1 92.9, 26.5 92.1 C39 89, 52.5 91.5, 64 98 Z"
        fill="#ffffff"
      />
      <path
        d="M64 42 C74 33, 90 31, 103 36 C106 37.2, 108 39.8, 108 43 L108 87 C108 90.4, 104.9 92.9, 101.5 92.1 C89 89, 75.5 91.5, 64 98 Z"
        fill="#eef2ff"
      />
      <path d="M64 42 L64 98" stroke="#c7d2fe" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="31" y="51" width="22" height="5" rx="2.5" fill="#93c5fd" />
      <rect x="31" y="62" width="24" height="5" rx="2.5" fill="#bfdbfe" />
      <rect x="31" y="73" width="18" height="5" rx="2.5" fill="#bfdbfe" />
      <rect x="75" y="51" width="22" height="5" rx="2.5" fill="#2563eb" />
      <rect x="75" y="62" width="20" height="5" rx="2.5" fill="#93c5fd" />
      <rect x="75" y="73" width="15" height="5" rx="2.5" fill="#bfdbfe" />
      <path d="M99 20 L102 27 L109 30 L102 33 L99 40 L96 33 L89 30 L96 27 Z" fill="#fde047" />
    </svg>
  );
};
