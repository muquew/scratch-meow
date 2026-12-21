import { memo, useId } from 'react';
import type { CatLook } from '../../game/config';

/** Parametric cat portrait: one drawing, twelve breeds. Memoised: the game ticks several times a second. */
export const CatFace = memo(function CatFace({ look, size = 64, working = false, sleeping = false }: { look: CatLook; size?: number; working?: boolean; sleeping?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const line = '#2b1a14';
  const { fur, patch = fur, patch2, pattern, eye } = look;
  const head = 'M14 56c0-21 16-34 36-34s36 13 36 34c0 19-16 32-36 32S14 75 14 56Z';
  // The bob and the paw are animated as whole elements (the drawing, the paw), not as shapes inside
  // one drawing: moving shapes inside an SVG repaints it on every frame, a dozen cats at 60 fps;
  // moving whole elements is done by the compositor without repainting anything.
  return (
    <span className={`catface ${working ? 'working' : ''}`} style={{ width: size, height: size }} aria-hidden>
    <svg width={size} height={size} viewBox="0 0 100 100" className="cat-bob">
      <defs>
        <clipPath id={`h${uid}`}>
          <path d={head} />
        </clipPath>
        <radialGradient id={`m${uid}`} cx="50%" cy="62%" r="40%">
          <stop offset="0" stopColor={patch} stopOpacity="0.95" />
          <stop offset="1" stopColor={patch} stopOpacity="0" />
        </radialGradient>
      </defs>
      <g>
        {/* ears */}
        <path d="M18 44 L22 10 L44 27 Z" fill={pattern === 'tuxedo' || pattern === 'points' ? patch : pattern === 'calico' ? patch : fur} stroke={line} strokeWidth="3" strokeLinejoin="round" />
        <path d="M82 44 L78 10 L56 27 Z" fill={pattern === 'tuxedo' || pattern === 'points' ? patch : pattern === 'calico' ? patch2 ?? fur : fur} stroke={line} strokeWidth="3" strokeLinejoin="round" />
        <path d="M24 36 L26 19 L37 28 Z" fill="#ffb3c1" />
        <path d="M76 36 L74 19 L63 28 Z" fill="#ffb3c1" />
        {/* head */}
        <path d={head} fill={pattern === 'tuxedo' ? patch : fur} />
        <g clipPath={`url(#h${uid})`}>
          {pattern === 'tuxedo' && <path d="M50 44c-9 0-14 10-20 18-6 9-4 26 20 26s26-17 20-26c-6-8-11-18-20-18Z" fill={fur} />}
          {pattern === 'tabby' && (
            <g stroke={patch} strokeWidth="4.5" strokeLinecap="round" fill="none">
              <path d="M50 24v12 M41 26l2 9 M59 26l-2 9" />
              <path d="M14 56h10 M15 64h9 M86 56H76 M85 64h-9" />
            </g>
          )}
          {pattern === 'calico' && (
            <g>
              <path d="M10 20h34c-2 10-10 18-18 22-8 4-16 2-16-2Z" fill={patch} />
              <path d="M90 30c-10 0-20 6-22 14 6 4 18 6 22 2Z" fill={patch2 ?? patch} />
            </g>
          )}
          {pattern === 'points' && <ellipse cx="50" cy="64" rx="22" ry="17" fill={`url(#m${uid})`} />}
          {pattern === 'fluffy' && <ellipse cx="50" cy="80" rx="24" ry="12" fill="#ffffff" opacity="0.55" />}
        </g>
        {pattern === 'fluffy' && (
          <path d="M14 58l-7 4 7 3-6 5 9 1 M86 58l7 4-7 3 6 5-9 1" fill="none" stroke={line} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        )}
        <path d={head} fill="none" stroke={line} strokeWidth="3" />
        {/* eyes */}
        {sleeping ? (
          <g stroke={line} strokeWidth="3" fill="none" strokeLinecap="round">
            <path d="M30 54q6 5 12 0 M58 54q6 5 12 0" />
          </g>
        ) : (
          <g>
            <ellipse cx="36" cy="54" rx="7" ry="8" fill={eye} stroke={line} strokeWidth="2.5" />
            <ellipse cx="64" cy="54" rx="7" ry="8" fill={eye} stroke={line} strokeWidth="2.5" />
            <ellipse cx="36" cy="55" rx="2.6" ry="5.5" fill={line} />
            <ellipse cx="64" cy="55" rx="2.6" ry="5.5" fill={line} />
            <circle cx="38.5" cy="51" r="2" fill="#fff" />
            <circle cx="66.5" cy="51" r="2" fill="#fff" />
          </g>
        )}
        {/* nose, mouth, cheeks, whiskers */}
        <path d="M46 64h8l-4 4Z" fill="#ff8fa3" stroke={line} strokeWidth="2" strokeLinejoin="round" />
        <path d="M50 68q-3 5-7 2 M50 68q3 5 7 2" fill="none" stroke={line} strokeWidth="2.4" strokeLinecap="round" />
        <ellipse cx="27" cy="66" rx="5" ry="3" fill="#ff8fa3" opacity="0.45" />
        <ellipse cx="73" cy="66" rx="5" ry="3" fill="#ff8fa3" opacity="0.45" />
        <g stroke={line} strokeWidth="1.6" strokeLinecap="round" opacity="0.7">
          <path d="M6 62l16 2 M7 70l15-2 M94 62l-16 2 M93 70l-15-2" />
        </g>
      </g>
    </svg>
    {working && (
      <svg className="cat-paw" width={size * 0.26} height={size * 0.22} viewBox="69 77 26 22">
        <ellipse cx="82" cy="88" rx="10" ry="8" fill={fur} stroke={line} strokeWidth="3" />
        <path d="M77 85v3 M82 84v3 M87 85v3" stroke={line} strokeWidth="2" strokeLinecap="round" />
      </svg>
    )}
    </span>
  );
});
