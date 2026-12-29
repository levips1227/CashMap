# Changelog

## 1.12.3

- Swipe between subtabs in Transactions, Accounts, and Loans on mobile. The next tab follows your finger, and returning to a tab restores its scroll position on mobile and desktop.
- Add a translucent floating navigation bar on phones, keep desktop subtabs visible while scrolling, and update the Budget settings icon.
- Give Loan Details, Calculator, and Reports the full workspace width. Search by borrower or loan ID in the header, and use the Loan Details menu to duplicate or delete a loan.
- Require confirmation before deleting a loan. Undo the deletion from the banner or restore the loan later from Deleted loans, including its payments and draws.
- Use US Letter for loan report previews and PDF downloads. Fit the whole page by default and add zoom controls, pinch-to-zoom, and page navigation.

## 1.12.2

- Add a Savings & Investments budget section between Income and Expenses. Savings categories and categorized transfers count toward savings goals, while credit-card transfers stay excluded. Budget surplus reserves the savings goal, projected savings excludes contributions, and completed months show actual savings.
- Show budget surplus and projected or actual savings in the monthly summary.

## 1.12.1

- Put the Excel and CSV importer behind an Import file button in Transactions Review. Stage standard CashMap files and Apple Card exports for review before posting, while retaining the batch-entry importer.

## 1.12.0

- Add a compact Review import dialog for Excel and CSV files. Stage standard CashMap imports and Apple Card transaction exports for categorizing, matching, and posting. Preserve Apple categories and use the configured card payment account for payment transfers.
- Count categorized transfers as expense activity in the matching budget category. Transfers categorized as Transfer and transfers involving a credit-card account remain outside category budgets.

## 1.11.2

- Match Plaid charges to projected recurring transactions directly in Review, individually or in bulk. Matching saves the scheduled occurrence once and preserves its category and notes.
- Keep checkboxes square on touchscreens.
- Use polling for the Windows development server to prevent file watcher crashes on network drives.

## 1.11.1

- Update linked Plaid transactions in place when a changed charge posts. Apply the bank amount and date and mark the ledger entry cleared.
- Refresh all mapped Plaid accounts from Transactions → Review.
- Share a searchable category picker between Review and Ledger edits, and improve the mobile Ledger editor layout and touch controls.

## 1.11.0

- Add a responsive workspace shell with desktop and phone navigation, shared themes and buttons, a compact forecast, and card layouts for transactions.
- Fit up to three months in the desktop budget and show all four category amounts in one row on phones.
- Add Ledger search by transaction name, account, category, memo, date, amount, direction, or status within the current filters.
- Move Settings into a dedicated workspace view with personal, workspace, and administrative sections. Put quick appearance controls in the profile menu and preserve existing access rules.
- Add confirmation preferences and timed Undo for standalone ledger deletions and bank ignores. Keep confirmation required for operations with linked records or other downstream effects.

## 1.10.6

- Review Plaid recurring streams by account, inspect matching imported activity, create prefilled rules, and ignore or restore suggestions.
- Clarify budget copy actions, add prior actual and nine-month averages, and keep currency columns compact and formatted.
- Add a close control to statement review, open transaction edits directly from payment calculations, and suggest card-credit allocation from prior choices for the same card and merchant.
- Improve ledger date spacing and keep direction badges stacked above amounts.
- Add credit-card statement review and reconciliation, including exact closing dates, independent weekend adjustment, statement-only transaction dates and credit allocation, plus a breakdown of projected payments.
- Automatically check mapped Plaid connections once per Eastern-time day when an editable household is first opened, and clarify the manual account and transaction controls.
- Keep deleted Plaid-linked bank items in Ignored, allow linked ledger entries to be unmatched or unposted, support edited names before posting, and add bulk ignore in transaction review.
- Correct credit-card payment forecasts for closed statements by applying later credits and payments through the due date while leaving new purchases in the following cycle. Closed statements use the calculated amount rather than the open-statement placeholder.

## 1.10.5

