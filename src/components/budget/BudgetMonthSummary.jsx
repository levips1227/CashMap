import { formatCurrency } from '../../budgetEngine';

function progress(actual, budget) {
  return budget > 0 ? Math.min(100, Math.max(0, actual / budget * 100)) : actual > 0 ? 100 : 0;
}

export default function BudgetMonthSummary({ month, totals }) {
  const now = new Date();
  const finished = month < `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const savings = finished ? totals.recordedRemaining : totals.projectedRemaining;
  const rows = [
    ['Income', totals.actualIncome, totals.budgetedIncome],
    ['Savings', totals.actualContributions, totals.budgetedSavings],
    ['Expenses', totals.actualExpenses, totals.budgetedExpenses],
  ];
  return <>
    <div className="budget-summary-totals">
      {rows.map(([label, actual, budget]) => (
        <div key={label}>
          <span><span className="budget-progress-pie" aria-hidden="true" style={{ '--progress': `${progress(actual, budget)}%` }} /> {label}</span>
          <b className={label !== 'Expenses' && actual > budget ? 'budget-positive' : ''}>{formatCurrency(actual)} <i>of {formatCurrency(budget)}</i></b>
        </div>
      ))}
    </div>
    <div className="budget-summary-balances">
      <div className="budget-to-budget"><span>Budget surplus</span><b className={totals.budgetedRemaining < 0 ? 'budget-negative' : ''}>{formatCurrency(totals.budgetedRemaining)}</b></div>
      <div className="budget-to-budget" title="Income minus expenses, excluding savings contributions">
        <span>{finished ? 'Actual savings' : 'Projected savings'}</span>
        <b className={savings < 0 ? 'budget-negative' : ''}>{formatCurrency(savings)}</b>
      </div>
    </div>
  </>;
}
