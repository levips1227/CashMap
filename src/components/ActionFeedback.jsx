import { useCallback, useEffect, useRef, useState } from 'react';
import { ActionFeedbackContext, ROUTINE_WARNINGS } from './useActionFeedback';

function Confirmation({ request, onAnswer }) {
  const dialog = useRef(null);
  const [skip, setSkip] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} className="action-confirmation" aria-labelledby="confirm-title" aria-describedby="confirm-message" onCancel={(event) => {
      event.preventDefault();
      onAnswer(false);
    }}>
      <h2 id="confirm-title">{request.title}</h2>
      <p id="confirm-message">{request.message}</p>
      {request.acknowledgement && <label className="action-confirmation-preference">
        <input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />
        {request.acknowledgement}
      </label>}
      {request.skipKey && <label className="action-confirmation-preference"><input type="checkbox" checked={skip} onChange={(event) => setSkip(event.target.checked)} /> Don’t warn again for this action</label>}
      <div className="form-actions">
        <button type="button" className="soft-button" autoFocus onClick={() => onAnswer(false)}>Cancel</button>
        <button type="button" disabled={Boolean(request.acknowledgement && !acknowledged)} className={request.danger ? 'primary-button danger-button' : 'primary-button'} onClick={() => onAnswer(true, skip)}>{request.confirmLabel || 'Continue'}</button>
      </div>
    </dialog>
  );
}

function UndoNotice({ notice, dismiss }) {
  const [paused, setPaused] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (undoing || error || paused) return undefined;
    const remaining = notice.expiresAt ? notice.expiresAt - Date.now() : 12000;
    const timeout = setTimeout(() => dismiss(notice.id), Math.max(0, Math.min(12000, remaining)));
    return () => clearTimeout(timeout);
  }, [dismiss, error, notice.expiresAt, notice.id, paused, undoing]);

  useEffect(() => {
    if (!notice.expiresAt || undoing || error) return undefined;
    const timeout = setTimeout(() => dismiss(notice.id), Math.max(0, notice.expiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [dismiss, error, notice.expiresAt, notice.id, undoing]);

  async function undo() {
    setUndoing(true);
    setError('');
    try {
      await notice.undo();
      dismiss(notice.id);
    } catch (failure) {
      setError(failure.message || 'Could not undo this change.');
      setUndoing(false);
    }
  }

  return (
    <div className="action-notice" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}>
      <p role={error ? 'alert' : 'status'}>{error || notice.message}</p>
      <button type="button" className="soft-button" disabled={undoing} onClick={undo}>{undoing ? 'Undoing…' : 'Undo'}</button>
      <button type="button" className="link-button" aria-label="Dismiss notification" disabled={undoing} onClick={() => dismiss(notice.id)}>×</button>
    </div>
  );
}

export default function ActionFeedback({ children }) {
  const [request, setRequest] = useState(null);
  const [notices, setNotices] = useState([]);
  const [warnings, setWarnings] = useState(() => Object.fromEntries(ROUTINE_WARNINGS.map(({ id, storageKey }) => {
    try { return [id, localStorage.getItem(storageKey) !== 'true']; } catch { return [id, true]; }
  })));
  const pending = useRef(null);
  const nextNoticeId = useRef(0);
  const dismiss = useCallback((id) => setNotices((current) => current.filter((notice) => notice.id !== id)), []);

  function confirm(options) {
    if (pending.current) return Promise.resolve(false);
    if (options.skipKey && warnings[options.skipKey] === false) return Promise.resolve(true);
    return new Promise((resolve) => {
      pending.current = resolve;
      setRequest(options);
    });
  }

  function answer(confirmed, skip) {
    if (confirmed && skip && request?.skipKey) setWarningEnabled(request.skipKey, false);
    const resolve = pending.current;
    pending.current = null;
    setRequest(null);
    resolve?.(confirmed);
  }

  function notifyUndo(message, undo, expiresAt) {
    const id = ++nextNoticeId.current;
    setNotices((current) => [...current, { id, message, undo, expiresAt }]);
  }

  function setWarningEnabled(id, enabled) {
    const warning = ROUTINE_WARNINGS.find((option) => option.id === id);
    if (!warning) return;
    setWarnings((current) => ({ ...current, [id]: enabled }));
    try {
      if (enabled) localStorage.removeItem(warning.storageKey);
      else localStorage.setItem(warning.storageKey, 'true');
    } catch { /* Browser preferences are optional. */ }
  }

  return (
    <ActionFeedbackContext.Provider value={{ confirm, notifyUndo, warnings, setWarningEnabled, clearNotices: () => setNotices([]) }}>
      {children}
      <div className="action-notices">{notices.map((notice) => <UndoNotice key={notice.id} notice={notice} dismiss={dismiss} />)}</div>
      {request && <Confirmation request={request} onAnswer={answer} />}
    </ActionFeedbackContext.Provider>
  );
}
