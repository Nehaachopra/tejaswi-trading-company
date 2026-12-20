import { TRPCError } from "@trpc/server";
import { and, asc, db, desc, eq, inArray, sql } from "@repo/database";
import {
  dueSettlementsTable,
  duesTable,
  ledgerEntriesTable,
  ledgersTable,
  partyUpiIdsTable,
  productCostHistoryTable,
  productsTable,
  purchaseProductsTable,
  purchaseReturnProductsTable,
  purchaseReturnsTable,
  purchasesTable,
  returnDeliveriesTable,
  salePurchaseCreditDetailsTable,
  transactionEditLogsTable,
  transactionsTable,
} from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import type { ActorModel, PostingLine } from "../accounts/model";
import { lockAccount, onceMoreIfDeadlocked } from "../accounts/lock";
import { fromPaise, toPaise } from "../accounts/money";
import DueService from "../due";
import PartyService from "../party";
import { deletedGroupsIn } from "../product/deleted-groups";
import SettingService from "../setting";
import type { Tx } from "../stock/engine";
import TransactionService from "../transaction";
import { assertEditSeen, editSeen, lastEditOf } from "../transaction/edit-seen";
import { moveBankLines } from "../transaction/bank-lines";
import { type BillPlace, editPartyOnBill } from "../transaction/party-edit";
import { lockedLinesOf, purchaseReturnLocks } from "../transaction/return-locks";
import { settleLedger } from "../transaction/settle";
import { correctionPerPack } from "./cost";
import { type EditPurchaseInputModel, editPurchaseInputModel, type PurchaseForEditModel } from "./edit-model";
import type { PurchaseIdInputModel, SavedPurchaseModel } from "./model";

