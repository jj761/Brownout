// The challenges section's scroll moment: the section stands on its own dark ground, clipped
// to a disc that opens from the middle of what is visible of it, over the page's light ground.
// It is scrubbed to the scrollbar and closes again on the way up; by the time the section
// fills the screen the disc is fully open and the clip is gone.
//
// Everything is written straight to the DOM once a frame from a passive scroll listener: no
// React state. Phones, reduced motion and no script get the section as it is.
import { useEffect, type RefObject } from 'react';

const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function useIris(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof window.matchMedia !== 'function' || typeof ResizeObserver === 'undefined')
      return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce), (max-width: 639px)');
    let raf = 0;
    let live = false;

    const update = () => {
      raf = 0;
      if (!live) return;
      const r = root.getBoundingClientRect();
      const vh = window.innerHeight;
      const u = clamp((vh * 0.98 - r.top) / (vh * 0.78));
      const t = 1 - (1 - u) * (1 - u);
      const v0 = Math.max(0, r.top);
      const v1 = Math.min(vh, r.bottom);
      const cx = r.width / 2;
      const cy = v0 - r.top + Math.max(0, v1 - v0) / 2;
      const R = Math.hypot(cx, Math.max(cy, r.height - cy)) + 2;
      root.style.setProperty('--iris-cx', `${cx.toFixed(1)}px`);
      root.style.setProperty('--iris-cy', `${cy.toFixed(1)}px`);
      root.style.setProperty('--iris-r', `${(t * R).toFixed(1)}px`);
      root.classList.toggle('iris-open', t >= 0.999);
    };

    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };

    const setLive = () => {
      live = !still.matches;
      root.classList.toggle('iris-live', live);
      if (live) schedule();
      else root.classList.remove('iris-open');
    };

    const ro = new ResizeObserver(schedule);
    ro.observe(root);
    window.addEventListener('scroll', schedule, { passive: true });
    still.addEventListener('change', setLive);
    setLive();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('scroll', schedule);
      still.removeEventListener('change', setLive);
      root.classList.remove('iris-live', 'iris-open');
    };
  }, [ref]);
}
