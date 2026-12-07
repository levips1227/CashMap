import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export default function CategorySearch({ value, onChange, options, label, onAdd, allowCustom = false }) {
  const [position, setPosition] = useState(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const root = useRef(null);
  const input = useRef(null);
  const menu = useRef(null);
  const id = useId();
  const open = Boolean(position);
  const search = query.trim();
  const choices = options.filter((option) => option.toLowerCase().includes(search.toLowerCase()))
    .map((option) => ({ label: option, value: option, select: () => onChange(option) }));
  if (search && (onAdd || allowCustom) && !options.some((option) => option.toLowerCase() === search.toLowerCase())) {
    choices.push({ label: `${onAdd ? 'Add category' : 'Use'} “${search}”`, select: () => (onAdd || onChange)(search) });
  }
  if (!search && allowCustom && value) choices.unshift({ label: 'Clear category', value: '', select: () => onChange('') });

  const close = useCallback(() => {
    setPosition(null);
    setQuery('');
    setActive(-1);
  }, []);

  const place = useCallback(() => {
    const rect = root.current.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const left = viewport?.offsetLeft ?? 0;
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const right = left + (viewport?.width ?? window.innerWidth);
    const below = bottom - rect.bottom - 6;
    const above = rect.top - top - 6;
    if (rect.bottom <= top || rect.top >= bottom) { close(); return; }
    const placeAbove = below < 160 && above > below;
    const width = Math.min(Math.max(rect.width, 180), right - left - 12);
    setPosition({
      left: Math.max(left + 6, Math.min(rect.left, right - width - 6)), width,
      maxHeight: Math.min(224, placeAbove ? above : below),
      ...(placeAbove ? { bottom: window.innerHeight - rect.top + 2 } : { top: rect.bottom + 2 }),
    });
  }, [close]);

  useEffect(() => {
    if (!open) return undefined;
    const viewport = window.visualViewport;
    const reposition = (event) => {
      if (!(event.target instanceof Node) || !menu.current?.contains(event.target)) place();
    };
    const dismiss = (event) => {
      if (!root.current?.contains(event.target) && !menu.current?.contains(event.target)) close();
    };
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    viewport?.addEventListener('resize', reposition);
    viewport?.addEventListener('scroll', reposition);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      viewport?.removeEventListener('resize', reposition);
      viewport?.removeEventListener('scroll', reposition);
    };
  }, [close, open, place]);

  useEffect(() => {
    if (active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, id]);

  function select(choice) {
    close();
    choice.select();
  }

  function keyDown(event) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) place();
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => choices.length ? Math.min(Math.max(current + offset, 0), choices.length - 1) : -1);
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (choices[active] || choices[0]) select(choices[active] || choices[0]);
    } else if (event.key === 'Tab') {
      close();
    }
  }

  return <div className="category-search" ref={root}>
    <input ref={input} aria-label={label} role="combobox" aria-controls={open ? id : undefined}
      aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined} aria-expanded={open}
      aria-autocomplete="list" value={open ? query : value ?? ''} autoComplete="off"
      placeholder={open ? value || 'Search categories' : 'Select category'}
      onFocus={() => { if (!open) place(); }}
      onClick={() => { if (!open) place(); }}
      onChange={(event) => { setQuery(event.target.value); setActive(-1); place(); }} onKeyDown={keyDown} />
    <button type="button" className="category-search-toggle" tabIndex={-1} aria-label={open ? 'Hide categories' : 'Show categories'}
      onPointerDown={(event) => { if (event.pointerType === 'mouse') event.preventDefault(); }} onClick={() => {
        if (open) close();
        else {
          if (window.matchMedia('(pointer: fine)').matches) input.current.focus({ preventScroll: true });
          place();
        }
      }}>▾</button>
    {open && createPortal(
      <div className="category-search-options" ref={menu} role="listbox" id={id} aria-label="Categories" style={position}>
        {choices.length ? choices.map((choice, index) => (
          <button type="button" role="option" tabIndex={-1} id={`${id}-${index}`} key={choice.value ?? choice.label}
            aria-selected={choice.value === value} className={index === active ? 'is-active' : undefined}
            onPointerDown={(event) => { if (event.pointerType === 'mouse') event.preventDefault(); }}
            onClick={() => select(choice)}>{choice.label}</button>
        )) : <div role="status">No matching categories</div>}
      </div>, document.body)}
  </div>;
}
