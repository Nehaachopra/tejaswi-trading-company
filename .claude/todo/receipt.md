# Receipt: changes from the payment session to bring over

Made in Payment on 2026-11-10 (commits 46fce71, ebcbfab, 5eadca6, 962b3fc). Each line says whether Receipt already has it.

## Already shared (Receipt has it too)

- [x] Party type not asked when editing a party from the form (PartyEditor / PartyEdit `asksTypes={false}`)
- [x] Kind tapped again goes back to the search when a new party, new ledger or old loan was left empty (`draftUntouched`)
- [x] Red error words fade after 6 seconds, red edges stay; Next / Save (`data-recheck`) or a submit brings them back
- [x] Mic problems shown as a toast that leaves by itself (`toast.passing`)
- [x] Due and advance in their own box under the breakdown, with a 16px gap above it (AmountTable)
- [x] Summary: place names (cash, bank accounts) smaller, amounts as they were (entry-frame)
- [x] A single saved UPI ID with the QR: larger, full-strength text (UpiQr)

## To do in Receipt

### Amount card layout
- [ ] Desktop: left = due, amount, Received into; right = the amount's breakdown; then the per-place breakdown full width
- [ ] Phone: breakdown under the amount, only when there's TDS, RCM, a due or an advance
- [ ] No breakdown arrow beside the amount (Receipt still has `WithBreakdown` / `BreakdownButton`)
- [ ] PAN input as wide as the amount on desktop
- [ ] Remove the QR spot on the right (`QrSpot`, `ShowQrButton`, `qrPick`)

### Bank cards (Payment's ManualAccounts)
- [ ] Received by as an accordion: swap `ModeChips` for `ModeAccordion` (shared/bank-mode.tsx)
- [ ] QR inside each bank card, under Received by; every UPI card shows its own QR, no picking
- [ ] Our UPI ID: a box with Save beside it (not inside) only while there's none or it's being changed; once saved,
      the ID above the QR with a pen (`UpiQr onEdit`, `hideId` while editing)
- [ ] UPI ID box named for whose ID it is, never "their"
- [ ] Each account's UTR / cheque number in its own card: under Received by, or under the QR for UPI; no placeholder,
      "(optional)" in the label (`BankRefField plain`); refs keyed by account; checked with the Amount card
- [ ] Reference and remarks card then keeps only the bill or voucher number and the remarks
- [ ] Each card capped at what's left to receive; past it: cut there and an amber warning that fades
- [ ] Auto off by default; Auto's cards start open; Auto at the right edge of the heading on a phone
- [ ] Folded card: one line, amount left, place (long name cut, last digits kept) + arrow right; no balance; the open
      card's fill, no border
- [ ] Folded and open cards swap with the Reveal fold-and-rise
- [ ] A folded card with something missing (Received by, past what's left, a bad reference) opens when Next is tapped
- [ ] Muted balance beside the picked place in the open card only (`PlacePicker hintPicked`)
- [ ] Another account as tall as a folded card (`min-h-12`)
- [ ] Progress bar sticky under the header, room below it, green fill, transparent track (no chestnut)
- [ ] Cards come back on Back from the next card (picks start from the amounts already in)
- [ ] Changing Received into starts the breakdown again (`resetGrid`, `ManualAccounts key={into}`)
- [ ] Cash + Bank: Next goes on once the cards add up to the amount, even all from one side (becomes Cash or Bank)

### Summary
- [ ] Received into shown, without how each bank received it

## Still open in Payment
- [ ] Check every change above in the browser, at 390px too
- [ ] Planned, not built: due, then Paid from, then the amount (capped at what that place holds), then the cards
- [ ] Bill or voucher number shows only when cash is part of the payment; asking it on all-bank payments needs the
      server to save it there too
