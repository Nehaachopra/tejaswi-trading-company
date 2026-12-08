# New entities saved only with their transaction

Asked 2026-12-02: a party, transporter, landlord or lender added inside a transaction form must reach the database only when that transaction is saved. If the transaction is abandoned or its save fails, nothing new stays behind.

## Done
- [x] Others: all four popups (party, transporter, landlord, lender) keep a draft; the entry's Save creates the entity with the entry (3ad1ac7, 2 Dec, untested in browser)

## To do: the other transaction forms (focus on Others first)
- [ ] Payment: old loan's new lender (`NewBankLender` / `NewNbfcLender` in `loans/lender-fields.tsx` save at once) and new individual (`NewPartySave`)
- [ ] Receipt: loan received's new lender and new individual; any new party added there
- [ ] Sale / purchase / sale order / purchase order: new customer or supplier added in the form
- [ ] Any other form with a + New entity that calls a create mutation before the transaction's own save
