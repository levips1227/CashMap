# Plaid preparation

Plaid is not connected or configured by these changes. No production credentials are needed for the credit-card implementation.

The future adapter should use Plaid Link, map each linked account to an existing CashMap cash or credit-card account, and store access tokens on the server with a stable encryption key. Start with Sandbox and disposable data. For Transactions, use `/transactions/sync` cursors and handle added, modified, and removed records, including pending-to-posted changes, without duplicating ledger entries. Never silently delete a manually entered transaction when Plaid removes an imported record. Store import provenance and review uncertain matches.

Credit-card payments need special treatment: the same real-world payment can appear on both linked accounts. Match those sides to a single CashMap transfer and to any existing manually entered or recurring payment; ambiguous candidates go to review. Card purchase imports affect the card ledger and category budget, while the payment affects cash and reduces the card balance. Keep forecast-only reservations separate from imported transactions.

Liabilities data such as statement dates, balances and due amounts is optional and depends on product approval and institution support. It must not silently overwrite the user's estimate or manually entered settings. Keep existing SimpleFIN connections, review items, household access, and loan-manager data intact. Test first-link history and opening-balance boundaries so older imported transactions are not counted twice.
