# CashMap

CashMap is a personal finance web application for cash-flow projections, transactions, recurring payments, budgets, account reconciliation, household sharing, and loan management.

See [CHANGELOG.md](CHANGELOG.md) for release and implementation history.

## Plaid Sandbox

Plaid Sandbox runs against simulated institutions and a separate CashMap database. It does not use production Plaid connections or your normal CashMap data.

1. Put your Sandbox client ID, Sandbox secret, and a persistent encryption key in your local `.env`; use the names in `.env.example`. Keep this file private and never commit it.
2. Run `npm run build`, then `npm run plaid:sandbox` and open http://localhost:4100. Sign in with the administrator configured in your local environment and create a test household if needed.
3. Open **Accounts → Bank connections** and connect with Plaid. Choose a Sandbox institution such as First Platypus Bank and use the Plaid test credentials `user_good` and `pass_good`. Map a test CashMap account or create one from a linked bank account.
4. Map each linked account to the corresponding test CashMap account. Select **Get transactions**, then open **Transactions → Review Transactions** to match or add the imported items. Initial history can take time to become available; sync again if necessary.

The Sandbox database is stored under `tmp/plaid-sandbox/` and is separate from the normal database. Accounts can be mapped to existing accounts or created from a linked Plaid account; review the opening balance, date, and card payment settings. Mapped connections automatically check for transactions on the first editable household visit each Eastern-time day; use **Get transactions** to check manually. The check retrieves transactions already available from Plaid; it does not force an immediate bank refresh. No automatic webhook updates are implemented. Production is disabled by default and requires further security, transfer-matching, OAuth, and end-to-end review before connecting real accounts.

### Matching recurring transactions

In **Transactions → Review**, select **Match** to link a bank item to a scheduled occurrence without editing it in Ledger first. Review checks the account, direction and amount within 30 days of the bank date, independently of Ledger filters. A unique same-day match is preselected. Confirm it with **Match** or use **Match / Post** for selected rows.

Matching keeps the scheduled date, category and notes. A pending charge stays projected until it clears. A posted charge uses the bank date as its clearing date.

In **Transactions → Review**, choose **Import file** to open the Excel or CSV importer. Standard CashMap imports require account names that match the app. Apple Card CSV exports are detected automatically; choose the card account, then review and match or post each row. Apple categories are preserved, the card’s configured payment account is used for payment rows, and rows with a clearing date are marked cleared. Staged file rows stay in that browser’s queue for the active household until reviewed.

## Plaid Production readiness

The server has a Production configuration and an explicit enable switch, but **the integration is not yet approved for real accounts**. Sandbox Link, token exchange, account mapping, and sync have been exercised; Production OAuth and the complete pending/posted, transfer, matching, recovery, and multi-household workflows have not been fully validated. Automatic webhooks and reauthentication/update-mode flows are not implemented. Plaid activity requires review before it is matched to an existing ledger entry or added. Test matching behavior on a disposable copy first.

Before enabling Plaid on OCI, create and verify a restorable backup of both the database and required stable secrets, and keep `PLAID_PRODUCTION_ENABLED=false` until the remaining checks pass. Configure the server's private environment with `PLAID_ENV=production`, `PLAID_CLIENT_ID`, `PLAID_PRODUCTION_SECRET`, and a unique, persistent `PLAID_ENCRYPTION_KEY` of at least 32 characters. The encryption key is required to decrypt saved bank connections after a restart or restore; do not replace or lose it. Store credentials only on the server, not in Git or build assets.

For OAuth institutions, register the exact HTTPS redirect URL in the Plaid Dashboard and set it as `PLAID_REDIRECT_URI`; the redirect and return flow must be tested for the target institutions. Verify the service's actual environment, HTTPS, secure cookies, production access, backup/restore, and real-account connection limits before enabling the switch. Then test a limited connection, manual sync, category and payment matching, and reconciliation against statements. Disable the switch if validation fails. See [Plaid Link documentation](https://plaid.com/docs/api/link/) and [the readiness notes](docs/plaid-preparation.md).

