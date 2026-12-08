# Salary success: Send update on WhatsApp

Asked 2026-11-28. Nothing has been built yet.

## Wanted
- A **Send update on WhatsApp** button on the salary success card, to the left of **+ New transaction**.
- It messages each employee paid in that save (only those paid), always **in Kannada**, whatever language the website is set to.
- Message: "your salary for xx months has been paid successfully". In Kannada, roughly: "ನಿಮ್ಮ {n} ತಿಂಗಳ ಸಂಬಳವನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಪಾವತಿಸಲಾಗಿದೆ." Confirm the wording with the user.

## Open question (ask first)
- A WhatsApp link (wa.me) opens one chat per tap, and the browser blocks a tap from opening several. Sending to everyone at once needs the paid WhatsApp Business API, which is out (no paid services). Options:
  1. A popup listing the employees paid, each with its own WhatsApp send and a tick once sent (recommended)
  2. One button that opens the next employee's chat on each tap, counting along ("1 of 3")
- Salary only, or advances too (with an advance's own message)?

## Notes for building
- Success card: `apps/web/components/transaction/done/success.tsx`. The salary list is `many ?? [salaryGet.saved]`; the New transaction link is near the end.
- `salary.get` (`packages/services/salary/index.ts`) returns no phone and no months. Add the employee's phone (from parties) and the number of months this payment covered.
  - Months aren't stored per payment. Work them out first-in, first-out like `monthsOf`: the pool of earlier payments and advance deductions, then this payment's own amount plus its deductions, across the posted months in order. Decide whether a part-paid month counts.
- Employees with no phone: skip them, or show them without a send.
- Message text hardcoded in Kannada (not in kn.json through the site's locale), or a `kn` lookup that ignores the locale.