// the day and the month a moment falls in, in India
const indiaDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
const indiaMonth = (at: Date) => indiaDay(at).slice(0, 7);
// the day n days after another
const daysOn = (day: string, n: number) => new Date(new Date(`${day}T12:00:00+05:30`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
// what a ledger holds today, debit as plus, in paise
const heldPaise = (b: { amount: number; side: "debit" | "credit" } | undefined) => (b ? (b.side === "debit" ? 1 : -1) * toPaise(b.amount) : 0);

// the ledgers a purchase posts that aren't money: Purchase, the GST we claim and the cash discount received (the
// supplier's is added per purchase)
const BILL_LEDGERS = ["purchase", "inputCgst", "inputSgst", "inputIgst", "discountReceived"] as const;

// one godown part of an item as the purchase keeps it
type Part = { id: string; productId: string; quantity: number; gross: number; off: number; gstRate: number };

// a purchase's figures from its parts (each a godown's share of an item), in paise, as a new purchase works them out:
// each part's value (its gross less its discount), its share of the charges' value (taken out at the highest GST rate,
// spread by value, the last part taking what rounding leaves) and its GST; then the total, to the paise
function figure(parts: Part[], charges: number, discount: number) {
  const itemsValue = parts.reduce((a, p) => a + p.gross - p.off, 0);
  const chargeTaxable = Math.round((charges * 100) / (100 + Math.max(0, ...parts.map((p) => p.gstRate))));
  let left = chargeTaxable;
  const priced = parts.map((p, i) => {
    const value = p.gross - p.off;
    const charge = i === parts.length - 1 ? left : itemsValue === 0 ? 0 : Math.round((chargeTaxable * value) / itemsValue);
    left -= charge;
    return { ...p, value, charge, gst: Math.round((value * p.gstRate) / 100) };
  });
  const itemsGst = priced.reduce((a, p) => a + p.gst, 0);
  const gstAll = itemsGst + charges - chargeTaxable;
  const gross = itemsValue + charges + itemsGst;
  if (discount > gross) throw new TRPCError({ code: "BAD_REQUEST", message: "The discount can't be more than the bill." });
  const total = gross - discount;
  return { priced, itemsValue, chargeTaxable, gstAll, total };
}

// an address in one line, as the edit log keeps it (every part that can change)
const placeText = (p: BillPlace) => [p.line1, p.line2, p.city, p.district, p.state, p.postalCode].filter(Boolean).join(", ");

// lines on the same ledger netted into one
function netLines(lines: { ledgerId: string; paise: number }[]): PostingLine[] {
  const net = new Map<string, number>();
  for (const l of lines) net.set(l.ledgerId, (net.get(l.ledgerId) ?? 0) + l.paise);
  return [...net]
    .filter(([, p]) => p !== 0)
    .map(([ledgerId, p]) => ({ ledgerId, side: p > 0 ? "debit" : "credit", amount: Math.abs(p) / 100 }));
}

// Editing a purchase (the admin's), as editing a sale: each item's rate (quantities, godowns and item discounts as
// they are), the cash discount and charges (as they are once something has gone back), the supplier's bill number and day (within its month), the vehicle and remarks.
// Its old ledger effect is reversed and the new one posted; each pack's cost moves by what its packs' value changed;
// its due follows the new total. What the edit leaves against what was paid is paid now or taken back (cash), or left
// owed or as an advance (credit). Each edit is kept in the edit log; nothing changed records nothing
export default class PurchaseEditService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly parties = new PartyService(accounts),
    private readonly dues = new DueService(accounts, transactions, parties),
    private readonly engine = new LedgerEngine(),
    private readonly settings = new SettingService(),
  ) {}

  // the purchase's row, its transaction, its parts, the supplier's ledger and its due, locked inside a save
  private async load(q: Tx, transactionId: string, lock: boolean) {
    const base = q.select().from(transactionsTable).where(eq(transactionsTable.id, transactionId));
    const [t] = lock ? await base.for("update") : await base;
    if (!t || t.type !== "purchase") throw new TRPCError({ code: "NOT_FOUND", message: "Purchase not found." });
    const [purchase] = await q.select().from(purchasesTable).where(eq(purchasesTable.transactionId, t.id));
    if (!purchase || !purchase.partyId) throw new TRPCError({ code: "NOT_FOUND", message: "Purchase not found." });
    const rows = await q
      .select()
      .from(purchaseProductsTable)
      .where(eq(purchaseProductsTable.purchaseId, purchase.id))
      .orderBy(asc(purchaseProductsTable.createdAt), asc(purchaseProductsTable.id));
    const parts: (Part & { name: string })[] = rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      name: r.productNameSnapshot,
      quantity: r.quantity,
      gross: toPaise(Number(r.grossProductPrice)),
      off: toPaise(Number(r.discountAmount)),
      gstRate: r.gstRate,
    }));
    const supplier = await this.accounts.ledgerOf(q, "parties", purchase.partyId);
    const [due] = await q.select().from(duesTable).where(eq(duesTable.transactionId, t.id));
    // what's been settled on its due (by it and by later payments still in place), the newest first
    const settlements = due
      ? await q
          .select({ id: dueSettlementsTable.id, amount: dueSettlementsTable.amount })
          .from(dueSettlementsTable)
          .innerJoin(transactionsTable, eq(transactionsTable.id, dueSettlementsTable.transactionId))
          .where(and(eq(dueSettlementsTable.dueId, due.id), eq(transactionsTable.status, "active")))
          .orderBy(desc(dueSettlementsTable.createdAt))
      : [];
    return { t, purchase, parts, supplier, due: due ?? null, settlements };
  }

  // a supplier's account now, in rupees: what we owe them (plus) or hold with them as an advance (minus)
  private async balanceOf(q: Tx, ledgerId: string) {
    const [l] = await q.select({ balance: ledgersTable.balance, side: ledgersTable.balanceType }).from(ledgersTable).where(eq(ledgersTable.id, ledgerId));
    return l ? (l.side === "credit" ? 1 : -1) * Number(l.balance) : 0;
  }

  // the money ledgers on the transaction (cash, bank accounts) and their net, in paise (debit as plus): every ledger
  // but the bill's own and the supplier's
  private async moneyNets(q: Tx, transactionId: string, supplierLedgerId: string) {
    const bill = new Set<string>();
    for (const k of BILL_LEDGERS) bill.add(await this.accounts.ledgerId(q, k));
    const entries = await q.select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, transactionId));
    const net = new Map<string, number>();
    for (const e of entries) net.set(e.ledgerId, (net.get(e.ledgerId) ?? 0) + (e.transactionType === "debit" ? 1 : -1) * toPaise(e.amount));
    return [...net].filter(([id, p]) => p !== 0 && !bill.has(id) && id !== supplierLedgerId).map(([ledgerId, paise]) => ({ ledgerId, paise }));
  }

  // why it can't be edited, if it can't: cancelled, its GSTR-3B month filed, or it's a return's replacement (bought at
  // the original rate). Goods gone back on it don't block it: those items are locked instead
  private async blockedBy(q: Tx, t: { id: string; status: string; dateTime: Date }) {
    if (t.status === "cancelled") return "cancelled" as const;
    if (await this.transactions.filed(q, "gstr3b", t.dateTime)) return "gstFiled" as const;
    const [replacement] = await q.select({ id: returnDeliveriesTable.id }).from(returnDeliveriesTable).where(eq(returnDeliveriesTable.deliveryTransactionId, t.id)).limit(1);
    if (replacement) return "replacement" as const;
    // every item went back (refunded or replaced): nothing left to edit
    const [purchase] = await q.select({ id: purchasesTable.id }).from(purchasesTable).where(eq(purchasesTable.transactionId, t.id));
    if (purchase && (await purchaseReturnLocks(q, purchase.id)).allReturned) return "returned" as const;
    return null;
  }

  // a product's packs held right after this purchase came in, and what later bills brought in or sent back (from its cost
  // history). A return's packs replaced, and their replacements, change nothing: the same packs at the same rate
  private async heldSince(tx: Tx, transactionId: string, productId: string) {
    const rows = await tx
      .select({ transactionId: productCostHistoryTable.transactionId, after: productCostHistoryTable.quantityAfter })
      .from(productCostHistoryTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, productCostHistoryTable.transactionId))
      .where(and(eq(productCostHistoryTable.productId, productId), eq(transactionsTable.status, "active")))
      .orderBy(asc(productCostHistoryTable.createdAt));
    // (a bill's first row is its own; the rest are its edits)
    const firsts = rows.filter((r, i) => rows.findIndex((x) => x.transactionId === r.transactionId) === i);
    const at = firsts.findIndex((r) => r.transactionId === transactionId);
    if (at === -1) return { heldThen: 0, later: [] };
    const since = firsts.slice(at + 1);
    const ids = since.map((r) => r.transactionId!);
    if (ids.length === 0) return { heldThen: firsts[at]!.after, later: [] };
    const bought = await tx
      .select({ id: purchasesTable.transactionId, quantity: purchaseProductsTable.quantity })
      .from(purchaseProductsTable)
      .innerJoin(purchasesTable, eq(purchasesTable.id, purchaseProductsTable.purchaseId))
      .where(and(inArray(purchasesTable.transactionId, ids), eq(purchaseProductsTable.productId, productId)));
    const replacements = await tx
      .select({ id: returnDeliveriesTable.deliveryTransactionId, quantity: returnDeliveriesTable.quantity })
      .from(returnDeliveriesTable)
      .where(and(inArray(returnDeliveriesTable.deliveryTransactionId, ids), eq(returnDeliveriesTable.productId, productId)));
    const refunded = await tx
      .select({ id: purchaseReturnsTable.transactionId, quantity: purchaseReturnProductsTable.quantity })
      .from(purchaseReturnProductsTable)
      .innerJoin(purchaseReturnsTable, eq(purchaseReturnsTable.id, purchaseReturnProductsTable.returnId))
      .innerJoin(purchaseProductsTable, eq(purchaseProductsTable.id, purchaseReturnProductsTable.purchaseProductId))
      .where(and(inArray(purchaseReturnsTable.transactionId, ids), eq(purchaseProductsTable.productId, productId), eq(purchaseReturnProductsTable.replaced, false)));
    const sum = (list: { id: string; quantity: number }[], id: string) => list.filter((x) => x.id === id).reduce((a, x) => a + x.quantity, 0);
    return {
      heldThen: firsts[at]!.after,
      later: since.map((r) => ({
        moved: sum(bought, r.transactionId!) - sum(replacements, r.transactionId!) - sum(refunded, r.transactionId!),
        after: r.after,
      })),
    };
  }

  // the purchase as the edit form opens it
  async forEdit(input: PurchaseIdInputModel): Promise<PurchaseForEditModel> {
    return db.transaction((tx) => this.read(tx, input.transactionId));
  }

  private async read(tx: Tx, transactionId: string): Promise<PurchaseForEditModel> {
    const { t, purchase, parts, supplier, due, settlements } = await this.load(tx, transactionId, false);
    // each item once, its godown parts added up
    const byProduct = new Map<string, PurchaseForEditModel["lines"][number] & { gross: number; off: number }>();
    for (const p of parts) {
      const l = byProduct.get(p.productId) ?? { productId: p.productId, name: p.name, quantity: 0, rateBeforeGst: 0, discount: 0, gstRate: p.gstRate, gross: 0, off: 0 };
      l.quantity += p.quantity;
      l.gross += p.gross;
      l.off += p.off;
      byProduct.set(p.productId, l);
    }
    const money = await this.moneyNets(tx, t.id, supplier.id);
    const paid = due ? settlements.reduce((a, s) => a + toPaise(s.amount), 0) : -money.reduce((a, m) => a + m.paise, 0);
    const [credit] = await tx
      .select({ days: salePurchaseCreditDetailsTable.creditPeriodInDays })
      .from(salePurchaseCreditDetailsTable)
      .where(eq(salePurchaseCreditDetailsTable.transactionId, t.id));
    const locks = await purchaseReturnLocks(tx, purchase.id);
    const lastEdit = await lastEditOf(tx, t.id);
    // what the form can change, and what its returns lock
    const bill = {
      transactionId: t.id,
      assignedId: t.assignedId,
      dateTime: t.dateTime,
      supplierInvoiceNumber: purchase.supplierInvoiceNumber,
      kind: purchase.transactedIn as "cash" | "credit",
      creditPeriodDays: credit?.days ?? null,
      supplyType: purchase.supplyType as "intra" | "inter",
      lines: [...byProduct.values()].map(({ gross, off, ...l }) => ({ ...l, rateBeforeGst: Math.round(gross / l.quantity) / 100, discount: off / 100 })),
      freightCharges: Number(purchase.freightAmount),
      packingCharges: Number(purchase.packagingAmount),
      loadingCharges: Number(purchase.handlingAmount),
      otherCharges: Number(purchase.otherAmount),
      discount: Number(purchase.discountAmount),
      vehicleNumber: purchase.vehicleNumber,
      remarks: purchase.remarks,
      invoiceUrl: purchase.invoiceUrl,
      total: Number(t.amount),
      lockedLines: lockedLinesOf(locks),
      firstReturnDate: locks.firstReturn,
    };
    return {
      ...bill,
      seen: editSeen({ ...bill, supplier: purchase.partyId }),
      lastEdit,
      deletedProducts: await deletedGroupsIn(tx, [...byProduct.keys()]),
      supplier: {
        ledgerId: supplier.id,
        partyId: purchase.partyId!,
        name: supplier.name,
        upiIds: (await tx.select({ upiId: partyUpiIdsTable.upiId }).from(partyUpiIdsTable).where(eq(partyUpiIdsTable.partyId, purchase.partyId!))).map((u) => u.upiId),
      },
      paid: paid / 100,
      supplierBalance: await this.balanceOf(tx, supplier.id),
      editBlockedBy: await this.blockedBy(tx, t),
    };
  }

  // saves an edit
  async edit(rawInput: EditPurchaseInputModel, actor: ActorModel): Promise<SavedPurchaseModel> {
    const input = editPurchaseInputModel.parse(rawInput);
    return onceMoreIfDeadlocked(() => db.transaction(async (tx) => {
      const { t, purchase, parts: oldParts, supplier, due, settlements } = await this.load(tx, input.transactionId, true);
      const blocked = await this.blockedBy(tx, t);
      if (blocked === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "This purchase is cancelled." });
      if (blocked === "gstFiled") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "That month's GSTR-3B is filed. Use a purchase return instead." });
      if (blocked === "replacement") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A replacement's purchase can't be edited." });
      if (blocked === "returned") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Every item on this purchase went back; it can't be edited." });
      // edited by someone else since the form opened it: refused, and the form asks
      if (input.seen !== null) assertEditSeen(input.seen, (await this.read(tx, t.id)).seen);
      // the supplier's account locked, and refused if its balance moved since the screen read it
      await lockAccount(tx, supplier.id, input.supplierBalanceSeen);
      if (input.kind !== purchase.transactedIn) throw new TRPCError({ code: "BAD_REQUEST", message: "Cash or credit can't change in an edit." });
      if (indiaMonth(input.dateTime) !== indiaMonth(t.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "The date stays in the purchase's own month." });
      // returns still in place: the day stays on or before the first one's
      const locks = await purchaseReturnLocks(tx, purchase.id);
      if (locks.firstReturn && indiaDay(input.dateTime) > locks.firstReturn) throw new TRPCError({ code: "BAD_REQUEST", message: "The date can't move past this purchase's first return." });

      // every item, once: the same pack sizes as before
      const ids = [...new Set(oldParts.map((p) => p.productId))];
      if (input.lines.length !== ids.length || ids.some((id) => !input.lines.some((l) => l.productId === id))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The items stay as they were; only their rates change." });
      }
      // the new parts: each item's rate on every godown part, its discount as it was
      const parts: Part[] = [];
      for (const l of input.lines) {
        for (const p of oldParts.filter((o) => o.productId === l.productId)) {
          // refunded, or its replacement still to come: its rate as it was
          if (locks.locked.has(l.productId) && p.quantity * toPaise(l.rateBeforeGst) !== p.gross)
            throw new TRPCError({ code: "BAD_REQUEST", message: "An item refunded, or with its replacement still to come, stays as it was." });
          if (p.off > p.quantity * toPaise(l.rateBeforeGst)) throw new TRPCError({ code: "BAD_REQUEST", message: "The discount can't be more than the item's value." });
          parts.push({ ...p, gross: p.quantity * toPaise(l.rateBeforeGst) });
        }
      }
      // in the purchase's own order, so the charges spread the same way as when saved
      parts.sort((a, b) => oldParts.findIndex((o) => o.id === a.id) - oldParts.findIndex((o) => o.id === b.id));
      // the charges and cash discount: as typed now, and as they were. Once something has gone back on it, they stay
      // (the packs returned were costed with them)
      const offWas = toPaise(Number(purchase.discountAmount));
      const typedCharges = [input.freightCharges, input.packingCharges, input.loadingCharges, input.otherCharges].map(toPaise);
      const savedCharges = [purchase.freightAmount, purchase.packagingAmount, purchase.handlingAmount, purchase.otherAmount].map((v) => toPaise(Number(v)));
      const amountsMoved = toPaise(input.discount) !== offWas || typedCharges.some((c, i) => c !== savedCharges[i]);
      if (amountsMoved && locks.firstReturn) throw new TRPCError({ code: "BAD_REQUEST", message: "Something has gone back on this purchase, so its charges and discount stay as they were." });
      const charges = typedCharges.reduce((a, c) => a + c, 0);
      const off = toPaise(input.discount);
      const now = figure(parts, charges, off);
      const was = figure(oldParts, savedCharges.reduce((a, c) => a + c, 0), offWas);
      const total = now.total;
      // the supplier's details changed in this edit: saved with it. Where the bill is from stays as it has it, unless that
      // address changed just now; its state then decides the GST again
      const savedFrom: BillPlace = {
        id: purchase.billFromAddressId,
        line1: purchase.billFromAddressLine1Snapshot,
        line2: purchase.billFromAddressLine2Snapshot,
        city: purchase.billFromCitySnapshot,
        district: purchase.billFromDistrictSnapshot,
        state: purchase.billFromStateSnapshot,
        stateCode: purchase.billFromStateCodeSnapshot as BillPlace["stateCode"],
        postalCode: purchase.billFromPostalCodeSnapshot,
        gstin: purchase.billFromGstinSnapshot,
      };
      if (input.supplierEdit && input.supplierEdit.id !== purchase.partyId) throw new TRPCError({ code: "BAD_REQUEST", message: "Those details aren't this supplier's." });
      const changed = input.supplierEdit ? await editPartyOnBill(tx, this.parties, input.supplierEdit, actor) : null;
      const billFrom = changed ? changed.place(purchase.billFromAddressId, savedFrom) : savedFrom;
      const partyName = changed ? changed.detail("name", purchase.partyNameSnapshot) : purchase.partyNameSnapshot;
      const partyPhone = changed ? changed.detail("phone", purchase.partyPhoneSnapshot) : purchase.partyPhoneSnapshot;
      const partyEmail = changed ? changed.detail("email", purchase.partyEmailSnapshot) : purchase.partyEmailSnapshot;
      const intra = billFrom === savedFrom ? purchase.supplyType === "intra" : billFrom.stateCode === (await this.settings.get("company", tx)).stateCode;
      const cgst = intra ? Math.floor(now.gstAll / 2) : 0;
      const sgst = intra ? now.gstAll - cgst : 0;
      const igst = intra ? 0 : now.gstAll;

      // what was paid towards the bill, and what the edit leaves: more owed (plus) or paid over (minus)
      const money = await this.moneyNets(tx, t.id, supplier.id);
      const moneyAll = money.reduce((a, m) => a + m.paise, 0);
      const paid = due ? settlements.reduce((a, s) => a + toPaise(s.amount), 0) : -moneyAll;
      const balance = total - paid;
      const moved = toPaise(input.cashAmount) + input.bankParts.reduce((a, b) => a + toPaise(b.amount), 0);
      // cash, the total changed: their account besides this bill, plus the edited bill, less what was paid originally. Still
      // owed (Total due): some money paid now, or an advance already with them set off. Either way any amount is paid as a
      // purchase's payment (older dues first, past all of it an advance). Credit, or the total as it was: nothing moves
      const oldTotal = toPaise(Number(t.amount));
      let paidNow = 0;
      let setOff = 0;
      if (input.kind === "cash" && total !== oldTotal) {
        // an advance with them besides this bill: their account less what this bill still owed
        const [l] = await tx.select({ balance: ledgersTable.balance, side: ledgersTable.balanceType }).from(ledgersTable).where(eq(ledgersTable.id, supplier.id));
        const account = l ? (l.side === "credit" ? 1 : -1) * toPaise(Number(l.balance)) : 0;
        const besides = account - ((due ? toPaise(due.amount) : oldTotal) - paid);
        const left = besides + total - paid;
        setOff = input.advanceSetOff ? Math.min(Math.max(0, -besides), Math.max(0, total - paid)) : 0;
        // (with a Total advance nothing need be paid; what is, adds to the advance)
        if (left > 0 && moved <= 0 && setOff === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Pay some money now, or set off the advance." });
        paidNow = moved;
      } else if (moved !== 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing moves when the total stays." });

      // the money moving now: each part out of (or back into) cash and the bank accounts; paid out, never more than
      // they hold today
      const moneyLedgers: { ledgerId: string; part: (typeof input.bankParts)[number] | null; paise: number }[] = [];
      if (toPaise(input.cashAmount) > 0) moneyLedgers.push({ ledgerId: await settleLedger(tx, this.accounts, "cash", null), part: null, paise: toPaise(input.cashAmount) });
      for (const b of input.bankParts) moneyLedgers.push({ ledgerId: await settleLedger(tx, this.accounts, "bank", b.bankDetailsId), part: b, paise: toPaise(b.amount) });
      if (paidNow > 0) {
        const held = await this.accounts.balances(moneyLedgers.map((m) => m.ledgerId));
        for (const m of moneyLedgers) {
          if (m.paise > heldPaise(held.get(m.ledgerId)?.today)) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: m.part ? "That's more than there is in one of the bank accounts." : "That's more than there is in cash." });
          }
        }
      }

      // the ledgers again: the old effect reversed (on its own day), the new one posted on the purchase's day
      const mark = await this.engine.startEdit(tx, { transactionId: t.id, dateTime: t.dateTime });
      const raw: { ledgerId: string; paise: number }[] = [...money];
      const newMoney = moneyLedgers.reduce((a, m) => a + -m.paise, 0);
      for (const m of moneyLedgers) raw.push({ ledgerId: m.ledgerId, paise: -m.paise });
      // the supplier: owed the bill, less what was paid through this purchase (before and now), plus what's taken back
      raw.push({ ledgerId: supplier.id, paise: -(total + moneyAll + newMoney) });
      raw.push({ ledgerId: await this.accounts.ledgerId(tx, "purchase"), paise: now.itemsValue + now.chargeTaxable });
      if (cgst > 0) raw.push({ ledgerId: await this.accounts.ledgerId(tx, "inputCgst"), paise: cgst });
      if (sgst > 0) raw.push({ ledgerId: await this.accounts.ledgerId(tx, "inputSgst"), paise: sgst });
      if (igst > 0) raw.push({ ledgerId: await this.accounts.ledgerId(tx, "inputIgst"), paise: igst });
      if (off > 0) raw.push({ ledgerId: await this.accounts.ledgerId(tx, "discountReceived"), paise: -off });
      // (a bill made ₹0, all of it free and nothing paid: no lines to post)
      const posting = netLines(raw);
      if (posting.length > 0) await this.engine.post(tx, { transactionId: t.id, dateTime: input.dateTime, lines: posting });
      // the undo and what was posted again: one correction entry, only what changed (a new day: the entries move)
      await this.engine.finishEdit(tx, mark);

      // each pack still in stock costs what it would have, had the bill been right from the start (packs sold since take
      // their part of the correction with them); a cost history row only when it changed
      const landed = (priced: ReturnType<typeof figure>["priced"], productId: string) => priced.filter((p) => p.productId === productId).reduce((a, p) => a + p.value + p.charge, 0);
      const held = await tx.select({ id: productsTable.id, quantity: productsTable.quantity, cost: productsTable.weightedAverageCost }).from(productsTable).where(inArray(productsTable.id, ids)).for("update");
      for (const h of held) {
        const change = landed(now.priced, h.id) - landed(was.priced, h.id);
        if (change === 0 || h.quantity <= 0 || h.cost === null) continue;
        const { heldThen, later } = await this.heldSince(tx, t.id, h.id);
        const cost = Math.max(0, Math.round(toPaise(Number(h.cost)) + correctionPerPack(change, heldThen, later)));
        if (cost === toPaise(Number(h.cost))) continue;
        await tx.update(productsTable).set({ weightedAverageCost: fromPaise(cost) }).where(eq(productsTable.id, h.id));
        await tx.insert(productCostHistoryTable).values({ productId: h.id, weightedAverageCost: fromPaise(cost), quantityAfter: h.quantity, transactionId: t.id });
      }

      // its parts in place, at the new figures
      for (const p of now.priced) {
        await tx
          .update(purchaseProductsTable)
          .set({ grossProductPrice: fromPaise(p.gross), discountAmount: fromPaise(p.off), gstAmount: fromPaise(p.gst) })
          .where(eq(purchaseProductsTable.id, p.id));
      }

      // the purchase as it now reads
      await tx
        .update(purchasesTable)
        .set({
          partyNameSnapshot: partyName.slice(0, 150),
          partyPhoneSnapshot: partyPhone,
          partyEmailSnapshot: partyEmail,
          billFromAddressId: billFrom.id,
          billFromGstinSnapshot: billFrom.gstin,
          billFromAddressLine1Snapshot: billFrom.line1,
          billFromAddressLine2Snapshot: billFrom.line2,
          billFromCitySnapshot: billFrom.city,
          billFromDistrictSnapshot: billFrom.district,
          billFromStateSnapshot: billFrom.state,
          billFromStateCodeSnapshot: billFrom.stateCode,
          billFromPostalCodeSnapshot: billFrom.postalCode,
          supplyType: intra ? "intra" : "inter",
          vehicleNumber: input.vehicleNumber,
          subtotal: fromPaise(now.itemsValue),
          gstAmount: fromPaise(now.gstAll),
          discountAmount: fromPaise(off),
          freightAmount: fromPaise(typedCharges[0]!),
          packagingAmount: fromPaise(typedCharges[1]!),
          handlingAmount: fromPaise(typedCharges[2]!),
          otherAmount: fromPaise(typedCharges[3]!),
          remarks: input.remarks,
          supplierInvoiceNumber: input.supplierInvoiceNumber,
          invoiceDate: indiaDay(input.dateTime),
          invoiceUrl: input.invoiceUrl,
          // a bill changed with the edit: attached now (the edit's own time, so it isn't asked for again)
          ...(input.invoiceUrl !== purchase.invoiceUrl ? { billAttachedAt: input.invoiceUrl ? sql`now()` : null } : {}),
        })
        .where(eq(purchasesTable.id, purchase.id));
      await tx.update(transactionsTable).set({ dateTime: input.dateTime, amount: fromPaise(total), remarks: input.remarks }).where(eq(transactionsTable.id, t.id));

      // each bank account's part of what was paid now: on the bill's own line for that account
      const bankMoved = await moveBankLines(tx, t.id, input.bankParts);

      // the due follows the new total;
      // what was settled past it is let go (the newest first: their advance now); credit: due after its period
      // (none: no set day)
      const dueOn = input.kind === "credit" && input.creditPeriodDays !== null ? daysOn(indiaDay(input.dateTime), input.creditPeriodDays) : null;
      const owedOnBill = total;
      if (due && owedOnBill === 0) {
        // made ₹0 (all of it free): it owes nothing, so its due goes, and what was settled on it is let go (their advance now)
        await tx.delete(dueSettlementsTable).where(eq(dueSettlementsTable.dueId, due.id));
        await tx.delete(duesTable).where(eq(duesTable.id, due.id));
      } else if (due) {
        await tx.update(duesTable).set({ amount: fromPaise(owedOnBill), dueOn }).where(eq(duesTable.id, due.id));
        let over = paid - Math.min(owedOnBill, paid);
        for (const s of settlements) {
          if (over <= 0) break;
          const take = Math.min(over, toPaise(s.amount));
          if (take === toPaise(s.amount)) await tx.delete(dueSettlementsTable).where(eq(dueSettlementsTable.id, s.id));
          else await tx.update(dueSettlementsTable).set({ amount: fromPaise(toPaise(s.amount) - take) }).where(eq(dueSettlementsTable.id, s.id));
          over -= take;
        }
      } else if (owedOnBill > 0) {
        // saved at ₹0 (no due then), now owing: a due for it, what was paid with it settling it
        const dueId = await this.dues.createIn(tx, {
          kind: "creditor",
          party: { id: purchase.partyId!, name: purchase.partyNameSnapshot, phone: purchase.partyPhoneSnapshot },
          transactionId: t.id,
          amount: owedOnBill / 100,
          dueOn,
          terms: null,
        });
        const settled = Math.min(owedOnBill, -moneyAll);
        if (settled > 0) await tx.insert(dueSettlementsTable).values({ dueId, transactionId: t.id, amount: fromPaise(settled) });
      }
      // what's paid now settles what we owe them, the oldest first, as a purchase's payment does
      if (paidNow + setOff > 0) await this.dues.settleOldestIn(tx, { kind: "creditor", partyId: purchase.partyId!, transactionId: t.id, amount: (paidNow + setOff) / 100 });
      // a UPI ID typed for them in the payment goes on the supplier, for next time
      if (input.supplierUpiId) await tx.insert(partyUpiIdsTable).values({ partyId: purchase.partyId!, upiId: input.supplierUpiId }).onConflictDoNothing();

      // the credit period kept with the purchase: credit with one has it, anything else has none
      const [creditBefore] = await tx
        .select({ days: salePurchaseCreditDetailsTable.creditPeriodInDays })
        .from(salePurchaseCreditDetailsTable)
        .where(eq(salePurchaseCreditDetailsTable.transactionId, t.id));
      await tx.delete(salePurchaseCreditDetailsTable).where(eq(salePurchaseCreditDetailsTable.transactionId, t.id));
      if (input.kind === "credit" && input.creditPeriodDays !== null)
        await tx.insert(salePurchaseCreditDetailsTable).values({ transactionId: t.id, creditPeriodInDays: input.creditPeriodDays });

      // the edit log: what changed, from what to what (the items in one order)
      const itemsOf = (ps: Part[]) =>
        ids
          .slice()
          .sort()
          .map((id) => {
            const mine = ps.filter((p) => p.productId === id);
            const q = mine.reduce((a, p) => a + p.quantity, 0);
            return { productId: id, quantity: q, rate: Math.round(mine.reduce((a, p) => a + p.gross, 0) / q) / 100 };
          });
      const changes = [
        { field: "date", old: indiaDay(t.dateTime), new: indiaDay(input.dateTime) },
        { field: "supplier", old: purchase.partyNameSnapshot, new: partyName },
        { field: "phone", old: purchase.partyPhoneSnapshot, new: partyPhone },
        { field: "email", old: purchase.partyEmailSnapshot, new: partyEmail },
        { field: "billFrom", old: placeText(savedFrom), new: placeText(billFrom) },
        { field: "gstin", old: savedFrom.gstin, new: billFrom.gstin },
        { field: "creditPeriodDays", old: creditBefore?.days ?? null, new: input.kind === "credit" ? input.creditPeriodDays : null },
        { field: "total", old: Number(t.amount), new: total / 100 },
        { field: "items", old: itemsOf(oldParts), new: itemsOf(parts) },
        { field: "discount", old: offWas / 100, new: off / 100 },
        { field: "charges", old: savedCharges.map((c) => c / 100), new: typedCharges.map((c) => c / 100) },
        { field: "vehicleNumber", old: purchase.vehicleNumber, new: input.vehicleNumber },
        { field: "remarks", old: purchase.remarks, new: input.remarks },
        ...(paidNow > 0 ? [{ field: "paid", old: null, new: paidNow / 100 }] : []),
        ...(bankMoved.length > 0 ? [{ field: "banks", old: null, new: bankMoved }] : []),
      ].filter((c) => JSON.stringify(c.old) !== JSON.stringify(c.new));
      if (changes.length > 0) await tx.insert(transactionEditLogsTable).values({ transactionId: t.id, editedById: actor.id, editedByName: actor.name.slice(0, 30), changes });

      return { transactionId: t.id, assignedId: t.assignedId, total: total / 100 };
    }));
  }
}