- [Runtime requirements](#runtime-requirements)
- [Deploy updates](#updating-from-the-repository)
- [Service commands](#production-service-commands)
- [Production environment](#production-environment)
- [Back up and restore](#data-and-backups)
- [Reset an administrator](#resetting-an-administrator)
- [Local development](#local-development)
- [Responsive UI standard](#responsive-ui-standard)
- [Dependency maintenance and checks](#dependency-maintenance-and-checks)
- [Loan Manager](#loan-manager)
- [Loan reports](#using-loan-reports)
- [HTTPS and reverse proxy](#https-and-reverse-proxy)
- [Installable web app](#installable-web-app)
- [Versioning](#versioning)

## Responsive UI Standard

On mobile, swipe left or right across Transactions, Accounts, or Loans to preview the adjacent subtab. Release after a short drag to stay on the current tab, or swipe farther to switch. CashMap remembers each subtab’s scroll position while you compare tabs on mobile or desktop.

CashMap uses the same navigation, type, colors, and controls across screen sizes. The shared palette, spacing, and component rules live in [`src/workspace.css`](src/workspace.css).

- **Navigation.** Keep the five destinations and their order consistent. Use the sidebar on wide screens, a horizontal row on tablets, and a bottom bar with safe-area padding on phones. Keep household switching and profile actions above the workspace.
- **Hierarchy.** Give each page one visible title and each section one clear purpose. In Overview, show ending cash with the forecast, followed by supporting cash-flow figures, alerts, and account balances. Keep projection controls with Overview and Ledger.
- **Surfaces and controls.** Use the shared light and dark canvas, panel, border, text, and semantic color tokens. Use the filled primary button for the main action in a section and use a text label alongside any color-coded state. Keep common phone controls at least 44 CSS pixels high.
- **Financial data.** Use tabular numerals and align amounts for comparison. Keep chart axes and legends readable on small screens. Use tables when columns fit and labelled rows or cards for phone workflows, with the amount, status, and actions visible without sideways scrolling. Keep horizontal scrolling local to comparative views such as the multi-month budget sheet.
- **Settings and confirmations.** Open Settings from the profile menu. Appearance & confirmations controls the theme and the browser’s prompts for standalone deletions and unlinked bank ignores. Those actions offer a short Undo banner. Changes with downstream effects use a mandatory confirmation.
- **Browser checks.** Review a narrow phone, the desktop layout, and both themes. Exercise navigation, keyboard focus, filters, and each row action with populated and empty data.

## Runtime Requirements

- Node.js `22.12+` (Node 22 LTS is the recommended baseline; Node 20 is end-of-life and some locked development dependencies require Node 22 or newer)
- npm
- A production HTTPS reverse proxy such as Nginx
- systemd on the Ubuntu production server hosted on Oracle Cloud

The production application is served by Express on port `4000`. Express serves the compiled Vite files from `dist/`.
Before updating, check `node --version` in the deployment shell and inspect `systemctl cat cashmap`: the service may use a different Node executable than the interactive shell. Plan and test runtime changes separately before restarting the service.

## Updating From The Repository

Create a [verified production backup](#ubuntu-full-project-backup-and-restore) before updating. These commands assume the production checkout is `/home/ubuntu/CashMap` and the systemd service is named `cashmap`.

```bash
cd /home/ubuntu/CashMap
git status --short
git pull --ff-only
npm ci
npm run build
sudo systemctl restart cashmap
sudo systemctl status cashmap --no-pager
curl -fsS http://127.0.0.1:4000/api/health
```

The final command should return:

```json
{"ok":true}
```

Notes:

- `git status --short` should normally return nothing on production.
- `git pull --ff-only` prevents Git from creating an unintended merge commit on the server.
- `npm ci` installs exactly what is recorded in `package-lock.json`.
- `npm run build` creates the production frontend in `dist/`.
- Restart is required because the Express server does not reload production code automatically.
- `systemctl status` is a recommended verification step, not a requirement for the restart itself.
- A Vite chunk-size warning does not mean the build failed.

If `git pull` reports tracked local changes, do not overwrite them blindly. Inspect them first:

```bash
git status
git diff
```

Stop before restarting if installation or the build fails.

Production source files should not be edited directly. Commit changes locally, push them to GitHub, and then pull them into production.

## Production Service Commands

```bash
# Start
sudo systemctl start cashmap

# Stop
sudo systemctl stop cashmap

# Restart after an update or environment change
sudo systemctl restart cashmap

# Check current status and recent startup output
sudo systemctl status cashmap --no-pager

# Show the latest 100 log lines
sudo journalctl -u cashmap -n 100 --no-pager

# Follow logs live; press Ctrl+C to exit
sudo journalctl -u cashmap -f

# Enable automatic startup after a server reboot
sudo systemctl enable cashmap
```

Run the following only after changing the systemd unit file:

```bash
sudo systemctl daemon-reload
sudo systemctl restart cashmap
```

## Production Environment

The application reads `/home/ubuntu/CashMap/.env`, but that file is excluded from Git and must be maintained separately on each server.

Recommended production values:

```env
PORT=4000
JWT_SECRET=replace-with-a-long-random-secret
ADMIN_USERNAME=Admin
ADMIN_PASSWORD=replace-with-a-secure-password
DB_PATH=/home/ubuntu/CashMap/data/budget-app.json
TRUST_PROXY=true
COOKIE_SECURE=true
GOOGLE_CLIENT_ID=
VITE_GOOGLE_CLIENT_ID=
RESET_ADMIN_ON_START=false
```

Important:

- Do not commit `.env`.
- Keep the same `JWT_SECRET` between deployments. Changing it signs out all users, although it does not delete application data.
- Generate a JWT secret with `openssl rand -hex 64`.
- Keep `RESET_ADMIN_ON_START=false` during normal operation.
- `ADMIN_PASSWORD` is used to create or intentionally reset an administrator; it is not a substitute for changing passwords through the app.
- Set `NODE_ENV=production` in the systemd service, not in `.env`. Vite warns when `NODE_ENV=production` is stored in `.env`.
- `COOKIE_SECURE=true` requires HTTPS.
- `TRUST_PROXY=true` is appropriate when Nginx or another trusted reverse proxy terminates HTTPS.
- `VITE_GOOGLE_CLIENT_ID` is compiled into the frontend. Rebuild and restart after changing it.

Secure the file:

```bash
chmod 600 /home/ubuntu/CashMap/.env
```

A typical systemd service includes:

```ini
[Unit]
Description=CashMap App
After=network.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/CashMap
Environment=NODE_ENV=production
EnvironmentFile=/home/ubuntu/CashMap/.env
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Confirm the correct npm path with `command -v npm` before changing `ExecStart`.

## Data And Backups

### Ubuntu full-project backup and restore

From `/home/ubuntu/CashMap`, run:

```bash
bash scripts/cashmapBackup.sh backup
bash scripts/cashmapBackup.sh list
```

The backup command briefly stops CashMap, archives the entire project (including hidden files, data, dependencies, and Git history), compares contents and file lists while stopped, writes a checksum, and restarts the service. Wait for `PASS`. Backups are private and stored outside the project at `/home/ubuntu/cashmap-backups`. Failures restart the service and do not print `PASS`.

Restore using the actual filename shown by `list` (the filename below is an example):

```bash
bash scripts/cashmapBackup.sh restore CashMap-20261023-171617.tar.gz
```

Restore verifies the checksum and archive before stopping CashMap, preserves the current project in a timestamped sibling folder, extracts and compares the restored files, then restarts. If extraction or comparison fails, it puts the previous installation back. Restore rolls application data and settings back to the backup date; use archives created by this project's backup process. Keep any preserved folders private because they include `.env` and data.

After either command, check startup:

```bash
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:4000/api/health
```

This covers the project directory, not external Nginx/systemd configuration or installed system runtimes. Stop other edits/deployment activity during backup/restore. Run the script as `ubuntu`; it uses `sudo` only for service control. For emergency use, keep a copy of the script outside the project alongside the backups.

### Complete local Windows backup and restore

Stop this project's development servers (`Ctrl+C` in the `dev:full` terminal) before backing up or restoring. From the project directory, run:

```powershell
python scripts/projectBackup.py backup
```

This creates a timestamped ZIP in the sibling `CashMap-backups` directory. It includes every project file, including hidden/ignored files, `.git`, `.env`, `data`, `dist`, and `node_modules`. SHA-256 checks verify the archive and confirm source files did not change during backup. Wait for `VERIFIED` before proceeding. Keep the ZIP private: it contains credentials and financial data. This covers the local project directory; it does not back up the Oracle server, global Node/Python installations, or data configured outside the project. External symbolic links cause an error rather than being silently omitted.

Keep a copy of `scripts/projectBackup.py` beside the archive so it remains available if the project is unavailable. To restore, stop the app and use the helper with the actual archive filename:

```powershell
python ..\CashMap-backups\projectBackup.py restore ..\CashMap-backups\CashMap-YYYYMMDD-HHMMSS.zip --target "P:\Codex\CashMap-restored"
```

The destination must be empty or nonexistent. Every restored file is verified. Open the restored folder to use it, or rename the existing project folder and put the restored folder in its place while servers and editors are closed. The old folder is preserved for rollback. Use the same Node/npm versions recorded in the ZIP's `manifest.json`; installed native dependencies are specific to the operating system and Node version. On another platform, run `npm ci` from the restored lockfile instead of using the backed-up `node_modules`.

To check an archive without restoring:

```powershell
python ..\CashMap-backups\projectBackup.py verify ..\CashMap-backups\CashMap-YYYYMMDD-HHMMSS.zip
```

### Production data-only backup and restore

All users, households, transactions, budgets, reconciliations, and loan data are stored in:

```text
/home/ubuntu/CashMap/data/budget-app.json
```

The `data/` directory is excluded from Git, so `git pull` and `npm ci` do not transfer or replace production data.

For a data-only copy (not source code or settings), create a private backup directory and make a timestamped backup:

```bash
mkdir -p /home/ubuntu/cashmap-backups
chmod 700 /home/ubuntu/cashmap-backups
cp -p /home/ubuntu/CashMap/data/budget-app.json \
  "/home/ubuntu/cashmap-backups/budget-app-$(date +%Y%m%d-%H%M%S).json"
```

The full-project helper above stops the app automatically. For a consistent data-only backup, briefly stop CashMap before copying:

```bash
sudo systemctl stop cashmap
cp -p /home/ubuntu/CashMap/data/budget-app.json \
  "/home/ubuntu/cashmap-backups/budget-app-$(date +%Y%m%d-%H%M%S).json"
sudo systemctl start cashmap
```

Restore a data-only backup (replace `BACKUP_FILE.json` with the actual filename):

```bash
sudo systemctl stop cashmap
cp -p /home/ubuntu/cashmap-backups/BACKUP_FILE.json \
  /home/ubuntu/CashMap/data/budget-app.json
sudo systemctl start cashmap
curl -fsS http://127.0.0.1:4000/api/health
```

Store backups outside the Git repository and protect them because they contain private financial and account information.

## Resetting An Administrator

Stop the running service before using the reset script so the server's in-memory data cannot overwrite the reset:

```bash
cd /home/ubuntu/CashMap
sudo systemctl stop cashmap
ADMIN_USERNAME='Admin' ADMIN_PASSWORD='replace-with-a-secure-password' npm run reset:admin
sudo systemctl start cashmap
sudo systemctl status cashmap --no-pager
```

The password must contain at least eight characters.

## Local Development

Install dependencies and start both Vite and Express:

```powershell
cd "P:\Codex\Budget projection"
npm.cmd ci
npm.cmd run dev:full
```

On Windows, Vite polls for file changes every half second so development also works on mapped network drives.

Local addresses:

- Frontend: `http://localhost:5173`
- API: `http://127.0.0.1:4000`

Use `Ctrl+C` to stop the foreground development servers.

PowerShell may block `npm.ps1` under its execution policy. Using `npm.cmd` avoids that issue without changing the machine-wide policy.

Other useful commands:

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd start
```

`npm.cmd start` runs the production Express server and expects an existing `dist/` build.

## Dependency Maintenance And Checks

Make dependency updates locally, then test, review, and commit the lockfile before deploying with `npm ci`. Start from a clean Git state and make a backup first. Avoid fixing dependencies directly on production or using `npm audit fix --force` without reviewing breaking changes.

```powershell
npm.cmd audit fix
npm.cmd audit
npm.cmd run lint
npm.cmd run build
node scripts/testLoanReports.mjs
node scripts/testMobileLedger.mjs
node scripts/testServerSmoke.mjs
```

For routine verification without dependency changes, skip `npm.cmd audit fix`. On Ubuntu, use `npm` instead of `npm.cmd`.

Report checks cover installment assignment, balances, direct PDF generation, statement layout, and multipage exports. Mobile ledger checks cover actions, selection, transfers, zero balances, and empty results. The server smoke check uses disposable data to verify production startup, frontend serving, health, rejected and successful logins, and session authentication. Phone layout and normal user workflows still need browser/device review.

## Loan Manager

Open **Loans > Loan Manager** and use the dropdown beside the title to search by borrower or loan ID. Choose **New Loan** to create a loan. The three-dot menu in **Loan Details** contains **Duplicate loan** and **Delete loan**.

To delete a loan, check the confirmation box and select **Delete loan**. CashMap removes it from active loans, reports, and payoff calculations. Select **Undo** in the banner to bring it back immediately. Later, expand **Deleted loans** at the bottom of Loan Manager and choose **Restore**. The loan keeps its payments and draws.

## Using Loan Reports

1. Open **Loans > Loan Manager > Reports**.
2. Choose Monthly Statement, Interest Report, or Principal & Balance Report.
3. For a monthly statement, select the loan and statement month. For a period report, select one or more loans and a preset or custom date range.
4. The preview opens to a full US Letter page (8½ × 11 inches). Use **+** and **−** or pinch to zoom. Choose **Fit page** to reset the view. Use the page arrows for longer reports.
5. Select **Download PDF** to save the US Letter report. Preview zoom has no effect on the downloaded file.

See the [report reference](docs/loan-reports.md) for calculation rules, date boundaries, payment assignment, balance definitions, missing-origination warnings, and PDF behavior.

## HTTPS And Reverse Proxy

Production should be accessed through an HTTPS domain. Nginx should proxy the public domain to:

```text
http://127.0.0.1:4000
```

After changing Nginx:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

Do not expose port `4000` publicly when Nginx is the intended public entry point.

## Installable Web App

CashMap includes a web manifest and service worker. Installation requires a supported browser and a secure HTTPS origin. Localhost is also considered secure for development, but the service worker is registered only in a production build.

After a deployment, the service worker checks for and activates updates automatically. If a browser remains stuck on an older version, perform a hard refresh. As a last resort, use browser developer tools to unregister the old CashMap service worker once, then reload.

## Versioning

CashMap follows `MAJOR.MINOR.PATCH` versioning:

- `PATCH`: compatible bug fixes and small refinements
- `MINOR`: new backward-compatible features
- `MAJOR`: breaking changes or a major redesign/data-model change

Update the version in both `package.json` and `package-lock.json`, or use npm to update both:

```bash
npm version patch --no-git-tag-version
npm version minor --no-git-tag-version
npm version major --no-git-tag-version
```

Run only the one command matching the intended release.

### Budget workspace

CashMap supports separate cash and credit-card accounts. In Accounts, choose **Credit card** and enter the amount owed as of the opening date, statement closing day, payment due day, payment account, and minimum forecast estimate. The statement cycle runs from the day after the prior closing date through the current closing date; days 29 to 31 use the last day in shorter months. Closing and payment due dates have separate optional weekend adjustments. Enter actual statement closing dates from the issuer to override the estimated closing day for those months. The due day is in the next month when it is on or before the configured closing day. Weekend adjustments skip Saturdays and Sundays only; they do not account for bank holidays or issuer-specific rules. Confirm the actual statement and due dates with the issuer.

The generated payment is a forecast: for open or future statements it reserves at least the estimate, adjusted for recorded transfers to the card. For a closed statement it uses the calculated outstanding amount, reduced by recorded or projected payments and card credits dated after closing and on or before the payment date. New purchases after closing belong to the next statement. CashMap can suggest how a card credit is applied based on prior recorded allocations for the same merchant and card; conflicting history requires a choice, and suggestions never post transactions automatically. The issuer may apply a credit to the current statement instead of the previous payment: edit the credit in the ledger and choose **Current statement** in **Credit applies to** when appropriate. Select **View payment calculation** on a projected card payment to inspect its opening balance, included entries and adjustments. In Accounts > Reconciliation, **Review a statement** compares selected card activity to opening and closing statement balances, lets you move unreconciled purchases or credits between periods without changing ledger dates, and can save the tie-out and exact closing dates. Remove a saved reconciliation before moving one of its transactions. Issuer treatment of credits and minimum payments can vary, so compare the forecast with the card account. The portion above known charges is a cash reservation and does not invent card spending. Card purchases affect the budget in their transaction month; a cash-to-card transfer affects cash when paid and is not another category expense. Set the card's opening balance date on or before transactions or recurring rules entered for that card. Before enabling a card forecast, review existing expense-based recurring card payments and change them to transfers if appropriate; otherwise the older expense and the new forecast can both appear. CashMap does not change existing payments automatically.

The transaction ledger offers All activity, Cash flow, and Credit cards views with an account selector. Cash totals exclude card balances. Credit-card forecast entries are generated in the projection and are adjusted through the card account settings, not saved as separate ledger transactions. Loans remain in the existing loan manager.

Plaid is available for isolated Sandbox testing; see [Plaid Production readiness](#plaid-production-readiness) before considering real accounts. The current SimpleFIN connection remains separate.

In **Transactions ? Recurring Transactions**, expand **Review Recurring Transactions** and get suggestions for a mapped Plaid connection. Expand a suggestion to inspect imported matching transactions, create a prefilled rule, or ignore it; ignored suggestions can be restored. This feature requires access to Plaid?s optional Recurring Transactions add-on. Plaid recommends at least 180 days of transaction history for best results.

Budget categories can share a name across income and expenses. When both types use the same name, transactions are assigned according to cash-flow direction; use distinct names when refunds must offset a particular expense category.

CashMap's budget workspace uses its existing JSON data and transaction model. It is inspired by Actual Budget rather than connected to Actual's database. The previous isolated migration experiment is described in [the migration proof](docs/actual-budget-migration-proof.md); it did not replace the CashMap data store. See [third-party notices](THIRD_PARTY_NOTICES.md) for attribution.

Choose a starting month and display up to three months side by side on desktop. Edit a category's monthly budget directly and leave the field to save it. A zero amount is a monthly override of an ongoing default. Each month or category menu can copy the previous month?s budget or actual activity, set the budget to zero, or use the average cleared activity over the prior 3, 6, 9, or 12 months. These actions replace the selected month's category amounts after confirmation. The header shows expense-category totals. The table separates cleared activity from uncleared and recurring projected activity; select an amount to open its filtered transaction list. Categorized transfers count as expense activity in that category unless the category is Transfer or either account is a credit card. Add categories with the plus on a group header; those categories are also available in transaction entry. Drag handles reorder groups or move categories, and the menus offer move controls, rename, hide, and sorting. Hidden items can be shown and restored. A group deletion moves its categories to Other; categories with transaction or recurring history cannot be deleted, but can be hidden. Renaming a category updates its linked transaction and recurring category labels. Category menus also provide carry-forward and notes controls. Tracking resets category balances unless carry-forward is enabled for that category; Envelope carries category balances, including overspending. The budget settings button opens the method and display settings; opening month, visible-month count, and summary collapse are device preferences. On narrow screens, the first selected month is shown with one row of amounts per category.

The budget includes Income, Savings & Investments, and Expenses sections. Income and savings use goals, while expenses use spending limits. Budget surplus subtracts planned savings and expenses from planned income. Savings contributions count toward the savings goal, then stay out of expense totals and projected savings. Transfers categorized as Transfer and transfers involving credit-card accounts are excluded from category activity. Deleting a subgroup returns its categories to that section's parent.

The workspace is still being validated against the full requested workflow: category and group management, live bank connections, complete envelope semantics, accessibility, and interactive desktop and phone layouts have not all been verified. Keep backups of the JSON data store before upgrading.

SimpleFIN Bridge connections are available under Accounts → Bank connections. Create a setup token at <https://bridge.simplefin.org/simplefin/create>, connect it there, map each bank account to a CashMap cash account, then sync. Exact amount and account matches within two business days are automatically marked cleared. New or ambiguous bank activity appears in Transactions → Review Transactions, where it can be matched, added as a cleared ledger transaction, or ignored. Imported bank IDs and ignored review items prevent repeat imports. SimpleFIN Access URLs are encrypted at rest using the server's `JWT_SECRET`; keep that secret stable across restarts and backups. See the [SimpleFIN protocol](https://www.simplefin.org/protocol.html) and [third-party notices](THIRD_PARTY_NOTICES.md) for upstream details.
