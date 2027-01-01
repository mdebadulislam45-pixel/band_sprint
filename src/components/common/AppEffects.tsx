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
/* Same targets without the `main` ancestor, for scanning only the
   subtree a mutation actually added (see MutationObserver below). */
const REVEAL_INNER_SELECTOR =
  'section, article, .bs-card, .bs-panel, [data-reveal]';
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
    /* Perf (2027-01-01): scans are scoped. The first pass covers the
       whole route; later passes cover only subtrees a mutation added.
       The old observer re-ran full-main querySelectorAll scans (reveal
       + kinetic + table rows) on EVERY mutation batch — typing, timers
       and toasts all paid a whole-page scan each time. */
    const scan = (root: ParentNode = main, includeSelf = false) => {
      if (!motionAllowed()) return;
      const candidates: HTMLElement[] = [];
      if (includeSelf && root instanceof HTMLElement && root.matches(REVEAL_INNER_SELECTOR)) {
        candidates.push(root);
      }
      root.querySelectorAll<HTMLElement>(
        root === main ? REVEAL_SELECTOR : REVEAL_INNER_SELECTOR
      ).forEach((el) => candidates.push(el));
      candidates.forEach((el) => {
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
    const scanKinetic = (root: ParentNode = main, includeSelf = false) => {
      if (!motionAllowed()) return;
      if (includeSelf && root instanceof HTMLElement && root.matches('h1, h2')) {
        kineticize(root);
      }
      root.querySelectorAll<HTMLElement>('h1, h2').forEach(kineticize);
      /* Table/list rows cascade like reel list rows. Rows already
         tagged are skipped instead of re-styled on every scan. */
      const rows: HTMLElement[] = [];
      if (includeSelf && root instanceof HTMLElement && root.matches('tbody tr')) rows.push(root);
      root.querySelectorAll<HTMLElement>('tbody tr').forEach((row) => rows.push(row));
      rows.forEach((row, i) => {
        if (row.classList.contains('bs-row-cascade')) return;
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
    /* Incremental + coalesced: collect added element roots, scan only
       those subtrees once per animation frame. Mutations this layer
       itself causes (kinetic word spans, ripples) are ignored, and a
       burst of React commits collapses into a single scoped pass. */
    let docHeight = document.documentElement.scrollHeight;
    const pendingRoots = new Set<HTMLElement>();
    let scanRaf = 0;
    const flushScans = () => {
      scanRaf = 0;
      const roots = [...pendingRoots];
      pendingRoots.clear();
      for (const root of roots) {
        if (!root.isConnected) continue;
        scan(root, true);
        scanKinetic(root, true);
      }
      /* Content height may have changed; refresh the scroll-progress
         denominator here instead of reading layout on every scroll. */
      docHeight = document.documentElement.scrollHeight;
    };
    const mo = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (!(node instanceof HTMLElement)) return;
          if (node.classList.contains('bs-ripple')) return;
          if (node.closest('[data-bs-kinetic]')) return;
          pendingRoots.add(node);
        });
      }
      if (pendingRoots.size && !scanRaf) {
        scanRaf = requestAnimationFrame(flushScans);
      }
    });
    mo.observe(main, { childList: true, subtree: true });
    cleanups.push(() => {
      mo.disconnect();
      io.disconnect();
      if (scanRaf) cancelAnimationFrame(scanRaf);
      pendingRoots.clear();
    });

    /* ---- scroll progress thread + dot-grid parallax (rAF) ---- */
    const bar = document.createElement('div');
    bar.className = 'bs-scroll-progress';
    bar.setAttribute('aria-hidden', 'true');
    document.body.appendChild(bar);
    let raf = 0;
    /* Parallax var lives on .page-shell (the element whose ::before
       consumes it), not <html>: a custom-property write on the root
       invalidates style inheritance for the whole document on every
       scroll frame. Quantized to whole px and skipped when unchanged. */
    const parallaxHost =
      document.querySelector<HTMLElement>('.page-shell') ?? document.documentElement;
    let lastParallax = -1;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const p = scrollProgress(window.scrollY, docHeight, window.innerHeight);
        bar.style.transform = `scaleX(${p})`;
        bar.style.opacity = p > 0.01 ? '1' : '0';
        const parallax = Math.round(Math.min(window.scrollY * 0.05, 90));
        if (parallax !== lastParallax) {
          lastParallax = parallax;
          parallaxHost.style.setProperty('--bs-parallax-y', `${parallax}px`);
        }
      });
    };
    const onResize = () => {
      docHeight = document.documentElement.scrollHeight;
      onScroll();
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    cleanups.push(() => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      if (raf) cancelAnimationFrame(raf);
      bar.remove();
      parallaxHost.style.removeProperty('--bs-parallax-y');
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
      /* Rects are cached on element entry and dropped on scroll/resize:
         getBoundingClientRect() after style writes forced layout on
         every pointermove frame. The pre-transform rect is also the
         steadier reference for tilt maths. */
      let tiltRect: DOMRect | null = null;
      let magnetRect: DOMRect | null = null;
      let moveRaf = 0;
      let lastEvent: PointerEvent | null = null;
      const resetTilt = () => {
        if (!tiltEl) return;
        tiltEl.classList.remove('bs-tilt-active');
        tiltEl.style.removeProperty('--bs-tilt-x');
        tiltEl.style.removeProperty('--bs-tilt-y');
        tiltEl = null;
        tiltRect = null;
      };
      const resetMagnet = () => {
        if (!magnetEl) return;
        magnetEl.style.removeProperty('translate');
        magnetEl = null;
        magnetRect = null;
      };
      const applyMove = () => {
        moveRaf = 0;
        const e = lastEvent;
        if (!e || !motionAllowed()) return;
        const target = e.target as HTMLElement;
        const card = target.closest<HTMLElement>(TILT_SELECTOR);
        if (card !== tiltEl) {
          resetTilt();
          tiltEl = card;
          tiltRect = card ? card.getBoundingClientRect() : null;
        }
        if (card && tiltRect && !card.closest('.bs-exam-quiet')) {
          const t = tiltFromPointer(tiltRect, e.clientX, e.clientY);
          card.style.setProperty('--bs-tilt-x', `${t.rotateX}deg`);
          card.style.setProperty('--bs-tilt-y', `${t.rotateY}deg`);
          card.style.setProperty('--bs-spot-x', `${t.spotX}%`);
          card.style.setProperty('--bs-spot-y', `${t.spotY}%`);
          card.classList.add('bs-tilt-active');
        }
        const cta = target.closest<HTMLElement>('.btn-primary, .bs-liquid-btn');
        if (cta !== magnetEl) {
          resetMagnet();
          magnetEl = cta;
          magnetRect = cta ? cta.getBoundingClientRect() : null;
        }
        if (cta && magnetRect && !cta.closest('.bs-exam-quiet')) {
          const m = magneticOffset(magnetRect, e.clientX, e.clientY);
          cta.style.translate = `${m.x}px ${m.y}px`;
        }
      };
      const invalidateRects = () => { tiltRect = null; magnetRect = null; resetTilt(); resetMagnet(); };
      const onMove = (e: PointerEvent) => {
        lastEvent = e;
        if (!moveRaf) moveRaf = requestAnimationFrame(applyMove);
      };
      const onLeave = () => { resetTilt(); resetMagnet(); };
      document.addEventListener('pointermove', onMove, { passive: true });
      document.documentElement.addEventListener('pointerleave', onLeave);
      window.addEventListener('scroll', invalidateRects, { passive: true });
      window.addEventListener('resize', invalidateRects, { passive: true });
      cleanups.push(() => {
        document.removeEventListener('pointermove', onMove);
        document.documentElement.removeEventListener('pointerleave', onLeave);
        window.removeEventListener('scroll', invalidateRects);
        window.removeEventListener('resize', invalidateRects);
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