- Reworked budget rows with fixed Income and Expenses parents, optional subgroups, separate totals, clearer column labels and in-place transaction editing. Categories can move to a parent when a subgroup is deleted.
- Added category management in budget settings, inline creation during Plaid review, hidden-category recovery, and automatic display of categories with values in the visible months.
- Use category type to group opposite-flow activity, so refunds offset their expense category. When income and expense categories share a name, transaction direction determines which category receives the activity.
- Added an ignored Plaid transactions list with restore to review, and improved dialog dismissal and unsaved-change warnings.
- Restore the active workspace view and position after refresh while the existing session remains valid.
- Added focused budget, category and server checks and removed filesystem watcher dependencies from rendering checks.

## 1.10.4

- Prevent incomplete projection dates and budget months from crashing the page while typing.
- Suggest exact-date, exact-amount transaction matches even when Plaid labels a payroll deposit as a transfer, while leaving same-day ambiguity for review.
- Move recurring rule and reconciliation entry into dialogs and display recurring rules in a compact ledger-style table.
- Combine recurring-rule details and scheduled transaction editing into tabs in one editor.
- Make Overview and Accounts layouts adapt to the available screen width, including the reconciliation tables.

## 1.10.3

- Sync Plaid transactions only for mapped accounts using separate account cursors; hide previously staged activity for unmapped accounts without deleting it.
- Add account filtering and sortable date, description, and account columns to transaction review.

## 1.10.2

- Require review before matching new Plaid activity, allow explicit matching of existing cleared transactions, and protect account opening balances.
- Block repeated connections to the same institution within a household and retain existing ledger entries during bank changes.
- Plaid Production requires explicit configuration and validation; sync remains manual and reconnect update mode is not implemented.

## 1.10.1

- Added a Plaid Sandbox connection workflow with isolated test data, encrypted access tokens, account mapping, manual sync, and transaction review.
- Added a review tab with merchant-history and Plaid-category suggestions, matching, transfers, and bulk category editing and posting.
- Preserved links between reviewed pending transactions and their posted versions; changed amounts remain in review without overwriting the ledger.
- Moved bank connections to Accounts and added an account editor dialog, including an opening-date warning for imported card transactions.
- Fixed Loan Manager background and inherited text colors for light and dark themes.
- Plaid Production remains disabled by default. Manual sync is required; production OAuth, imports, transfer matching, security, and recovery still need end-to-end validation before real accounts are connected.

## Credit cards and cash flow

- Added separate credit-card accounts and statement-cycle payment forecasts with a configurable estimate floor and optional weekend adjustment.
- Kept card purchases in category budgets and cash-to-card payments in cash flow without treating the payment as another category expense.
- Added All activity, Cash flow, and Credit cards ledger views and account selection. Existing loan records remain separate.
- Added isolated forecast and API checks; Plaid support was added in 1.10.1.

## Budget label visibility

- Let category and group labels use the available column width and wrap when needed, with hover controls layered over the row and dropdown indicators drawn as arrows.

## Budget interactions and settings

- Added hover-revealed row controls, whole-label drag previews and insertion markers, and made the Income group movable.
- Added expense totals in the column headers and a filtered transaction list for cleared and projected amounts.
- Centered month controls and exposed supported budget settings, with per-device month and summary preferences.

## Budget group and category tools

- Strengthened month dividers and added inline category creation from group headers.
- Added persistent drag-and-drop ordering and move controls, group sorting, rename, hide/show, and deletion safeguards that preserve transaction and recurring history.

## Budget layout refinements

- Put income before expense groups, narrowed the grid when fewer months are displayed, and emphasized the separators between months.
- Added inline group creation and automatic dismissal for budget menus and transaction-activity popups.

## Compact multi-month budget workspace

- Reworked the budget table and month summaries around Actual Budget's compact layout, with one to six editable desktop months and a single month on phones.
- Added per-month actions to copy the previous budget, set budgets to zero, or use 3-, 6-, or 12-month averages of cleared activity. Category menus contain group, carry-forward, and notes controls.
- Moved projection-window controls off the budget page and retained CashMap's projected column and transaction details.

## Budget workspace safety and monthly editing

