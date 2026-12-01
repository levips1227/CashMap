# Actual Budget migration rehearsal

**Status: conversion rehearsal passed; no application cutover has occurred.**

## Backup

The source file remains unchanged. A byte-for-byte backup was created before the rehearsal:

```text
migration-backups/budget-app-pre-actual-migration-current-20261201-123025.json
```

The current source and backup SHA-256 hashes match (`954361d88b56d999d24bd459182dc951612ba01f6fdacc97c1ad6609632841ad`). The original 11:41 backup is also retained. Since the first rehearsal, only a household's `updatedAt` and `lastActivityAt` metadata changed; no accounts, transactions, budgets, or loan records changed. The backup directory is excluded from Git because it contains private financial data.

## What was exercised

The proof used Actual Budget's official `@actual-app/api` 26.11.0 against new, isolated Actual budget files. It did not point at or replace CashMap's active data file.

- Imported the two CashMap households as separate Actual budgets.
- Imported all 3 accounts and 45 ledger transactions.
- Checked every transaction's date, amount, cleared state, and source ID.
- Checked all 11 monthly budget allocations through Actual's budget API.
- Imported all 13 active recurring rules as Actual schedules and expanded three dates for each.
- Checked account balance totals, including the opening balances and paired transfer.
- Stored the complete source JSON in an isolated SQLite extension archive and verified a JSON round trip.

The earlier snapshot was also imported into an isolated Actual sync server. Both household budgets uploaded and synced successfully, and the server's built-in web route returned the Actual application. That rehearsal server used a temporary directory and port 5011 and has been stopped. The latest exact snapshot was re-imported and checked against Actual's core and API locally. No production or CashMap data was modified.

Actual creates the second side of a transfer as uncleared by default. The proof updates that counterpart to match the CashMap transfer's cleared state, then verifies both sides balance and point to the expected accounts.

## Data still requiring CashMap extensions

Actual's budget schema does not replace CashMap's household authentication, loan manager, recurring occurrence overrides, and bank review metadata. The current snapshot includes 4 users, 2 households, 3 household memberships, 2 invites, 4 recurring overrides, and legacy loan data for 2 loans and 56 payments. The isolated extension archive retained the full source state exactly; those records have **not** yet been migrated into live CashMap extension tables or verified through the CashMap screens.

The snapshot contains no SimpleFIN connections, bank sync items, reconciliations, standalone loan payment rows, or loan draw rows. The proof therefore does not establish bank-sync behavior on the Actual database.

## Next integration work

This proves Actual's core and sync server can accept the converted budget ledger and that the source can be preserved exactly. It does **not** prove there is no usability loss: the Actual screen was served over HTTP, but there was no interactive browser verification. CashMap-only records are currently preserved in a local archive beside the conversion output; they are not yet in live extension tables that CashMap screens can use. The archive includes source users, household membership and invites, loan state, and recurring overrides without mapping them into Actual's UI.

The remaining integration must be completed before cutover:

- Replace the interim CashMap-built budget table with Actual's actual React app and core.
- Add the agreed projected column and connect Actual ledger edits, schedules, and bank-import review to CashMap projections without creating two competing transaction records.
- Keep CashMap's household access rules in effect when Actual's sync server exposes household budget files.
- Move archived CashMap-only records into durable extension storage and exercise the loan, reconciliation, recurring override, and household workflows against it.
- Verify the UI workflows and totals for each household, then compare the active database with the backup before any cutover.

The active `data/budget-app.json` and the dated backup remain intact. Do not treat this import rehearsal as an application migration or cutover.

The latest local conversion report is in `%TEMP%\cashmap-actual-budget-current-proof-20261201\conversion-report.json` on the workstation that ran the proof. It is a temporary verification artifact, not the production database.

## Transaction write rehearsal

`scripts/proveActualLedgerWrites.mjs` copies the imported rehearsal into a new directory, then uses Actual's API to create, read, update, clear, and delete a transaction. The check passed after reopening the budget following deletion. In the first attempt, an immediate read after deletion still returned the deleted row; the integration must account for that behavior and verify fresh reads before relying on it. This is an Actual API check, not a test of CashMap's transaction screens: CashMap still reads and writes its JSON store, and no shared ledger adapter has been implemented.

Re-run the isolated conversion proof with:

```powershell
node scripts/proveActualBudgetMigration.mjs `
  "data/budget-app.json" `
  "migration-backups/budget-app-pre-actual-migration-current-20261201-123025.json" `
  "$env:TEMP/cashmap-actual-budget-proof"
```

Use a new or empty output directory for every run.
