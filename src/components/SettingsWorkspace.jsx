import { useEffect, useRef } from 'react';

export function SettingsCard({ title, children, id }) {
  return <section className="settings-card panel" id={id}>
    {title && <h3>{title}</h3>}
    {children}
  </section>;
}

export default function SettingsWorkspace({ groups, selectedId, onSelect, onBack, onFormFocus, busy, message, children }) {
  const selected = groups.flatMap(({ sections }) => sections).find(({ id }) => id === selectedId);
  const titleRef = useRef(null);

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, [selectedId]);

  return (
    <div className="settings-workspace" onFocusCapture={(event) => {
      if (event.target.closest('form, .reset-password-row')) onFormFocus(event.target);
    }}>
      <div className="settings-page-header">
        <h1 className="workspace-title">Settings</h1>
        <button type="button" className="soft-button" onClick={onBack} disabled={busy}>Back to workspace</button>
      </div>
      <div className="settings-layout">
        <nav className="settings-navigation" aria-label="Settings sections">
          {groups.map(({ title, sections }) => (
            <div key={title} className="settings-nav-group">
              <p>{title}</p>
              {sections.map(({ id, label }) => (
                <button type="button" key={id} aria-current={id === selectedId ? 'page' : undefined} onClick={() => onSelect(id)} disabled={busy}>{label}</button>
              ))}
            </div>
          ))}
        </nav>
        <div className="settings-section-picker">
          <label htmlFor="settings-section-select">Settings section</label>
          <select id="settings-section-select" value={selectedId} onChange={(event) => onSelect(event.target.value)} disabled={busy}>
            {groups.map(({ title, sections }) => <optgroup key={title} label={title}>{sections.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</optgroup>)}
          </select>
        </div>
        <section className="settings-page-content" aria-labelledby="settings-section-title" aria-busy={busy}>
          <header className="settings-section-header">
            <h2 id="settings-section-title" tabIndex={-1} ref={titleRef}>{selected?.label}</h2>
            <p>{selected?.description}</p>
          </header>
          {message.message && <div className={message.type === 'error' ? 'banner error' : 'banner success'} role={message.type === 'error' ? 'alert' : 'status'}>{message.message}</div>}
          {children}
        </section>
      </div>
    </div>
  );
}