- Added direct monthly amount editing in both displayed months, including zero overrides; category creation and group/carry-forward changes save without a bulk save of unrelated values.
- Added activity details for cleared and projected category totals and included generated recurring occurrences in carryover calculations.
- Corrected tracking and envelope carryover, retained bank import identities for resolved items, prevented reuse of stale sync matches, and made unreadable data stores fail without replacing their contents.
- Added representative budget calculation checks. Interactive layout and live bank verification remain outstanding.

## Budget mobile layout

- Show only the selected month's summary and budget values on narrow screens; month navigation selects the displayed month.
- Added a desktop selector for one or two visible budget months.

## Actual Budget migration rehearsal

- Backed up the active CashMap JSON before conversion and verified its SHA-256 matches the source.
- Detected a later change to household activity timestamps, preserved that current snapshot in a second verified backup, and reran the local conversion proof against it.
- Added an isolated conversion proof using Actual Budget's official Node API. It checks CashMap accounts, transactions, budget allocations, recurring schedules, transfer pairs, account totals, and an exact archive round trip without replacing the active database.
- Ran the same conversion against Actual's official sync server in a temporary data directory; both household budgets synced and the Actual web route served successfully.
- Clarified that CashMap-only records are archived but not yet available through live extension workflows, the Actual UI has not had interactive end-to-end verification, and no cutover has occurred.
- Documented remaining work: integrate Actual's original React budget UI and core, then migrate and verify CashMap household, loan, override, and bank-sync workflows before cutover.

## Budget tracking workspace

- Reworked the budget interface around Actual Budget's grouped, multi-month table and monthly summary cards, adapted to CashMap's existing ledger and visual theme.
- Added an adapter that maps CashMap budget records into Actual Budget's category/group model and a dedicated budget-table module for CashMap month data.
- Added previous/next month navigation, category grouping, and side-by-side current and upcoming month summaries.
- Added persistent Tracking and Envelope modes in Settings > Budget. Envelope mode carries unspent category balances forward.
- Added SimpleFIN setup token linking, bank-to-CashMap account mapping, syncing, and a transaction review queue.
- Automatically clears exact account and amount matches within two business days; review unmatched and ambiguous imports to match, add, or ignore.
- Encrypts SimpleFIN Access URLs at rest with the server `JWT_SECRET` and keeps them out of API bootstrap responses.
- Documented the Actual Budget source adaptation and MIT attribution in `THIRD_PARTY_NOTICES.md`.
- Fixed the budget view render error caused by referencing an unimported React namespace fragment.


## Ledger editing and dark mode contrast

- Edit transaction fields in place on desktop and mobile, with Save and Cancel next to the row actions.
- Center the ledger and tighten desktop row spacing.
- Improve dark contrast for account chart series, chart labels, and Loan Manager controls and text.


## Navigation, transaction editing, and appearance

- Placed date presets beside Projection Window across workspace pages and renamed Next 90 Days.
- Moved Recurring Payments into Transactions and Reconciliation into Accounts.
- Opened single and batch transaction entry in a dialog and moved editing into the ledger row or mobile card.
- Added a device-specific Light, Dark, or System preference in Settings > Profile. Report documents retain their print palette.


## Shorter mobile card header

- Move the amount to the top right beside the date/title, with direction/status badges underneath; remove the separate amount row.
- Keep text sizes, selection, account/category, balances, and actions unchanged; long content can wrap within the card.

## Mobile control widths and denser transaction cards

- Constrain date/month controls and Safari date internals to field widths, reduce padding without shrinking text, and stack date filters below 360px.
- Remove excess mobile button stretching and minimum control widths; wrap account/actions and constrain planner, report, and summary layouts.
- Place flow/status badges left of the transaction amount; show account, category, both balances, and edit/delete actions directly without Details.
- Preserve desktop and PDF layouts and existing transaction handlers; update card rendering checks.

## Mobile Transactions and compact top navigation

