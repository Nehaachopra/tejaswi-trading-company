# Round off: deal with it when Purchase is built

Noted 2026-11-18. Purchase isn't built yet.

- [ ] Round a bill's total to the whole rupee, so no paise are paid to (or owed to) a supplier
- [ ] The paise difference goes to the Round off ledger (`roundOff` in packages/services/accounts/structure.ts, under Expense)
- [ ] Purchase input already has `billTotal` and `ROUND_OFF_UNDER = 1` (packages/services/purchase/model.ts); nothing reads them yet
- [ ] Decide: rounded by itself to the nearest rupee, or the bill's printed total typed
- [ ] Same question for sales (our own invoices)
