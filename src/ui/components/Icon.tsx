import { lang } from '../../i18n';
/** Hand-drawn style line icons (24×24, round caps). */
const PATHS: Record<string, string> = {
  ticket: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2.2a2.3 2.3 0 0 0 0 4.6V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3.2a2.3 2.3 0 0 0 0-4.6Z M9.5 9.5l5 5 M14.5 9.5l-5 5',
  cat: 'M5 9V4l4 3h6l4-3v5c1 1.3 1.5 2.8 1.5 4.5C20.5 18 16.7 20 12 20s-8.5-2-8.5-6.5C3.5 11.8 4 10.3 5 9Z M9 13h.01 M15 13h.01 M10.5 16c.9.6 2.1.6 3 0',
  up: 'M12 19V6 M6 11l6-6 6 6 M5 21h14',
  gift: 'M4 11h16v9H4z M3 7h18v4H3z M12 7v13 M12 7c-1.5-3-5-3.5-5-1.2C7 7 9.5 7 12 7Zm0 0c1.5-3 5-3.5 5-1.2C17 7 14.5 7 12 7Z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5',
  share: 'M12 3v12 M7 8l5-5 5 5 M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6',
  copy: 'M9 9h10v11H9z M5 15V4h10',
  close: 'M6 6l12 12 M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  lock: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  sound: 'M4 10v4h4l5 4V6L8 10Z M16.5 8.5a5 5 0 0 1 0 7 M19 6a8.5 8.5 0 0 1 0 12',
  mute: 'M4 10v4h4l5 4V6L8 10Z M17 9l5 5 M22 9l-5 5',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0Z M8 6H5a3 3 0 0 0 3 4 M16 6h3a3 3 0 0 1-3 4 M12 13v4 M8.5 20h7 M10 17h4v3h-4z',
  book: 'M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5Z M12 6v13.5',
  chart: 'M4 20h16 M7 16v-4 M12 16V8 M17 16v-6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.5-2-3.4-2.3 1a7.7 7.7 0 0 0-2.6-1.5L14 2.6h-4l-.5 2.5A7.7 7.7 0 0 0 6.9 6.6l-2.3-1-2 3.4 2 1.5a7.6 7.6 0 0 0 0 3l-2 1.5 2 3.4 2.3-1a7.7 7.7 0 0 0 2.6 1.5l.5 2.5h4l.5-2.5a7.7 7.7 0 0 0 2.6-1.5l2.3 1 2-3.4Z',
  plus: 'M12 5v14 M5 12h14',
  trash: 'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.7 M20 4v4h-4',
  qr: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2h-2z M18 14h2v2 M14 18h2v2 M18 18h2v2h-2',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  open: 'M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 11v6 M12 7.5h.01',
  sparkle: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2Z',
  hand: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V12 M11 11V4.5a1.5 1.5 0 0 1 3 0V12 M14 11.5V6a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6.5 7-2.5 0-4-1-5.5-3l-2.6-3.8a1.5 1.5 0 0 1 2.4-1.8L8 15',
  bolt: 'M13 3 5 14h6l-1 7 8-11h-6Z',
  download: 'M12 4v12 M7 11l5 5 5-5 M5 20h14',
};

export function Icon({ name, size = 22, className, label }: { name: keyof typeof PATHS | string; size?: number; className?: string; label?: string }) {
  const d = PATHS[name] ?? PATHS.info;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {d.split(' M').map((seg, i) => (
        <path key={i} d={i === 0 ? seg : `M${seg}`} />
      ))}
    </svg>
  );
}

/** A little gold coin used next to prices. */
export function CoinIcon({ className = 'coin-ic' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <circle cx="12" cy="12" r="10" fill="#FFC83D" stroke="#7a4b00" strokeWidth="2" />
      <circle cx="12" cy="12" r="6.5" fill="none" stroke="#d99000" strokeWidth="1.6" />
      <path d="M9.2 9.5h5.6M12 9.5v6M9.6 12.6h4.8" stroke="#7a4b00" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

/** 福 badge for the prestige currency (an emblem: the 福 stays in every language, hence data-glyph). */
export function FuIcon({ className = 'coin-ic' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden data-glyph>
      <rect x="3" y="3" width="18" height="18" rx="3" transform="rotate(45 12 12)" fill="#E8483A" stroke="#5a120c" strokeWidth="1.8" />
      {/* 福 in Chinese; in English a star (a Chinese character reads as untranslated text there) */}
      {lang() === 'en' ? (
        <path d="M12 6.2l1.6 3.9 4.2.3-3.2 2.7 1 4.1L12 15l-3.6 2.2 1-4.1-3.2-2.7 4.2-.3z" fill="#FFE08A" />
      ) : (
        <text x="12" y="16.3" textAnchor="middle" fontSize="11" fontWeight="900" fill="#FFE08A" fontFamily="'PingFang SC','Noto Sans SC',sans-serif">
          福
        </text>
      )}
    </svg>
  );
}
