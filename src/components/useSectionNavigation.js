import { useLayoutEffect, useRef, useState } from 'react';

function canSwipe(event) {
  if (event.touches.length !== 1 || !window.matchMedia('(max-width: 820px)').matches) return false;
  const x = event.touches[0].clientX;
  // Leave screen edges to browser history and system gestures.
  if (x < 24 || x > window.innerWidth - 24 || window.visualViewport?.scale > 1) return false;
  if (event.target.closest('dialog, [role="dialog"], .fixed, input, select, textarea, .lr-document-scroll, .loan-popup, .workspace-nav, .workspace-profile-menu, [contenteditable], [draggable="true"], [role="slider"]')) return false;
  for (let node = event.target; node && node !== event.currentTarget; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return false;
  }
  return true;
}

function reset(start) {
  if (!start) return;
  clearTimeout(start.timer);
  start.shell.classList.remove('is-swiping', 'is-settling');
  start.shell.style.removeProperty('--swipe-x');
  start.shell.style.removeProperty('--swipe-side');
}

export default function useSectionNavigation(householdId, section) {
  const positions = useRef(new Map());
  const pending = useRef(null);
  const gesture = useRef(null);
  const value = section?.value;
  const [target, setTarget] = useState(null);
  const preview = target?.to ?? null;
  if (target && (target.from !== value || target.householdId !== householdId)) setTarget(null);

  useLayoutEffect(() => {
    positions.current.clear();
    pending.current = null;
  }, [householdId]);

  useLayoutEffect(() => {
    if (!value || pending.current !== value) return;
    pending.current = null;
    const saved = positions.current.get(value);
    const ledger = document.querySelector('.ledger-table-wrap');
    if (ledger && saved) {
      ledger.scrollTop = saved.top;
      ledger.scrollLeft = saved.left;
    }
    window.scrollTo(0, saved?.y ?? 0);
  }, [value]);

  useLayoutEffect(() => () => {
    reset(gesture.current);
    gesture.current = null;
  }, [value, householdId]);

  useLayoutEffect(() => {
    const page = gesture.current?.shell.querySelector('.swipe-preview');
    if (page && preview) page.scrollTop = positions.current.get(preview)?.y ?? 0;
  }, [preview]);

  if (!section) return {};
  function select(next) {
    if (!next || next === value) return;
    const ledger = document.querySelector('.section-pane .ledger-table-wrap');
    positions.current.set(value, { y: window.scrollY, top: ledger?.scrollTop, left: ledger?.scrollLeft });
    pending.current = next;
    section.onChange(next);
  }

  function drag(start, dx) {
    const side = dx < 0 ? 1 : -1;
    const index = section.options.findIndex(([key]) => key === value);
    const next = section.options[index + side]?.[0];
    if (!next) {
      if (start.next) start.shell.style.setProperty('--swipe-x', '0px');
      return;
    }
    if (start.next !== next) {
      start.next = next;
      start.side = side;
      if (!start.reduced) {
        start.shell.classList.add('is-swiping');
        start.shell.style.setProperty('--swipe-side', (side * start.width) + 'px');
        setTarget({ from: value, to: next, householdId });
      }
    }
    // Move both pages without rerendering the ledger on each touch.
    if (!start.reduced) start.shell.style.setProperty('--swipe-x', (-side * Math.min(Math.abs(dx), start.width)) + 'px');
  }

  function finish(commit) {
    const start = gesture.current;
    if (!start || start.timer) return;
    const done = () => {
      if (gesture.current !== start) return;
      reset(start);
      gesture.current = null;
      setTarget(null);
      if (commit) select(start.next);
    };
    if (!start.next || start.reduced) return done();
    start.shell.classList.add('is-settling');
    start.shell.style.setProperty('--swipe-x', commit ? (-start.side * start.width) + 'px' : '0px');
    start.timer = setTimeout(done, 200);
  }

  const touchHandlers = {
    onTouchStart(event) {
      if (gesture.current) return finish(false);
      if (!canSwipe(event)) return;
      const { clientX, clientY } = event.touches[0];
      gesture.current = {
        shell: event.currentTarget, width: window.innerWidth,
        x: clientX, y: clientY, time: event.timeStamp,
        reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      };
    },
    onTouchMove(event) {
      const start = gesture.current;
      if (!start || start.timer) return;
      if (event.touches.length !== 1) return finish(false);
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = Math.abs(touch.clientY - start.y);
      if (!start.next && dy > 9 && dy > Math.abs(dx)) return finish(false);
      if (start.next || (Math.abs(dx) > 9 && Math.abs(dx) > dy * 1.6)) drag(start, dx);
    },
    onTouchCancel() { finish(false); },
    onTouchEnd(event) {
      const start = gesture.current;
      if (!start || start.timer) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - start.x;
      const distance = Math.abs(dx);
      if (event.touches.length || distance < 2 * Math.abs(touch.clientY - start.y)) return finish(false);
      const flick = distance > 45 && distance > (event.timeStamp - start.time) * 0.45;
      if (flick || distance > start.width * 0.28) {
        drag(start, dx);
        return finish(-start.side * dx > 0);
      }
      finish(false);
    },
  };
  return { navigation: { ...section, onChange: select }, touchHandlers, preview };
}
