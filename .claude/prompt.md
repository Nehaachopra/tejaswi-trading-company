# Accounts redesign: master page, ledger group page, ledger page

Continue the Accounts redesign in apps/web. Work **one page at a time**, starting with **Asset**, and within it the **Others** ledger group (/account/parties) and its ledgers. Then do the remaining Asset groups and ledgers, then the other heads (Liability, Income, Expense, Profit, Loss), each one at a time when I ask.

Rules for this work:
- Short replies; do only what's asked.
- No browser checks unless I ask.
- Type-check once per batch: lint only the touched files, then one `npx tsc --noEmit -p .` in apps/web. My laptop is slow, so keep the checks few.
- Don't commit unless I ask. Never push without asking.
- Every new message string goes into en, hi and kn, in the right block. Check that the JSON still parses after each insert.
- Shared components (AccountCard, HistoryChart, LedgerStatement…) also render on other pages. Change them through an opt-in prop and leave the old behaviour as the default.

---

## 1. Master page (a head, e.g. /account/asset) — DONE for Asset, the reference

File: components/account/accounts-board.tsx (`isAsset` branch).

1. **Page head** (`PageHead`, ivory card)
   - Name: the head's name ("Asset").
   - Insights: a pie (`PieLegend`, prefix "₹") with one slice per ledger group by balance, plus one slice "Other ledgers" for all loose ledgers clubbed together (asset-insights.tsx).
   - No buttons. No "+ New ledger" (the server refuses new asset ledgers).
2. **List bar** (`ListBar`):
   - It must sit **directly in `<main>`**, not inside a wrapper with the head, so it stays stuck down to the last tile.
   - Figures: **Accounts** (count shown) and **Balance** (the shown balances combined, "−₹" when negative).
   - Filters: **Show inactive** (`FilterToggle`), **Balance** range (`AmountRangeFilter`), then search.
3. **Tiles**, in two sections under `GroupHead` headings:
   - **Ledger groups**: `GroupTile` in a grid (`grid gap-3 sm:grid-cols-2 lg:grid-cols-3`):
     - the name (text-base font-bold, no stat in the name row);
     - a line;
     - the **Accounts** stat on the left and an arrow icon button (ICON_BUTTON size-9) on the right, opening the group page.
   - **Ledgers**: `AccountCard oneLine plainName`, with the name in the same size and weight as the group tile's name.

## 2. Ledger group page (e.g. /account/debtor, /account/parties, /account/bank)

DONE for:
- parties-board.tsx: Customers, Suppliers, Customers & suppliers, Others.
- bank/banks-board.tsx: Bank.

NOT done: group-board.tsx (/account/group/{key}: lenders, personalLenders, agents, rentPayable, employees, gstPayable).

1. Back link to the head above it.
2. **Page head**
   - Name: the group's name.
   - Insights:
     - For groups whose ledgers have a town: a pie of the balance **by town** (city-pie.tsx). It counts only balances on the group's usual side (debit for asset, credit for liability), and ledgers with no town go under "No town".
     - For Bank: a pie of the balance **by account** ("{bank} ••last4").
     - For other groups: ask me.
3. **List bar** (directly in `<main>`):
   - Figures: **Accounts** and **Balance** (combined, signed by the usual side).
   - Filters: **Show inactive**, **Balance** range, **Place** (`FilterPick`, only when the ledgers have a town), then search.
4. **Tiles**: `LedgerTile` (ledger-tile.tsx), the same UI as the group tile, in the same 3-column grid:
   - the name, with an Inactive tag;
   - details with icons:
     - party: full name under a short name, then phone and town;
     - bank: ••last4 (CreditCard) and type (Wallet), then branch (Building2);
   - a line;
   - **Balance** stat (and any post-dated part) on the left, the arrow button on the right opening the ledger page;
   - tapping the rest of the tile does nothing.

## 3. Ledger page (e.g. /account/debtor/{id}, /account/bank/{id})

DONE for:
- party/party-page.tsx;
- bank/bank-page.tsx.

NOT done: the plain ledger page /account/ledgers/{id} and group-board ledgers.

1. Back link to its group.
2. **Page head**
   - Name: as on its tile, with an Inactive tag.
   - Details with icons, the same as the tile (party: full name, phone, town; bank: ••last4 + type, then branch).
   - Insights: `BalanceTrend`, the balance at **each of the last 6 month ends** (the last point is today) as a smooth line.
     - It uses `HistoryChart` with `yAxis` and `start`.
     - It has no heading text.
     - It stays left-aligned, with the ₹ scale inside the card padding.
     - It supports negative values.
     - The server side is `accounts.ledgerTrend`.
   - Button: **Edit details** (MAIN_ON_IVORY + Pencil), linking to `/entities?edit={id}`, which opens that entity's edit popup in Entities (parties and bank accounts are wired; add others the same way).
3. `LedgerSection` (ledger-section.tsx), shared:
   - **List bar**:
     - Figure: **Transactions** (lines shown, the opening balance excluded).
     - Filters: **Month** (`FilterPick`, last 12 months), then a search by number or remarks.
   - **Ledger** (`LedgerStatement` with the `filter` prop):
     - The header holds only "{name} account" (every ledger title ends in **account**, never "ledger"). It can take `details` under the name; a bank shows the full account number (CreditCard) and type (Wallet).
     - Then comes the Day / Particulars / Debit / Credit row.
     - The header and that row stick together under the list bar (`--ledger-head-h`), and the ledger scrolls with the page (no inner scroll).
     - Header padding matches the page head (p-4).
     - **Phone**: with several accounts on the other side, each account's part sits in the amount column, level with its name, with the total under a line. The particulars start level with the date.
     - Tapping an entry opens `/history/{transactionId}`.

---

**Next:** Asset → Others. Check that /account/parties and one Others ledger page match sections 2 and 3 exactly, and fix any gaps. Then ask me which group comes next.
