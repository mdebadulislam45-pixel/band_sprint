import React, { useEffect } from 'react';
import { magneticOffset, revealVariant, rippleSize, scrollProgress, tiltFromPointer } from './genzEffectsLogic';

/**
 * App-wide Gen-Z premium motion (every page, not just home):
 * direction-varied scroll reveals with stagger, card tilt + cursor
 * spotlight, magnetic primary CTAs, tap ripple + light haptic,
 * amber scroll-progress thread, dot-grid parallax.
 *
 * Quality rules (researched): spring easing, transform/opacity only,
 * caps on every displacement, one signature feel — flat emerald/amber
 * editorial, no purple glow/glass/AI-slop, NO cursor follower.
 * Hard stops: strict CD exam routes (parent `disabled` + exam flag +
 * .bs-exam-quiet CSS), OS reduced-motion, in-app reduce-motion.
 * Content is never hidden waiting on JS: reveal state is applied by
 * this component immediately before observing, opacity floor in CSS.
 */
const REVEAL_SELECTOR =
  'main section, main article, main .bs-card, main .bs-panel, main [data-reveal]';
const TILT_SELECTOR = 'main .bs-card, main .bs-panel, main [data-tilt]';

function motionAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  if (document.documentElement.classList.contains('bandsprint-reduce-motion')) return false;
  if ((window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__) return false;
  return true;
}
const finePointer = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

