/** Small DOM helpers shared by the UI modules. */

export function h<T extends HTMLElement = HTMLElement>(html: string): T {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as T;
}

export function qs<T extends Element = HTMLElement>(root: ParentNode, sel: string): T {
  const node = root.querySelector(sel);
  if (!node) throw new Error(`missing element ${sel}`);
  return node as T;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESC[c]);
}

export function fmt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function fmtTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function fmtMult(m: number): string {
  return `×${m.toFixed(2).replace(/\.?0+$/, '')}`;
}

const motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export function reducedMotion(): boolean {
  return !!motionQuery?.matches;
}

export function animate(el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation | null {
  if (reducedMotion() || typeof el.animate !== 'function') return null;
  return el.animate(frames, opts);
}

export function punch(el: Element, amount = 1.3, ms = 320): void {
  animate(el, [{ transform: `scale(${amount})` }, { transform: 'scale(1)' }], {
    duration: ms,
    easing: 'cubic-bezier(.2,1.6,.4,1)',
  });
}

export function shake(el: Element, px = 6, ms = 380): void {
  animate(
    el,
    [
      { transform: 'translateX(0)' },
      { transform: `translateX(${-px}px)` },
      { transform: `translateX(${px}px)` },
      { transform: `translateX(${-px * 0.6}px)` },
      { transform: `translateX(${px * 0.4}px)` },
      { transform: 'translateX(0)' },
    ],
    { duration: ms, easing: 'ease-out' },
  );
}

/** Routes clicks on `[data-act]` descendants of `root` to `handlers[act]`. */
export function delegate(root: HTMLElement, handlers: Record<string, (btn: HTMLElement) => void>): void {
  root.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!btn || !root.contains(btn) || (btn as HTMLButtonElement).disabled) return;
    handlers[btn.dataset.act ?? '']?.(btn);
  });
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** Re-triggers a one-shot CSS animation class. */
export function replay(el: Element, cls: string): void {
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
}

const hideTimers = new WeakMap<Element, number>();

/** Shows a `.screen` overlay; CSS animates `.open`. */
export function openScreen(el: HTMLElement): void {
  window.clearTimeout(hideTimers.get(el));
  el.classList.remove('hidden');
  void el.offsetWidth;
  el.classList.add('open');
}

/** Hides a `.screen` overlay after its closing transition. */
export function closeScreen(el: HTMLElement, ms = 260): void {
  if (el.classList.contains('hidden')) return;
  el.classList.remove('open');
  window.clearTimeout(hideTimers.get(el));
  hideTimers.set(
    el,
    window.setTimeout(() => el.classList.add('hidden'), reducedMotion() ? 0 : ms),
  );
}