- Added a mobile-only top navigation selector while retaining desktop tabs.
- Present filtered/sorted ledger entries as phone cards with expandable Details, shared selection, and existing edit/delete actions.
- Collapse the phone transaction editor until needed; open and scroll to it when editing.
- Stack batch-entry fields into labeled mobile rows without changing import/save logic.
- Constrain grid/panel widths and fit header, account, date, and status controls to vertical screens; use 16px mobile inputs to avoid iOS focus zoom.
- Preserve desktop ledger/editor presentation and approved report/PDF layouts. Add component rendering checks; live phone viewport verification remains outstanding.

## Consistent reports palette and button feedback

- Replaced report-dashboard purple colors with the shared blue-green gradient and matching selection accents.
- Added CSS-only glow, slight hover lift, and press feedback for enabled buttons across the app, plus visible keyboard focus.
- Respect reduced motion and hover-capable pointers; leave disabled controls stationary and retain warm glow colors for destructive buttons.
- Mobile layouts remain unchanged pending review with the user.

## Loan date formatting and report identification

- Display loan dates as MM-DD-YYYY in Loan Manager, report previews, charts, and PDFs; retain ISO date storage and native date inputs.
- Rename dashboard reports to Monthly Statement, Interest Report, and Principal & Balance Report.
- Add Report Period and loans selected labels to the period reports, followed by one six-column loan information row per selected loan. Outstanding principal is the period-end applied balance; maturity follows the loan schedule.
- Preserve the working PDF downloader and three-month-wide monthly breakdown.

## Statement reference alignment and compact report layouts

- Tightened statement account-box line spacing, added separators above Regular Payment and Total Amount Due, bolded totals, removed internal vertical table borders, and added the reference-style outer frame.
- Preview and PDF monthly breakdowns now show three separate months across each row; 12 months occupy four rows. Each month retains interest and principal totals. This supersedes the one-month-per-row layout below.
- Removed applied-date text from recorded activity and reduced row padding/font size. Applied-installment calculations remain unchanged.
- Added shared month-row grouping and checks for full-year and partial rows; rendered and checked sample PDFs.

## PDF downloader restoration and monthly table correction

- Restored direct jsPDF/AutoTable generation, the previously working export path; removed html-to-image and the click-time module import.
- Recreated monthly statement sections with neutral colors and paired information boxes; kept the existing statement preview. PDFs have selectable text and automatic pagination.
- Changed monthly breakdowns to one month per row and three columns (month, interest paid, principal paid), matching the supplied example. Applied-installment calculations are preserved.
- Added direct PDF generation checks for both report types, statement sections, and long transaction tables.

The entries below describe earlier iterations; capture-based generation and month cards were superseded by this restoration.

## October 23, 2026 — Loan report corrections

- Replaced the failing html2canvas export path with browser-native SVG rendering through html-to-image. The PDF still uses the preview document, preserving its statement layout. Removed the manual CSS color and grid conversion layer.
- Export each PDF page separately to avoid browser limits on tall canvases. Preserve row/block boundaries where possible, keep direct downloads, clean up temporary export elements, and show the underlying error if export fails.
- Assign scheduled report payments to the installment due date produced by the existing loan servicing engine. Early, late, and split payments follow the same installment assignment used for servicing; grace days continue to control late-interest handling, not a newly invented reporting window.
- Apply the same payment-period basis to report filters, summary totals, monthly totals, and principal balances. A September 30 payment toward October 1 appears in October. Principal-only extras, draws, and originations retain actual dates. Unusable schedules fall back to recorded dates.
- Show both payment date and applied date in transaction activity. Keep original recorded payment amounts and avoid modifying stored data when reports replay installment assignments.
- Condense monthly breakdowns into three columns and explain the reporting basis in the preview/PDF.
- Add regression checks for split early installments, year boundaries, actual-date principal extras, summary reconciliation, and non-mutating reports.

### Earlier report dashboard changes

- Restored standalone PDF downloads in place of browser printing.
- Added interest and principal/balance reports with date presets, custom dates, and one/several/all loan selection using borrower and loan checkboxes.
- Added statement-style previews, loan summaries, monthly totals, transaction activity, and missing-origination warnings.

## Additional implementation history moved from README

These notes preserve the original implementation summaries. Earlier capture-based PDF approaches and intermediate mobile layouts were superseded by the later entries above; use the README and report reference for current instructions and behavior.