export const AppEffects: React.FC<{ disabled?: boolean; routeKey?: string }> = ({
  disabled = false,
  routeKey = ''
}) => {
  useEffect(() => {
    if (disabled || !motionAllowed()) return;
    const main = document.getElementById('main-content');
    if (!main || typeof IntersectionObserver === 'undefined') return;
    const cleanups: Array<() => void> = [];

    /* ---- scroll reveal, varied direction + batch stagger ---- */
    let stagger = 0;
    let variantIdx = 0;
    const io = new IntersectionObserver(
      (entries) => {
        let batch = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          el.style.setProperty('--bs-reveal-delay', `${Math.min(batch++, 5) * 60}ms`);
          el.classList.add('bs-inview');
          io.unobserve(el);
        }
        stagger += batch;
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.04 }
    );
    const scan = () => {
      if (!motionAllowed()) return;
      main.querySelectorAll<HTMLElement>(REVEAL_SELECTOR).forEach((el) => {
        if (el.dataset.bsRevealSeen) return;
        if (el.parentElement?.closest('[data-bs-reveal-seen]')) {
          el.dataset.bsRevealSeen = 'nested';
          return;
        }
        el.dataset.bsRevealSeen = '1';
        el.dataset.bsVariant = revealVariant(variantIdx++);
        el.classList.add('bs-reveal');
        /* Spring stagger index for grid/flex children (capped). */
        el.querySelectorAll<HTMLElement>(':scope .grid > *, :scope .flex > *')
          .forEach((child, i) => child.style.setProperty('--bs-stagger-i', String(Math.min(i, 8))));
        io.observe(el);
      });
    };
    scan();
    /* Kinetic typography (reel explainer style): plain-text page
       headings split into words that rise/pop in sequence, one key
       word carrying the amber highlight sweep. Screen readers get the
       untouched heading via aria-label; word spans are aria-hidden.
       Headings with nested markup (icons, links) are left alone. */
    const kineticRestore: Array<{ el: HTMLElement; html: string }> = [];
    const kineticize = (el: HTMLElement) => {
      if (el.dataset.bsKinetic) return;
      const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
      const words = text.split(' ');
      if (words.length < 2 || words.length > 14) return;
      if ([...el.childNodes].some((n) => n.nodeType !== Node.TEXT_NODE)) return;
      el.dataset.bsKinetic = '1';
      kineticRestore.push({ el, html: el.innerHTML });
      el.setAttribute('aria-label', text);
      /* Key word = longest word (the one a reel would colour). */
      let keyIdx = 0;
      words.forEach((w, i) => { if (w.length > words[keyIdx].length) keyIdx = i; });
      el.innerHTML = words.map((w, i) =>
        `<span class="bs-kinetic-head-word${i === keyIdx ? ' bs-kinetic-key' : ''}" aria-hidden="true" style="--bs-word-i:${i}">${w.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`
      ).join(' ');
      el.classList.add('bs-kinetic-head');
    };
    const scanKinetic = () => {
      if (!motionAllowed()) return;
      main.querySelectorAll<HTMLElement>('h1, h2').forEach(kineticize);
      /* Table/list rows cascade like reel list rows. */
      main.querySelectorAll<HTMLElement>('tbody tr').forEach((row, i) => {
        row.style.setProperty('--bs-row-i', String(Math.min(i % 12, 11)));
        row.classList.add('bs-row-cascade');
      });
    };
    scanKinetic();
    cleanups.push(() => {
      kineticRestore.forEach(({ el, html }) => {
        el.innerHTML = html;
        el.classList.remove('bs-kinetic-head');
        el.removeAttribute('aria-label');
        delete el.dataset.bsKinetic;
      });
    });
    /* Shared-element tags: page hero + header logo morph across routes. */
    main.querySelector('h1')?.classList.add('bs-shared-hero');
    document.querySelector('header img, header svg')?.classList.add('bs-shared-logo');
    const mo = new MutationObserver(() => { scan(); scanKinetic(); });
    mo.observe(main, { childList: true, subtree: true });
    cleanups.push(() => { mo.disconnect(); io.disconnect(); });

    /* ---- scroll progress thread + dot-grid parallax (rAF) ---- */
    const bar = document.createElement('div');
    bar.className = 'bs-scroll-progress';
    bar.setAttribute('aria-hidden', 'true');
    document.body.appendChild(bar);
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const p = scrollProgress(window.scrollY, document.documentElement.scrollHeight, window.innerHeight);
        bar.style.transform = `scaleX(${p})`;
        bar.style.opacity = p > 0.01 ? '1' : '0';
        document.documentElement.style.setProperty(
          '--bs-parallax-y', `${Math.min(window.scrollY * 0.05, 90).toFixed(1)}px`);
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    cleanups.push(() => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
      bar.remove();
      document.documentElement.style.removeProperty('--bs-parallax-y');
    });

    /* ---- tap ripple + light haptic (touch + mouse) ---- */
    const onPointerDown = (e: PointerEvent) => {
      if (!motionAllowed()) return;
      const btn = (e.target as HTMLElement).closest<HTMLElement>(
        'main button, header button, nav button, main a.btn-primary, [role="button"]');
      if (!btn || btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true') return;
      if (btn.closest('.bs-exam-quiet')) return;
      const rect = btn.getBoundingClientRect();
      const size = rippleSize(rect.width, rect.height);
      const ripple = document.createElement('span');
      ripple.className = 'bs-ripple';
      ripple.style.width = ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
      if (getComputedStyle(btn).position === 'static') btn.style.position = 'relative';
      btn.classList.add('bs-ripple-host');
      btn.appendChild(ripple);
      window.setTimeout(() => ripple.remove(), 680);
      if (btn.classList.contains('btn-primary') || btn.closest('nav')) {
        try { navigator.vibrate?.(6); } catch { /* haptics optional */ }
      }
    };
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    cleanups.push(() => document.removeEventListener('pointerdown', onPointerDown));

    /* ---- card tilt/spotlight + magnetic CTA (fine pointer) ---- */
    if (finePointer()) {
      let tiltEl: HTMLElement | null = null;
      let magnetEl: HTMLElement | null = null;
      let moveRaf = 0;
      let lastEvent: PointerEvent | null = null;
      const resetTilt = () => {
        if (!tiltEl) return;
        tiltEl.classList.remove('bs-tilt-active');
        tiltEl.style.removeProperty('--bs-tilt-x');
        tiltEl.style.removeProperty('--bs-tilt-y');
        tiltEl = null;
      };
      const resetMagnet = () => {
        if (!magnetEl) return;
        magnetEl.style.removeProperty('translate');
        magnetEl = null;
      };
      const applyMove = () => {
        moveRaf = 0;
        const e = lastEvent;
        if (!e || !motionAllowed()) return;
        const target = e.target as HTMLElement;
        const card = target.closest<HTMLElement>(TILT_SELECTOR);
        if (card !== tiltEl) { resetTilt(); tiltEl = card; }
        if (card && !card.closest('.bs-exam-quiet')) {
          const t = tiltFromPointer(card.getBoundingClientRect(), e.clientX, e.clientY);
          card.style.setProperty('--bs-tilt-x', `${t.rotateX}deg`);
          card.style.setProperty('--bs-tilt-y', `${t.rotateY}deg`);
          card.style.setProperty('--bs-spot-x', `${t.spotX}%`);
          card.style.setProperty('--bs-spot-y', `${t.spotY}%`);
          card.classList.add('bs-tilt-active');
        }
        const cta = target.closest<HTMLElement>('.btn-primary, .bs-liquid-btn');
        if (cta !== magnetEl) { resetMagnet(); magnetEl = cta; }
        if (cta && !cta.closest('.bs-exam-quiet')) {
          const m = magneticOffset(cta.getBoundingClientRect(), e.clientX, e.clientY);
          cta.style.translate = `${m.x}px ${m.y}px`;
        }
      };
      const onMove = (e: PointerEvent) => {
        lastEvent = e;
        if (!moveRaf) moveRaf = requestAnimationFrame(applyMove);
      };
      const onLeave = () => { resetTilt(); resetMagnet(); };
      document.addEventListener('pointermove', onMove, { passive: true });
      document.documentElement.addEventListener('pointerleave', onLeave);
      cleanups.push(() => {
        document.removeEventListener('pointermove', onMove);
        document.documentElement.removeEventListener('pointerleave', onLeave);
        if (moveRaf) cancelAnimationFrame(moveRaf);
        resetTilt(); resetMagnet();
      });
    }

    return () => {
      cleanups.forEach((fn) => fn());
      main.querySelectorAll<HTMLElement>('.bs-reveal').forEach((el) => {
        el.classList.remove('bs-reveal', 'bs-inview');
        delete el.dataset.bsRevealSeen;
        delete el.dataset.bsVariant;
      });
    };
  }, [disabled, routeKey]);

  return null;
};
