import { esc } from './dom';

/** Inline SVG art shared by the screens: one ink color, rounded joins, sticker-like flat fills. */

const INK = '#3b2a20';
const SKIN = '#ffe0bf';
const S = `stroke="${INK}" stroke-linejoin="round" stroke-linecap="round"`;

export const PAPER_BALL = `<svg viewBox="0 0 64 64" aria-hidden="true">
<path d="M32 6 43 9 53 17 58 29 55 42 47 52 35 57 22 55 12 47 7 35 9 22 18 12Z" fill="#fffaf0" ${S} stroke-width="3.5"/>
<path d="M43 9 39 21 53 17M9 22 21 26 18 12M12 47 23 41 22 55M55 42 44 38 47 52M21 26 32 31 39 21M23 41 32 31 44 38" fill="none" stroke="#d6c3a3" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
</svg>`;

export const SUGAR_CUBE = `<svg viewBox="0 0 64 64" aria-hidden="true">
<rect x="12" y="14" width="40" height="38" rx="7" fill="#fffaf0" ${S} stroke-width="3.5"/>
<path d="M12 24h40M22 14v38" fill="none" stroke="#e8dcc4" stroke-width="2.2"/>
</svg>`;

export const STAR_PATH = 'M12 2.4l2.95 5.98 6.6.96-4.78 4.65 1.13 6.57L12 17.47l-5.9 3.1 1.13-6.57L2.45 9.34l6.6-.96z';

export function starSvg(cls = ''): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}" ${S} stroke-width="1.8"/></svg>`;
}

/** 小王, the player: smug, one eyebrow up. */
export const AVATAR_PLAYER = `<svg viewBox="0 0 120 120" aria-hidden="true">
<path d="M16 122C18 97 37 88 60 88s42 9 44 34Z" fill="#8ecae6" ${S} stroke-width="4"/>
<path d="M47 89 60 104 73 89" fill="#fffaf0" ${S} stroke-width="4"/>
<path d="M43 92 55 121M77 92 65 121" stroke="#ef6f5e" stroke-width="4.5" stroke-linecap="round"/>
<circle cx="30" cy="58" r="7.5" fill="${SKIN}" ${S} stroke-width="4"/>
<circle cx="90" cy="58" r="7.5" fill="${SKIN}" ${S} stroke-width="4"/>
<ellipse cx="60" cy="56" rx="30" ry="31" fill="${SKIN}" ${S} stroke-width="4"/>
<path d="M29 53C25 30 40 18 60 18s35 12 31 35c-5-8-11-12-19-13 1-4-1-7-4-8-4 6-14 9-26 8-5 3-10 8-13 13Z" fill="#4a3526" ${S} stroke-width="4"/>
<path d="M40 46q6-7 13-2M67 46l12 1" fill="none" ${S} stroke-width="4"/>
<path d="M41 57q6-4 12 0M67 57q6-4 12 0" fill="none" ${S} stroke-width="3.5"/>
<circle cx="47" cy="59.5" r="3.2" fill="${INK}"/><circle cx="73" cy="59.5" r="3.2" fill="${INK}"/>
<ellipse cx="39" cy="68" rx="6" ry="3.5" fill="#ff8f80" opacity=".6"/><ellipse cx="81" cy="68" rx="6" ry="3.5" fill="#ff8f80" opacity=".6"/>
<path d="M50 73q10 6 21-4" fill="none" ${S} stroke-width="4"/>
</svg>`;

/** 老板: bald, flushed, shouting. */
export const AVATAR_BOSS = `<svg viewBox="0 0 120 120" aria-hidden="true">
<path d="M8 122c2-27 25-38 52-38s50 11 52 38Z" fill="#3d4a66" ${S} stroke-width="4"/>
<path d="M45 85 60 101 75 85Z" fill="#fffaf0" ${S} stroke-width="4"/>
<path d="M60 99l-6 8 6 15 6-15Z" fill="#e5484d" ${S} stroke-width="3.5"/>
<circle cx="25" cy="56" r="8.5" fill="#f6b08a" ${S} stroke-width="4"/>
<circle cx="95" cy="56" r="8.5" fill="#f6b08a" ${S} stroke-width="4"/>
<ellipse cx="60" cy="52" rx="34" ry="34" fill="#f8b994" ${S} stroke-width="4"/>
<path d="M27 50c0-10 3-16 8-19-2 8-2 14-1 21ZM93 50c0-10-3-16-8-19 2 8 2 14 1 21Z" fill="#9a958f" ${S} stroke-width="3"/>
<path d="M53 19c-2-7 4-10 3-15M61 18c0-8 6-9 4-15M69 19c2-6 7-6 6-12" fill="none" ${S} stroke-width="3"/>
<ellipse cx="45" cy="30" rx="9" ry="4" fill="#fff" opacity=".5" transform="rotate(-22 45 30)"/>
<path d="M79 21q4 5 0 9M91 21q-4 5 0 9M80 19q5-4 10 0M80 32q5 4 10 0" fill="none" stroke="#e5484d" stroke-width="3.2" stroke-linecap="round"/>
<path d="M35 39l17 8M85 39l-17 8" ${S} stroke-width="6.5"/>
<circle cx="46" cy="54" r="4.2" fill="${INK}"/><circle cx="74" cy="54" r="4.2" fill="${INK}"/>
<path d="M45 70q15-5 30 0-2 18-15 18t-15-18Z" fill="#7a1f1f" ${S} stroke-width="4"/>
<path d="M51 82q9-6 18 0-3 5-9 5t-9-5Z" fill="#ef6f5e"/>
<path d="M48 71h24l-1 4H49Z" fill="#fff"/>
<path d="M39 66q11-8 21-2 10-6 21 2-11 4-21 1-10 3-21-1Z" fill="#5a4030" ${S} stroke-width="3"/>
</svg>`;