### Report changes — October 23, 2026

Fixed Loan Manager report generation calling `window.print()`. Added direct PDF downloads and a reports dashboard. Follow-up: PDF downloads now capture the preview document itself using browser-native SVG capture (html-to-image) and jsPDF, replacing the separate PDF template so the statement layout stays consistent. Added multi-loan checkboxes with borrower, loan, servicer, and property details; enriched period reports with statement-style sections, monthly totals, and transaction activity. Historical balances are reconstructed from recorded activity. PDF follow-up: replaced the failing CSS capture path, removed manual color/grid conversion, and render one page at a time to avoid oversized canvases. Export errors now include their underlying reason. Monthly breakdowns now follow servicing installment assignments and use a compact three-column layout. See [CHANGELOG.md](CHANGELOG.md) for details.

### PDF downloader restoration

Restored jsPDF/AutoTable after capture-based export failures and removed the click-time dynamic import. Monthly breakdowns now use the requested three-column row format, replacing month cards. See [CHANGELOG.md](CHANGELOG.md).

### Report layout refinements

Monthly statement PDFs use compact account lines, subtotal/total separators, bold payment totals, and horizontal table rules without internal vertical borders, following the supplied statement reference. Period-report previews and PDFs share a three-months-across breakdown; a full year uses four rows. Recorded activity omits the applied-date display and uses compact rows; installment assignment calculations are unchanged.

### Loan date and report identification updates

Displayed Loan Manager dates and PDF dates use MM-DD-YYYY. Stored values and native date controls retain ISO dates for calculation and browser compatibility; monthly summaries keep their month/year labels. Interest Report and Principal & Balance Report show an explicit Report Period, the number of loans selected, and one identification row per loan (borrower, loan ID, interest rate, origination, scheduled maturity, and period-end outstanding principal). Monthly Statement retains its statement header.

### Button appearance and interaction

Reports controls now share the application's blue-green gradient and accents. Enabled buttons use CSS-only blue/teal glow and a slight lift on mouse hover, with keyboard focus outlines. Destructive buttons retain warm-colored feedback. Disabled buttons do not animate; reduced-motion preferences suppress movement, and touch devices do not get persistent hover effects. No animation dependency is required. The first mobile pass focuses on Transactions and compact top navigation; other mobile screens can be refined separately.

### Mobile Transactions and navigation

At viewport widths of 820px or less, the app uses a compact top navigation selector and Transactions switches from the desktop ledger table to readable vertical cards. Each card shows date, title, amount, flow, account, and status; Category, both balances, and the existing edit/delete actions are visible directly on each card; flow/status badges sit to the left of the amount. Sort controls and bulk selection/status changes share the same state as the desktop ledger. Opening balances remain read-only and recurring occurrences retain their existing edit behavior.

The phone add-transaction form starts collapsed and opens when editing a transaction. Batch entry keeps the same fields and save/import behavior, displayed as labeled vertical rows. Header controls, date filters, and form fields fit the viewport, and mobile text fields use 16px text to avoid iOS focus zoom. These responsive styles do not replace the desktop table, navigation tabs, or editor layout. PDF reports retain their approved layout.

Verification: `node scripts/testMobileLedger.mjs`, `npm run lint`, and `npm run build`. Component rendering checks cover actions, selection, transfers, zero balances, and empty results; device/browser layout still needs live review on phones.

### Mobile width and card density refinements

Mobile controls use less surrounding padding without reducing text sizes. Date/month controls are constrained to their field width, including Safari date internals; on very narrow screens (360px or less) the two date filters stack. Action buttons size to their content instead of stretching across form rows, while retaining 44px touch heights. Mobile report filters, planner inputs, summary grids, and account/action headers also have constrained or wrapping layouts. Desktop styling and PDF layouts are unchanged. Transaction cards show flow/status beside the amount and display account, category, balances, and actions without expanding a Details section.

Mobile transaction cards place the amount in the upper-right corner beside the date/title, with direction and status immediately below it. This removes the separate amount row while preserving text sizes, visible balances, and actions.
