# GST: to do

## Purchases with Bill pending
Added 2026-12-16. A purchase can now be saved before the supplier's bill comes (no bill number: Bill pending in
History). Its input GST is still posted on the day the goods came.

- [ ] Input GST credit (GSTR-3B / matching with GSTR-2B): leave out purchases with no bill number until the bill is
      in hand; claim them in the month the bill number is given (by editing the purchase)
- [ ] A list or count of Bill pending purchases where GST is filed, so none is missed
