import { createContext, useContext } from 'react';

export const ROUTINE_WARNINGS = [
  { id: 'transaction-delete', label: 'Deleting standalone cash transactions', storageKey: 'cashmap.skipTransactionDeleteWarning' },
  { id: 'bank-ignore', label: 'Ignoring unlinked bank items', storageKey: 'cashmap.skipIgnoreBankWarning' },
];

export const ActionFeedbackContext = createContext({
  confirm: async () => false,
  notifyUndo() {},
  warnings: {},
  setWarningEnabled() {},
  clearNotices() {},
});

export function useActionFeedback() {
  return useContext(ActionFeedbackContext);
}
