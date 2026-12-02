# Plaid preparation

Plaid is available for isolated Sandbox testing. See the Plaid Sandbox section in the README for setup and limitations. Production is disabled by default and still requires review and end-to-end testing before use with real accounts.

The current adapter uses Plaid Link, maps linked accounts to CashMap cash or credit-card accounts, encrypts access tokens on the server, and syncs with `/transactions/sync` cursors. Imports can be matched, added, or ignored through transaction review; linked ledger entries are preserved when Plaid reports changes or removals. Pending-to-posted changes with a known link preserve the ledger identity, and changed amounts require review. Unlinked pending-to-posted transitions, duplicate Items, concurrent and interrupted syncs, and recovery need further end-to-end verification.

Credit-card payments need special treatment: the same real-world payment can appear on both linked accounts. Match those sides to a single CashMap transfer and to any existing manually entered or recurring payment; ambiguous candidates go to review. Card purchase imports affect the card ledger and category budget, while the payment affects cash and reduces the card balance. Keep forecast-only reservations separate from imported transactions.

Liabilities data such as statement dates, balances and due amounts is optional and depends on product approval and institution support. It must not silently overwrite the user's estimate or manually entered settings. Keep existing SimpleFIN connections, review items, household access, and loan-manager data intact. Test first-link history and opening-balance boundaries so older imported transactions are not counted twice.

Production is gated by `PLAID_PRODUCTION_ENABLED`; do not enable it until the tests above and the OCI configuration in the README have been reviewed. Plaid sync is manual: there is no webhook receiver or automatic background sync. Link update mode for expired connections is not implemented. OAuth return handling exists but is not yet verified end to end with the target institutions.
