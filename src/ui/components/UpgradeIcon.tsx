import type { UpgradeId } from '../../game/config';

const INK = '#2b1a14';

/** Small illustrated icons for the shop upgrades (same ink outline style as the cats). */
export function UpgradeIcon({ id, size = 34 }: { id: UpgradeId; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 40 40', 'aria-hidden': true } as const;
  switch (id) {
    case 'paw':
      return (
        <svg {...common}>
          <ellipse cx="20" cy="25" rx="9" ry="7.5" fill="#FFB3C1" stroke={INK} strokeWidth="2.5" />
          {[
            [10, 15],
            [16, 9],
            [24, 9],
            [30, 15],
          ].map(([x, y]) => (
            <ellipse key={x} cx={x} cy={y} rx="3.6" ry="4.4" fill="#FFB3C1" stroke={INK} strokeWidth="2.5" />
          ))}
        </svg>
      );
    case 'blade':
      return (
        <svg {...common}>
          <rect x="7" y="13" width="26" height="15" rx="3" fill="#C9D3DD" stroke={INK} strokeWidth="2.5" transform="rotate(-20 20 20)" />
          <path d="M9 27l22-8" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
          <path d="M8 33h10" stroke="#FFC83D" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'luck':
      return (
        <svg {...common}>
          <path d="M20 6c-6 0-10 5-10 12v6l-3 4h26l-3-4v-6c0-7-4-12-10-12Z" fill="#FFC83D" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="20" cy="31" r="3.5" fill="#E8483A" stroke={INK} strokeWidth="2.5" />
          <path d="M15 14c1-3 3-4 5-4" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
        </svg>
      );
    case 'catfood':
      return (
        <svg {...common}>
          <path d="M5 20c5-8 18-9 24 0-6 9-19 8-24 0Z" fill="#7CC3F2" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M29 20l6-5v10Z" fill="#7CC3F2" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="12" cy="18" r="1.8" fill={INK} />
          <path d="M17 15v10" stroke={INK} strokeWidth="1.6" opacity="0.5" />
        </svg>
      );
    case 'gild':
      return (
        <svg {...common}>
          {[26, 19, 12].map((y, i) => (
            <ellipse key={y} cx={20 - i} cy={y} rx="11" ry="4.5" fill="#FFC83D" stroke={INK} strokeWidth="2.5" />
          ))}
          <path d="M14 11.5h8" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
        </svg>
      );
    case 'radar':
      return (
        <svg {...common}>
          <rect x="11" y="9" width="18" height="24" rx="4" fill="#E8302A" stroke={INK} strokeWidth="2.5" />
          <circle cx="20" cy="18" r="4.5" fill="#FFC83D" stroke={INK} strokeWidth="2" />
          <path d="M31 8a8 8 0 0 1 3 7 M34 5a12 12 0 0 1 4 10" stroke={INK} strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'pillow':
      return (
        <svg {...common}>
          <path d="M6 16c0-4 3-6 7-5 5 1 9 1 14 0 4-1 7 1 7 5v8c0 4-3 6-7 5-5-1-9-1-14 0-4 1-7-1-7-5Z" fill="#B9A6F5" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
          <text x="25" y="13" fontSize="9" fontWeight="900" fill={INK}>z</text>
          <text x="30" y="8" fontSize="7" fontWeight="900" fill={INK}>z</text>
        </svg>
      );
  }
}
