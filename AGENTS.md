# CashMap contributor guide

## Work in this repository

- CashMap is a React and Vite app with an Express API. See `README.md` for local development, the responsive UI standard, the Plaid sandbox, and the release workflow.
- Use `npm.cmd` in PowerShell. Use Node 22 LTS or a supported newer version. Follow the lockfile and keep production data, credentials, and generated output out of the working tree.
- Keep changes narrow and preserve existing transaction, budget, and account calculations. Use the existing API client, date inputs, formatters, and workflow handlers.
- Use fixture data in browser tests and disposable databases in server tests. Port 5173 serves Vite and proxies the API on port 4000. Port 4100 is reserved for the isolated Plaid sandbox. Check that sandbox isolation is enabled before testing a write.

## Navigation and layout

- Keep Overview, Transactions, Accounts, Loans, and Budgets in that order. Use the sidebar on wide screens, the horizontal navigation on intermediate screens, and the safe-area-aware bottom bar on phones.
- Keep the brand, tagline, active household selector, and profile menu in the compact header. The profile menu is the entry point for Settings and has a quick Appearance control. Keep Settings out of the bottom navigation.
- Keep page headings, section navigation, and content aligned to the shared workspace width. Reserve scrollbar space so switching between short and long sections does not shift the page.
- Use concise page and section titles. Keep the forecast and ending cash near the top of Overview. Overview and Ledger share projection state. Keep their presets stationary as dates change. Show the date fields in the desktop toolbar and place them behind Filters on phones.
- Ledger search refines the currently visible date, account, status, and activity scope. It must not recalculate balances. Apply visible-row selection and bulk actions to the filtered list.

## Styling and responsive data

- Reuse the surface, text, spacing, and control tokens in `src/workspace.css` and the settings layout in `src/settings.css`. Maintain light, dark, and system appearance. Use text alongside color to communicate a status.
- Use a filled button for the primary action and subtle lift and glow on desktop pointer hover. Honor reduced motion, keep focus visible, and keep common phone controls at least 44 CSS pixels high.
- Use a table when all essential columns fit. On narrow screens use compact, labelled cards or rows for Ledger, Review, Recurring, and Settings. Keep the amount, state, and relevant row actions together. Preserve edit and keyboard affordances across layouts.
- Use tabular numerals, visible signs, and readable chart legends and labels. Check actual, projected, and empty data as well as long names and large amounts.
- Keep the budget to one through three months on desktop, with summaries aligned to the month columns and equal-sized income and expense blocks. On phones show one month and keep each category’s four amounts in a single row. Preserve swipe and keyboard access to the month strip while hiding its phone scrollbar.

## Settings, permissions, and confirmations

- Keep the settings navigation catalog in `src/components/settingsSections.js`. Organize personal, workspace, and administrative sections there, with the selected section and forms in the Settings workspace. Use the section picker on narrow screens. Keep straightforward preferences separate from account and household operations.
- The catalog controls section visibility only. Preserve the existing app role and household authorization checks on the server. Add any future role or tier policy explicitly when requested, with corresponding server-side enforcement and tests.
- Use the shared action feedback provider for confirmation dialogs and Undo. Offer a browser-local skip preference only for an action with a safe reversal. Keep confirmation mandatory for actions that delete linked or reconciled records, change household access, or have other irreversible effects. Preserve current permission and dependency checks when adding Undo.
- A banner’s Undo must reverse the actual operation. Validate the current record and active household on the server, tie temporary undo to the initiating user, and reject expired or stale operations. Preserve original record identity and values when restoring a standalone ledger entry.
- Keep unsaved-edit checks when navigating out of Settings. Use a confirmation before discarding edits, and preserve the existing behavior of fields that apply immediately.

## Verification and releases

- Run `npm.cmd run lint` and `npm.cmd run build`. Run the focused scripts under `scripts/test*.mjs` for the workflows you changed. Run `node scripts/testServerSmoke.mjs` after a build when changing API or production startup behavior.
- Check the changed views in a browser at 320 and 393 CSS pixels and at desktop widths around 1024 and 1440. Check both themes and use WebKit emulation for phone-sensitive layout. Exercise real controls, unsaved-form navigation, and Undo with fixture or disposable data. Confirm the viewport has no unintended horizontal overflow.
- For a requested release, update the app and root lockfile versions, the changelog, and the service-worker shell cache when the shell changes. Rebuild and verify the displayed version. Leave staging, commits, tags, and deployment to the user unless they ask for them.