/** 卷王: glasses, neat side part, hand up to tattle. */
export const AVATAR_JUANWANG = `<svg viewBox="0 0 120 120" aria-hidden="true">
<path d="M12 122c2-25 22-36 47-36s45 11 47 36Z" fill="#7fcfb0" ${S} stroke-width="4"/>
<path d="M47 87 59 100 71 87" fill="#fffaf0" ${S} stroke-width="4"/>
<path d="M86 114 99 64l12 3-11 49Z" fill="#7fcfb0" ${S} stroke-width="4"/>
<path d="M97 60c-2-6 0-12 2-17 1-3 6-2 5 2l-1 7 2-10c1-3 6-2 5 1l-1 9 2-6c1-3 5-2 5 1l-2 10c-1 5-5 8-11 8-3 0-5-2-6-5Z" fill="${SKIN}" ${S} stroke-width="3.5"/>
<circle cx="30" cy="58" r="7.5" fill="${SKIN}" ${S} stroke-width="4"/>
<circle cx="88" cy="58" r="7.5" fill="${SKIN}" ${S} stroke-width="4"/>
<ellipse cx="59" cy="56" rx="29" ry="31" fill="${SKIN}" ${S} stroke-width="4"/>
<path d="M30 51c-2-22 14-31 30-31 18 0 30 10 28 31-4-10-12-16-22-17l-4 7c-10-6-22-2-32 10Z" fill="#2f2a33" ${S} stroke-width="4"/>
<path d="M38 43q8-5 16 0M64 43q8-5 16 0" fill="none" ${S} stroke-width="3.5"/>
<circle cx="47" cy="58" r="10.5" fill="#dff3ff" fill-opacity=".7" ${S} stroke-width="4"/>
<circle cx="71" cy="58" r="10.5" fill="#dff3ff" fill-opacity=".7" ${S} stroke-width="4"/>
<path d="M57.5 57h3" ${S} stroke-width="4"/>
<circle cx="47" cy="59" r="2.8" fill="${INK}"/><circle cx="71" cy="59" r="2.8" fill="${INK}"/>
<path d="M41 53l5-3M65 53l5-3" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>
<ellipse cx="59" cy="77" rx="6.5" ry="6" fill="#7a1f1f" ${S} stroke-width="3.5"/>
<path d="M112 34l5-5M115 45h7" ${S} stroke-width="3"/>
</svg>`;

/** Pointing hand for the tutorial hints (index finger up). */
export const HAND = `<svg viewBox="0 0 64 86" aria-hidden="true">
<path d="M24 10c0-6 9-6 9 0v26c1-4 9-4 9 1v3c1-4 9-4 9 1v3c1-4 8-3 8 2v14c0 10-7 18-17 18h-9c-8 0-13-5-16-12l-7-14c-2-5 4-9 8-5l6 7Z" fill="${SKIN}" ${S} stroke-width="3.5"/>
<path d="M33 37v9M42 41v7M51 45v6" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" opacity=".5"/>
<rect x="22" y="76" width="34" height="9" rx="3" fill="#fffaf0" ${S} stroke-width="3"/>
</svg>`;

const ICONS: Record<string, string> = {
  pause: '<rect x="6.5" y="5" width="3.8" height="14" rx="1.4" fill="currentColor"/><rect x="13.7" y="5" width="3.8" height="14" rx="1.4" fill="currentColor"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  soundOn: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  soundOff: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
  vibrate: '<rect x="8" y="4" width="8" height="16" rx="2"/><path d="M4.5 9v6M19.5 9v6"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  retry: '<path d="M5.2 12a6.8 6.8 0 1 0 2-4.8"/><path d="M5 4.2v4.3h4.3"/>',
  home: '<path d="M4 11.5 12 5l8 6.5M6.5 10v8.5h11V10"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2.5" fill="currentColor"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
  alert: '<path d="M12 5v9"/><circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none"/>',
  card: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8 8h8M8 11.5h8M8 15h4"/>',
  arrow: '<path d="M12 20V5M6 11l6-6 6 6"/>',
  next: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
};

export function icon(name: keyof typeof ICONS | string, cls = ''): string {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
}

/** Sticker text (fill + ink outline + cream rim, see `installStickerShadows`). */
export function sticker(text: string, cls = ''): string {
  const t = esc(text);
  return `<span class="stk ${cls}" data-t="${t}">${t}</span>`;
}

/**
 * Builds the `--stk-shadow` text-shadow used by sticker text: concentric rings of hard shadows give a round ink
 * outline and a cream die-cut rim that scale with font size. (`-webkit-text-stroke` uses miter joins, which
 * spike on CJK glyph corners at these widths.)
 */
export function installStickerShadows(root: HTMLElement = document.documentElement): void {
  const ring = (r: number, n: number, color: string): string[] =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return `${(Math.cos(a) * r).toFixed(3)}em ${(Math.sin(a) * r).toFixed(3)}em 0 ${color}`;
    });
  const shadows = [
    ...ring(0.035, 12, INK),
    ...ring(0.07, 18, INK),
    ...ring(0.105, 22, '#fffaf0'),
    ...ring(0.14, 26, '#fffaf0'),
  ];
  root.style.setProperty('--stk-shadow', shadows.join(','));
}
