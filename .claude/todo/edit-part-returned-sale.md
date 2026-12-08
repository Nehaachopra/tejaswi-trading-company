# Edit a part-returned sale (the part not returned)

Asked 2026-11-21: "allow editing of not returned part!" The rules below were proposed to the user and **not yet confirmed**. Confirm them first (one short question), then build. Nothing has been built.

## Today
- A sale with any active return can't be edited, cancelled or re-dated.
- The edit server: `packages/services/sale/edit.ts`
  - `blockedBy()` (around line 133) returns `"returned"` once an active return exists. `forEdit` reports it as `editBlockedBy`, and `edit()` throws "Goods came back on this sale; it can't be edited now."
- History: `components/transaction/sale/invoice.tsx` greys **Edit sale** when `record.cancelBlockedBy` is `saleReturned`. That value comes from `cancelBlockedBy` in `packages/services/transaction/index.ts`.
- The edit form: `apps/web/components/transaction/sale-edit/` (state.tsx, form.tsx, cart-stage.tsx, product-details-card.tsx, payment-stage.tsx, due-stage.tsx, customer-stage.tsx, money-stage.tsx, details-stage.tsx, success.tsx).
- **Good news:** the edit already updates each `sale_products` row in place (`edit.ts`, "a godown part kept is changed in place (a return may point at it later)"). `sale_return_products.saleProductId` therefore stays valid, and returns stay attached.

## Rules (proposed, confirm first)
1. **Price:** only items with **nothing returned** can change. A returned item (fully or partly) keeps its sold rate, so the invoice line and its credit note(s) agree. On the cart, its card is locked: tap does nothing, or opens the product details card read-only. Show it as locked, with no bin and no price box.
2. **Cash or credit:** locked as saved, because the returns were settled against it (refund, or off the account). Skip the Cash or credit stage, or show it read-only. No Customer stage either: a walk-in stays a walk-in.
3. **Date:** within the sale's own month, **and no later than the first active return's date**, so the invoice always comes before its credit notes. Details' DateInput max = min(month end, today, first return date).
4. **Cash discount:** if the sale had one (`sale.discount > 0`), it's shared over every line (the `priced` values in edit.ts write `grossProductPrice`/`discountAmount` per row). A price change would move the discount on returned lines too, and their invoice lines would no longer match their credit notes. So **a part-returned sale with a cash discount: prices locked, only the date can change.**
5. **Quantities:** never changed in an edit, as today.

## Server changes (`packages/services/sale/edit.ts`)
- `blockedBy()`: stop returning `"returned"` for a part-returned sale. Instead, `forEdit` returns the facts the form needs:
  - `returnedProductIds: string[]` (items with any quantity on an active return)
  - `firstReturnDay: string | null` (YYYY-MM-DD of the earliest active return)
  - keep `"exchange"` (an exchange's new sale) and `"cancelled"`/`"gstFiled"` blocking as now
  - consider keeping a block for **fully** returned sales (nothing left to edit)
- `saleForEditModel` (`edit-model.ts`): add those two fields.
- `edit()`: enforce the rules, because the server must not trust the form:
  - a returned product's `rateBeforeGst` must equal its saved rate (compare to the paisa, as `rateBefore` already does for the log); else BAD_REQUEST "A returned item keeps its price."
  - `input.kind` must equal `sale.transactedIn` when returns exist
  - `indiaDay(input.dateTime) <= firstReturnDay` when returns exist
  - with returns and `sale.discountAmount > 0`: every rate must equal its saved rate
  - no customer change (customerLedgerId/newCustomer must be null) when returns exist
- Money check: `paid` for a customer comes from the due's settlements, which **include the returns' "onBill" settlements**. Check that `balance = total - paid` still means the right thing: a return that settled part of the bill counts as paid. Re-read the due update block ("the due follows the new total") with a return's settlement in the list, and make sure it doesn't delete a return's settlement when the bill goes down (`over` loop deletes the newest settlements first; a return's settlement may be among them). **Likely needs care:** only let the over loop trim non-return settlements, or refund instead.
- Walk-in cash sale: `paid` = money nets of the sale's own transaction. Returns refund separately, so `balance` ignores them, which is correct. Verify with a test.
- Stock: edits don't change quantities, so stock moves are zero; confirm the delta code still no-ops.

## History changes
- `packages/services/transaction/index.ts` `cancelBlockedBy`: `saleReturned` still blocks **cancel** (Cancel sale is removed for now anyway), but the invoice must stop greying **Edit sale** for it. In `sale/invoice.tsx`, change the greyed condition to `gstFiled || exchangeSale` (plus "fully returned" if kept).

## Edit form changes (`apps/web/components/transaction/sale-edit/`)
- `state.tsx`:
  - read `sale.returnedProductIds`, `sale.firstReturnDay`
  - `locked(productId)` = returned, or (returns exist and discount > 0)
  - with returns: no money/customer stages (`STEPS` = cart, payment, details) and `kind` fixed
  - for a locked line, `figures` always uses the saved rate (the "unchanged" branch)
  - the untouched/jump-to-details logic stays as is
- `cart-stage.tsx`: locked cards show a lock (or "Returned") and don't open the editor; pass `onOpen` only for editable ones (CartCards `onOpen`; may need a per-card `canOpen`, shared change, keep it generic).
- `product-details-card.tsx`: never opens for a locked line.
- `details-stage.tsx`: `max` also capped at `firstReturnDay`.
- Summary: unchanged.
- Strings (en, hi, kn): something like "Came back on a return: its price stays." under a locked card, or as the card's note. Check with the user.

## Test (by id, keep demo rows; see memory test-cleanup-by-id)
1. A cash walk-in sale, two items. Return part of item A (refund). Edit item B's price up, then down. Check the total, the refund or receive figures, ledgers, the invoice and the credit note.
2. A credit customer sale: return part (credit), then edit B's price. Check the due amount and settlements (a return's settlement must survive), and the customer's balance.
3. A sale with a cash discount and a return: prices locked, date editable, and the date can't pass the first return.
4. The server refuses: a returned item's rate changed, the kind changed, a date after the first return.
5. The Edits log shows the date and total changes; the Returns log is unchanged.
