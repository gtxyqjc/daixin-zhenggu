import { icon, sticker } from './art';
import { esc, h } from './dom';
import type { PopText, PopTone } from './format';

export type PopSize = 'xl' | 'lg' | 'md';

export interface Popups {
  /** Big wobbly sticker text at a client-space point (clamped on screen). */
  burst(p: PopText, x: number, y: number, size?: PopSize): void;
  /** Sticky-note toast sliding in under the HUD. */
  toast(title: string, sub?: string, tone?: PopTone): void;
  /** Ribbon banner across the middle of the screen. */
  banner(title: string, sub?: string, tone?: PopTone): void;
  clear(): void;
}

const BURST_MS = 1350;
const TOAST_MS = 2600;
const BANNER_MS = 2300;

export function createPopups(root: HTMLElement): Popups {
  const layer = h('<div class="pops"></div>');
  const toasts = h('<div class="toasts"></div>');
  root.append(layer, toasts);

  const later = (el: HTMLElement, ms: number) => window.setTimeout(() => el.remove(), ms);

  return {
    burst(p, x, y, size = 'lg') {
      const el = h(`
        <div class="pop pop-${size} tone-${p.tone}">
          <i class="pop-rays"></i>
          ${sticker(p.text, 'pop-text')}
          ${p.sub ? `<small class="pop-sub">${esc(p.sub)}</small>` : ''}
        </div>`);
      const margin = size === 'xl' ? 120 : 96;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      el.style.left = `${Math.min(Math.max(x, margin), vw - margin)}px`;
      el.style.top = `${Math.min(Math.max(y, 150), vh - 190)}px`;
      el.style.setProperty('--tilt', `${(Math.random() * 14 - 7).toFixed(1)}deg`);
      layer.append(el);
      later(el, BURST_MS);
    },
    toast(title, sub, tone = 'gold') {
      const el = h(`
        <div class="toast tone-${tone}">
          <i class="toast-check">${icon('check')}</i>
          <div class="toast-text"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
        </div>`);
      toasts.append(el);
      while (toasts.children.length > 3) toasts.firstElementChild?.remove();
      window.setTimeout(() => el.classList.add('leaving'), TOAST_MS - 300);
      later(el, TOAST_MS);
    },
    banner(title, sub, tone = 'gold') {
      layer.querySelectorAll('.banner').forEach((b) => b.remove());
      const el = h(`
        <div class="banner tone-${tone}">
          <div class="banner-ribbon">
            ${sticker(title, 'banner-title')}
            ${sub ? `<small class="banner-sub">${esc(sub)}</small>` : ''}
          </div>
        </div>`);
      layer.append(el);
      later(el, BANNER_MS);
    },
    clear() {
      layer.textContent = '';
      toasts.textContent = '';
    },
  };
}
