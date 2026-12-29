import { useEffect, useRef, useState } from 'react';
import { useActionFeedback } from './useActionFeedback';

// Undo can outlive the manager that issued it. Keep writes in order across remounts.
let writes = Promise.resolve();
const updates = new EventTarget();

export default function useLoanArchive(householdId, request, applyState) {
  const { confirm, notifyUndo } = useActionFeedback();
  const [deletedLoans, setDeleted] = useState([]);
  const [loanError, setError] = useState('');
  const [archiving, setBusy] = useState(false);
  const version = useRef(0);
  const fromServer = useRef(false);

  function apply(state) {
    if ((state.archiveVersion || 0) < version.current) return;
    version.current = state.archiveVersion || 0;
    fromServer.current = true;
    setDeleted(state.deletedLoans || []);
    applyState(state);
    setError('');
  }

  useEffect(() => {
    const receive = ({ detail }) => {
      if (detail.householdId === householdId) apply(detail.state);
    };
    updates.addEventListener('archive', receive);
    return () => updates.removeEventListener('archive', receive);
  });

  async function load() {
    await writes.catch(() => {});
    const result = await request('/api/legacy-loans/state');
    apply(result.state);
  }

  async function save(state) {
    const body = { ...state, householdId, archiveVersion: version.current };
    const persist = () => request('/api/legacy-loans/state', { method: 'PUT', body });
    writes = writes.then(persist, persist);
    try {
      await writes;
      setError('');
    } catch (error) { setError(error.message); }
  }

  async function change(action, loan, deletionId) {
    if (action === 'delete' && !await confirm({
      title: `Delete ${loan.BorrowerName} (${loan.LoanID})?`,
      message: 'This loan will leave active reports and payoff calculations. You can restore it with all payments and draws from Deleted loans.',
      acknowledgement: 'I want to delete this loan.',
      confirmLabel: 'Delete loan', danger: true,
    })) return;
    const body = { action, id: loan.id, loanId: loan.LoanID, householdId, deletionId, archiveVersion: version.current };
    setBusy(true);
    try {
      const operation = writes.then(async () => {
        const { state, undo } = await request('/api/legacy-loans/archive', { method: 'POST', body });
        updates.dispatchEvent(new CustomEvent('archive', { detail: { householdId, state } }));
        return undo;
      });
      writes = operation.catch(() => {});
      const undo = await operation;
      if (undo) notifyUndo(`Deleted ${loan.BorrowerName} (${loan.LoanID}).`, () => change('undo', loan, undo.token), undo.expiresAt);
    } catch (error) {
      if (action === 'undo') throw error;
      setError(error.message);
    } finally { setBusy(false); }
  }
  return { deletedLoans, loanError, setError, archiving, change, load, save, fromServer };
}
