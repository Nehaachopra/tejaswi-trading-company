import { TRPCError } from "@trpc/server";
import { and, db, desc, eq, inArray } from "@repo/database";
import {
  dueSettlementsTable,
  duesTable,
  godownsTable,
  ledgerEntriesTable,
  ledgersTable,
  partiesTable,
  productGodownsTable,
  productPricesTable,
  productsTable,
  returnDeliveriesTable,
  saleOrderProductsTable,
  saleOrdersTable,
  saleProductsTable,
  salePurchaseCreditDetailsTable,
  saleReturnsTable,
  salesTable,
  transactionBankDetailsTable,
  transactionEditLogsTable,
  transactionsTable,
} from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import type { ActorModel, PostingLine } from "../accounts/model";
import { fromPaise, toPaise } from "../accounts/money";
import DueService from "../due";
import PartyService from "../party";
import ProductService from "../product";
import { deletedGroupsIn } from "../product/deleted-groups";
import SettingService from "../setting";
import { saleOrderAllGone, syncSaleOrderDispatched } from "../sale-order/moved";
import { OpenHolds } from "../sale-order/holds";
import StockEngine, { type Tx } from "../stock/engine";
import { sizeKey } from "../stock/sizes";
import TransactionService from "../transaction";
import { assertEditSeen, editSeen, lastEditOf } from "../transaction/edit-seen";
import { moveBankLines } from "../transaction/bank-lines";
import { addNewBankUpiIds } from "../bank/add-new-upi";
import { type BillPlace, editPartyOnBill } from "../transaction/party-edit";
import { lockedLinesOf, saleReturnLocks } from "../transaction/return-locks";
import { settleLedger } from "../transaction/settle";
import { type EditSaleInputModel, editSaleInputModel, type SaleForEditModel } from "./edit-model";
import { tdsOn } from "../receipt/model";
import { figureSale } from "./figures";
import SaleService, { lockAccount, onceMoreIfDeadlocked } from "./index";
import { NAMED_BUYER_FROM, SALE_TDS_RATE, type SaleAddressInputModel, type SaleIdInputModel, type SavedSaleModel } from "./model";

// the day and the month a moment falls in, in India
const indiaDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
const indiaMonth = (at: Date) => indiaDay(at).slice(0, 7);
// the day n days after another
const daysOn = (day: string, n: number) => new Date(new Date(`${day}T12:00:00+05:30`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

// the ledgers a sale posts that aren't money: Sale, the GST owed and the cash discount (the customer's is added per sale)
const BILL_LEDGERS = ["sale", "outputCgst", "outputSgst", "outputIgst", "discountGiven"] as const;

const typed = (a: SaleAddressInputModel): BillPlace => ({
  id: null,
  line1: a.addressLine1,
  line2: a.landmark || null,
  city: a.city,
  district: a.district,
  state: a.state,
  stateCode: a.stateCode,
  postalCode: a.postalCode,
  gstin: a.gstin ?? null,
});

// an address in one line, as the edit log keeps it (every part that can change)
const placeText = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(", ");

// lines on the same ledger netted into one (a debit and a credit on cash become what's left of them)
function netLines(lines: { ledgerId: string; paise: number }[]): PostingLine[] {
  const net = new Map<string, number>();
  for (const l of lines) net.set(l.ledgerId, (net.get(l.ledgerId) ?? 0) + l.paise);
  return [...net]
    .filter(([, p]) => p !== 0)
    .map(([ledgerId, p]) => ({ ledgerId, side: p > 0 ? "debit" : "credit", amount: Math.abs(p) / 100 }));
}

// Editing a sale (the admin's): its items (every one kept, quantities only up, prices free), charges, discount, day
// (within its month), addresses, vehicle and remarks. Its old ledger effect is reversed and the new one posted; the stock
// moves only by what changed; its due follows the new total. What the edit leaves against what was paid towards the
// bill is taken now or refunded (cash), or left owed or as an advance (credit). Each edit is kept in the edit log
export default class SaleEditService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly parties = new PartyService(accounts),
    private readonly dues = new DueService(accounts, transactions, parties),
    private readonly sales = new SaleService(accounts, transactions, parties, dues),
    private readonly engine = new LedgerEngine(),
    private readonly stock = new StockEngine(),
    private readonly products = new ProductService(),
    private readonly settings = new SettingService(),
  ) {}

  // the sale's row, its transaction, its lines and its due (a customer's), locked inside a save
  private async load(q: Tx, transactionId: string, lock: boolean) {
    const base = q.select().from(transactionsTable).where(eq(transactionsTable.id, transactionId));
    const [t] = lock ? await base.for("update") : await base;
    if (!t || t.type !== "sale") throw new TRPCError({ code: "NOT_FOUND", message: "Sale not found." });
    const [sale] = await q.select().from(salesTable).where(eq(salesTable.transactionId, t.id));
    if (!sale) throw new TRPCError({ code: "NOT_FOUND", message: "Sale not found." });
    const parts = await q
      .select({ id: saleProductsTable.id, productId: saleProductsTable.productId, quantity: saleProductsTable.quantity, gross: saleProductsTable.grossProductPrice, discount: saleProductsTable.discountAmount, gstRate: saleProductsTable.gstRate, name: saleProductsTable.productNameSnapshot, godownId: productGodownsTable.godownId })
      .from(saleProductsTable)
      .leftJoin(productGodownsTable, eq(productGodownsTable.id, saleProductsTable.productGodownId))
      .where(eq(saleProductsTable.saleId, sale.id));
    const [due] = await q.select().from(duesTable).where(eq(duesTable.transactionId, t.id));
    // what's been settled on its due (by it and by later receipts that are still in place)
    const settlements = due
      ? await q
          .select({ id: dueSettlementsTable.id, amount: dueSettlementsTable.amount, transactionId: dueSettlementsTable.transactionId, assignedId: transactionsTable.assignedId, createdAt: dueSettlementsTable.createdAt })
          .from(dueSettlementsTable)
          .innerJoin(transactionsTable, eq(transactionsTable.id, dueSettlementsTable.transactionId))
          .where(and(eq(dueSettlementsTable.dueId, due.id), eq(transactionsTable.status, "active")))
          .orderBy(desc(dueSettlementsTable.createdAt))
      : [];
    return { t, sale, parts, due: due ?? null, settlements };
  }

  // each ledger's net on the transaction, in paise (debit as plus)
  private async nets(q: Tx, transactionId: string) {
    const entries = await q.select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, transactionId));
    const net = new Map<string, number>();
    for (const e of entries) net.set(e.ledgerId, (net.get(e.ledgerId) ?? 0) + (e.transactionType === "debit" ? 1 : -1) * toPaise(e.amount));
    return net;
  }

  // the money ledgers on the transaction (cash, bank accounts, TDS receivable) and their net, in paise: every ledger
  // but the bill's own and the customer's
  private async moneyNets(q: Tx, transactionId: string, customerLedgerId: string | null) {
    // one at a time: a transaction runs one query at once
    const bill = new Set<string>();
    for (const k of BILL_LEDGERS) bill.add(await this.accounts.ledgerId(q, k));
    const net = await this.nets(q, transactionId);
    return [...net].filter(([id, p]) => p !== 0 && !bill.has(id) && id !== customerLedgerId).map(([ledgerId, paise]) => ({ ledgerId, paise }));
  }

  // why it can't be edited, if it can't
  private async blockedBy(q: Tx, t: { id: string; status: string; dateTime: Date }) {
    if (t.status === "cancelled") return "cancelled" as const;
    if (await this.transactions.filed(q, "gstr1", t.dateTime)) return "gstFiled" as const;
    // a return's replacement: an exchange's new sale, or one a return's packs replaced later went out on (goods that
    // came back on it don't block it: those items are locked instead)
    const [sale] = await q.select({ id: salesTable.id }).from(salesTable).where(eq(salesTable.transactionId, t.id));
    if (sale) {
      const [exchange] = await q.select({ id: saleReturnsTable.id }).from(saleReturnsTable).where(eq(saleReturnsTable.exchangeSaleId, sale.id));
      if (exchange) return "replacement" as const;
      const [delivery] = await q.select({ id: returnDeliveriesTable.id }).from(returnDeliveriesTable).where(eq(returnDeliveriesTable.deliveryTransactionId, t.id)).limit(1);
      if (delivery) return "replacement" as const;
      // every item came back (refunded or replaced): nothing left to edit
      if ((await saleReturnLocks(q, sale.id)).allReturned) return "returned" as const;
    }
    return null;
  }

  // each item of an edit: the GST % it was sold at and its name then, whatever the product reads now (its GST changed,
  // made inactive or deleted since). Its list price (what its discount is shown against) as saved, or today's once its
  // price changes. One more of an item needs it still on sale; an item added is a new sale's
  private async itemsIn(tx: Tx, lines: EditSaleInputModel["lines"], oldParts: Awaited<ReturnType<SaleEditService["load"]>>["parts"]) {
    const added = lines.filter((l) => !oldParts.some((p) => p.productId === l.productId));
    const addedItems = added.length > 0 ? await this.sales.productsIn(tx, { lines: added }) : [];
    const rows = await tx
      .select({ p: productsTable, listRate: productPricesTable.priceBeforeGst })
      .from(productsTable)
      .leftJoin(productPricesTable, eq(productPricesTable.productId, productsTable.id))
      .where(inArray(productsTable.id, lines.map((l) => l.productId)));
    return lines.map((l) => {
      const mine = oldParts.filter((p) => p.productId === l.productId);
      const old = mine[0];
      if (!old) return addedItems[added.indexOf(l)]!;
      const now = rows.find((r) => r.p.id === l.productId);
      if (l.quantity > mine.reduce((a, p) => a + p.quantity, 0) && !now?.p.isActive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "An item is inactive." });
      const samePrice = toPaise(l.rateBeforeGst) === Math.round((toPaise(old.gross) - toPaise(old.discount)) / old.quantity);
      // below what a pack costs us only when the user said yes to it
      if (!samePrice && !l.belowCostOk && now?.p.weightedAverageCost != null && toPaise(l.rateBeforeGst) < toPaise(Number(now.p.weightedAverageCost)))
        throw new TRPCError({ code: "BAD_REQUEST", message: "An item's price is below what it costs." });
      return {
        gstRate: old.gstRate,
        listRate: samePrice || now?.listRate == null ? Math.round(toPaise(old.gross) / old.quantity) : toPaise(Number(now.listRate)),
        unpriced: false,
        size: now ? sizeKey(now.p) : "",
        name: old.name,
      };
    });
  }

  // the sale as the edit form opens it
  async forEdit(input: SaleIdInputModel): Promise<SaleForEditModel> {
    return db.transaction((tx) => this.read(tx, input.transactionId));
  }

  private async read(tx: Tx, transactionId: string): Promise<SaleForEditModel> {
    const { t, sale, parts, due, settlements } = await this.load(tx, transactionId, false);
    const customer = sale.partyId ? await this.accounts.ledgerOf(tx, "parties", sale.partyId) : null;
    // each item once, its godown parts under it, at the price it sold at
    const byProduct = new Map<string, SaleForEditModel["lines"][number]>();
    for (const p of parts) {
      const line = byProduct.get(p.productId) ?? { productId: p.productId, quantity: 0, rateBeforeGst: 0, gstRate: p.gstRate, godowns: [] };
      line.quantity += p.quantity;
      line.rateBeforeGst = Math.round(((toPaise(p.gross) - toPaise(p.discount)) / p.quantity)) / 100;
      if (p.godownId) line.godowns.push({ godownId: p.godownId, quantity: p.quantity });
      byProduct.set(p.productId, line);
    }
    const money = await this.moneyNets(tx, t.id, customer?.id ?? null);
    const tdsId = await this.accounts.ledgerId(tx, "tdsReceivable");
    const banks = await tx.select().from(transactionBankDetailsTable).where(eq(transactionBankDetailsTable.transactionId, t.id));
    const bankSum = banks.reduce((a, b) => a + toPaise(b.amount), 0);
    const tds = money.filter((m) => m.ledgerId === tdsId).reduce((a, m) => a + m.paise, 0);
    const moneyIn = money.filter((m) => m.ledgerId !== tdsId).reduce((a, m) => a + m.paise, 0);
    // a customer's: what's settled on this bill; a walk-in's: what came in
    const paid = due ? settlements.reduce((a, s) => a + toPaise(s.amount), 0) : moneyIn;
    // a customer's: what the sale settled on its own past the money and TDS it took (an advance set off), and each
    // later receipt's part (the oldest first)
    const ownSettled = settlements.filter((s) => s.transactionId === t.id).reduce((a, s) => a + toPaise(s.amount), 0);
    const setOff = due ? Math.max(0, ownSettled - moneyIn - tds) : 0;
    // credit: the period it was saved with
    const [credit] = await tx
      .select({ days: salePurchaseCreditDetailsTable.creditPeriodInDays })
      .from(salePurchaseCreditDetailsTable)
      .where(eq(salePurchaseCreditDetailsTable.transactionId, t.id));
    const receipts = settlements
      .filter((s) => s.transactionId !== t.id)
      .reverse()
      .map((s) => ({ assignedId: s.assignedId, amount: Number(s.amount) }));
    const place = (id: string | null, snap: { line1: string | null; line2: string | null; city: string | null; district: string | null; state: string | null; stateCode: string | null; postalCode: string | null; gstin?: string | null }) =>
      id
        ? { addressId: id }
        : {
            address: {
              addressLine1: snap.line1 ?? "",
              landmark: snap.line2 ?? "",
              city: snap.city ?? "",
              district: snap.district ?? "",
              state: snap.state ?? "",
              stateCode: snap.stateCode as SaleAddressInputModel["stateCode"],
              postalCode: snap.postalCode ?? "",
              gstin: snap.gstin ?? null,
            },
          };
    const locks = await saleReturnLocks(tx, sale.id);
    const lastEdit = await lastEditOf(tx, t.id);
    // what the form can change, and what its returns lock
    const bill = {
      transactionId: t.id,
      assignedId: t.assignedId,
      dateTime: t.dateTime,
      kind: sale.transactedIn as "cash" | "credit",
      creditPeriodDays: sale.transactedIn === "credit" ? (credit?.days ?? null) : null,
      customer: customer && sale.partyId ? { ledgerId: customer.id, partyId: sale.partyId, name: customer.name } : null,
      buyer: sale.partyId ? null : { name: sale.partyNameSnapshot, phone: sale.partyPhoneSnapshot ?? "", email: sale.partyEmailSnapshot ?? "" },
      saleOrderId: sale.orderId,
      lines: [...byProduct.values()],
      discount: Number(sale.discountAmount),
      transportCharges: Number(sale.shippingAmount),
      packingCharges: Number(sale.packagingAmount),
      loadingCharges: Number(sale.handlingAmount),
      billTo:
        sale.billToAddressId || sale.billToCitySnapshot
          ? place(sale.billToAddressId, {
              line1: sale.billToAddressLine1Snapshot,
              line2: sale.billToAddressLine2Snapshot,
              city: sale.billToCitySnapshot,
              district: sale.billToDistrictSnapshot,
              state: sale.billToStateSnapshot,
              stateCode: sale.billToStateCodeSnapshot,
              postalCode: sale.billToPostalCodeSnapshot,
              gstin: sale.billToGstinSnapshot,
            })
          : null,
      shipTo: place(sale.shipToAddressId, {
        line1: sale.shipToAddressLine1Snapshot,
        line2: sale.shipToAddressLine2Snapshot,
        city: sale.shipToCitySnapshot,
        district: sale.shipToDistrictSnapshot,
        state: sale.shipToStateSnapshot,
        stateCode: sale.shipToStateCodeSnapshot,
        postalCode: sale.shipToPostalCodeSnapshot,
      }),
      vehicleNumber: sale.vehicleNumber,
      remarks: sale.remarks,
      total: Number(t.amount),
      lockedLines: lockedLinesOf(locks),
      firstReturnDate: locks.firstReturn,
    };
    const byProductId = (a: { productId: string }, b: { productId: string }) => a.productId.localeCompare(b.productId);
    const seen = editSeen({
      ...bill,
      // (its customer's name is theirs, not the sale's; the items in one order)
      customer: bill.customer?.partyId ?? null,
      lines: [...bill.lines].sort(byProductId).map((l) => ({ ...l, godowns: [...l.godowns].sort((a, b) => a.godownId.localeCompare(b.godownId)) })),
      
    });
    return {
      ...bill,
      seen,
      lastEdit,
      deletedProducts: await deletedGroupsIn(tx, [...byProduct.keys()]),
      paid: paid / 100,
      received: {
        cash: Math.max(0, moneyIn - bankSum) / 100,
        tds: tds / 100,
        banks: banks.map((b) => ({ bankName: b.bankNameSnapshot, last4: b.bankAccountLast4Snapshot, mode: b.mode, amount: Number(b.amount) })),
        setOff: setOff / 100,
        receipts,
      },
      editBlockedBy: await this.blockedBy(tx, t),
    };
  }

  // saves an edit
  async edit(rawInput: EditSaleInputModel, actor: ActorModel): Promise<SavedSaleModel> {
    const input = editSaleInputModel.parse(rawInput);
    return onceMoreIfDeadlocked(() => db.transaction(async (tx) => {
      const { t, sale, parts: oldParts, due, settlements } = await this.load(tx, input.transactionId, true);
      const blocked = await this.blockedBy(tx, t);
      if (blocked === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "This sale is cancelled." });
      if (blocked === "gstFiled") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "That month's GSTR-1 is filed. Use a sale return instead." });
      if (blocked === "replacement") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A return's replacement can't be edited." });
      if (blocked === "returned") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Every item on this sale came back; it can't be edited." });
      // edited by someone else since the form opened it: refused, and the form asks
      if (input.seen !== null) assertEditSeen(input.seen, (await this.read(tx, t.id)).seen);
      if (input.kind !== sale.transactedIn) throw new TRPCError({ code: "BAD_REQUEST", message: "Cash or credit can't change in an edit." });
      if (indiaMonth(input.dateTime) !== indiaMonth(t.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "The date stays in the sale's own month." });
      // returns still in place: the day stays on or before the first one's
      const locks = await saleReturnLocks(tx, sale.id);
      if (locks.firstReturn && indiaDay(input.dateTime) > locks.firstReturn) throw new TRPCError({ code: "BAD_REQUEST", message: "The date can't move past this sale's first return." });
      if (oldParts.some((p) => !p.godownId)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A godown this sale used is gone." });

      // every item kept, none fewer than before (fewer is a return)
      const before = new Map<string, number>();
      for (const p of oldParts) before.set(p.productId, (before.get(p.productId) ?? 0) + p.quantity);
      // each item's rate before GST as it was saved (as the edit form opens it), for the edit log
      const rateBefore = new Map<string, number>();
      for (const p of oldParts) rateBefore.set(p.productId, Math.round((toPaise(p.gross) - toPaise(p.discount)) / p.quantity) / 100);
      for (const [productId, qty] of before) {
        const line = input.lines.find((l) => l.productId === productId);
        if (!line) throw new TRPCError({ code: "BAD_REQUEST", message: "An item can't be taken off in an edit. Use a sale return." });
        if (line.quantity < qty) throw new TRPCError({ code: "BAD_REQUEST", message: "A quantity can't go down in an edit. Use a sale return." });
        // refunded, or its replacement still to go: as it was
        if (locks.locked.has(productId) && (line.quantity !== qty || Math.abs(line.rateBeforeGst - (rateBefore.get(productId) ?? 0)) > 0.005))
          throw new TRPCError({ code: "BAD_REQUEST", message: "An item refunded, or with its replacement still to go, stays as it was." });
      }

      const company = await this.settings.get("company", tx);
      const products = await this.itemsIn(tx, input.lines, oldParts);
      // once something has come back on it, the charges and cash discount stay (the packs returned were priced with them)
      const amountsMoved =
        toPaise(input.discount) !== toPaise(Number(sale.discountAmount)) ||
        toPaise(input.transportCharges) !== toPaise(Number(sale.shippingAmount)) ||
        toPaise(input.packingCharges) !== toPaise(Number(sale.packagingAmount)) ||
        toPaise(input.loadingCharges) !== toPaise(Number(sale.handlingAmount));
      if (amountsMoved && locks.firstReturn) throw new TRPCError({ code: "BAD_REQUEST", message: "Something has come back on this sale, so its charges and discount stay as they were." });
      const { parts, priced, chargeTaxable, gstAll, off, total } = figureSale(input, products);

      // the customer: the sale's own (a walk-in: none)
      let customer: { ledgerId: string; party: typeof partiesTable.$inferSelect } | null = null;
      // their details changed in this edit, saved with it
      let changed: Awaited<ReturnType<typeof editPartyOnBill>> | null = null;
      if (sale.partyId) {
        // their account locked first, and refused if its balance moved since the screen read it
        const ledger = await lockAccount(tx, (await this.accounts.ledgerOf(tx, "parties", sale.partyId)).id, input.customerBalanceSeen);
        if (input.customerEdit) {
          if (input.customerEdit.id !== sale.partyId) throw new TRPCError({ code: "BAD_REQUEST", message: "Those details aren't this customer's." });
          changed = await editPartyOnBill(tx, this.parties, input.customerEdit, actor);
        }
        const [party] = await tx.select().from(partiesTable).where(eq(partiesTable.id, sale.partyId));
        customer = { ledgerId: ledger.id, party: party! };
      } else {
        // a walk-in, as on a new sale: named from ₹50,000 taxable value, and an order's dispatch keeps the order's name
        const name = input.buyer ? input.buyer.name : sale.partyNameSnapshot;
        const phone = input.buyer ? input.buyer.phone : sale.partyPhoneSnapshot;
        if (priced.subtotal + chargeTaxable >= NAMED_BUYER_FROM * 100 && (!name || !phone)) throw new TRPCError({ code: "BAD_REQUEST", message: "From ₹50,000, please enter the buyer's name and phone." });
        if (sale.orderId && sale.partyNameSnapshot && name.trim().toLowerCase() !== sale.partyNameSnapshot.trim().toLowerCase()) throw new TRPCError({ code: "BAD_REQUEST", message: "This order is for another customer." });
      }

      // where it's billed and goes: as the sale has it (details of theirs changed elsewhere since don't move an old
      // bill), unless changed in this edit: a customer's address, or a walk-in's as typed
      const savedBill: BillPlace | null = sale.billToCitySnapshot
        ? {
            id: sale.billToAddressId,
            line1: sale.billToAddressLine1Snapshot ?? "",
            line2: sale.billToAddressLine2Snapshot,
            city: sale.billToCitySnapshot,
            district: sale.billToDistrictSnapshot ?? "",
            state: sale.billToStateSnapshot ?? "",
            stateCode: sale.billToStateCodeSnapshot as BillPlace["stateCode"],
            postalCode: sale.billToPostalCodeSnapshot ?? "",
            gstin: sale.billToGstinSnapshot,
          }
        : null;
      const savedShip: BillPlace = {
        id: sale.shipToAddressId,
        line1: sale.shipToAddressLine1Snapshot,
        line2: sale.shipToAddressLine2Snapshot,
        city: sale.shipToCitySnapshot,
        district: sale.shipToDistrictSnapshot,
        state: sale.shipToStateSnapshot,
        stateCode: sale.shipToStateCodeSnapshot as BillPlace["stateCode"],
        postalCode: sale.shipToPostalCodeSnapshot,
        gstin: null,
      };
      let billTo: BillPlace | null = savedBill;
      let shipTo: BillPlace = savedShip;
      if (changed) {
        billTo = changed.place(sale.billToAddressId, savedBill);
        shipTo = changed.place(sale.shipToAddressId, savedShip);
      } else if (!customer && input.buyer) {
        if (!input.shipTo) throw new TRPCError({ code: "BAD_REQUEST", message: "Type where it goes." });
        billTo = input.billToAddress ? typed(input.billToAddress) : null;
        shipTo = typed(input.shipTo.address);
      }
      const intra = shipTo.stateCode === company.stateCode;
      const cgst = intra ? Math.floor(gstAll / 2) : 0;
      const sgst = intra ? gstAll - cgst : 0;
      const igst = intra ? 0 : gstAll;

      // what was paid towards the bill, and what the edit leaves: more owed (plus) or paid over (minus)
      const money = await this.moneyNets(tx, t.id, customer?.ledgerId ?? null);
      const moneyAll = money.reduce((a, m) => a + m.paise, 0);
      const paid = due ? settlements.reduce((a, s) => a + toPaise(s.amount), 0) : moneyAll;
      const balance = total - paid;
      const moved = toPaise(input.cashAmount) + input.bankParts.reduce((a, b) => a + toPaise(b.amount), 0);
      // cash: a walk-in has no account, so all that's left is received, or all that's paid over paid back. A customer's is
      // an edited purchase's the other way round: their account besides this bill, plus the edited bill, less what was
      // paid. Still owed (Total due), some money comes in now or an advance of theirs is set off; any amount may come in
      // (older dues first, past all of it an advance). Credit, or the bill as it was: nothing moves
      let received = 0;
      let refunded = 0;
      // a customer's, as a cash sale's: the TDS they deducted on what came in, and an advance of theirs set off
      let tds = 0;
      let setOff = 0;
      if (input.kind === "cash") {
        if (!customer) {
          if (balance > 0 && moved !== balance) throw new TRPCError({ code: "BAD_REQUEST", message: "Cash and bank must add up to what's left to receive." });
          if (balance < 0 && moved !== -balance) throw new TRPCError({ code: "BAD_REQUEST", message: "Refund what was paid over, in full." });
          if (balance === 0 && moved !== 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing is left to receive." });
          if (balance > 0) received = moved;
          else refunded = moved;
        } else if (total === toPaise(Number(t.amount))) {
          if (moved !== 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing moves when the total stays." });
        } else {
          // their account besides this bill: what they owe from before, or an advance with us
          const [l] = await tx.select({ balance: ledgersTable.balance, side: ledgersTable.balanceType }).from(ledgersTable).where(eq(ledgersTable.id, customer.ledgerId));
          const account = l ? (l.side === "debit" ? 1 : -1) * toPaise(Number(l.balance)) : 0;
          const besides = account - (due ? toPaise(due.amount) - paid : 0);
          const left = besides + balance;
          setOff = input.advanceSetOff ? Math.min(Math.max(0, -besides), Math.max(0, balance)) : 0;
          if (left > 0 && moved <= 0 && setOff === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Receive some money now, or set off the advance." });
          // (a paisa off what was to be settled, as typed, or else off all that's due, from rounding is taken as exactly that)
          if (input.tdsDeducted && moved > 0) {
            tds = toPaise(tdsOn(moved / 100, SALE_TDS_RATE));
            const target = input.settleAmount !== null ? toPaise(input.settleAmount) : left;
            if (Math.abs(moved + tds - target) <= 1) tds = target - moved;
          }
          received = moved;
        }
      }

      // the ledgers again: the old effect reversed (on its own day), the new one posted on the sale's day
      const mark = await this.engine.startEdit(tx, { transactionId: t.id, dateTime: t.dateTime });
      const raw: { ledgerId: string; paise: number }[] = [];
      // the money already in stays where it went
      for (const m of money) raw.push(m);
      // what came in now, or went back
      const moneyLedgers: { ledgerId: string; part: (typeof input.bankParts)[number] | null; paise: number }[] = [];
      if (toPaise(input.cashAmount) > 0) moneyLedgers.push({ ledgerId: await settleLedger(tx, this.accounts, "cash", null), part: null, paise: toPaise(input.cashAmount) });
      for (const b of input.bankParts) moneyLedgers.push({ ledgerId: await settleLedger(tx, this.accounts, "bank", b.bankDetailsId), part: b, paise: toPaise(b.amount) });
      for (const m of moneyLedgers) raw.push({ ledgerId: m.ledgerId, paise: refunded > 0 ? -m.paise : m.paise });
      // the customer: owes the bill, less what's come in through this sale (now and before, TDS too), plus a refund
      if (tds > 0) raw.push({ ledgerId: await this.accounts.ledgerId(tx, "tdsReceivable"), paise: tds });
      if (customer) raw.push({ ledgerId: customer.ledgerId, paise: total - (moneyAll + received + tds - refunded) });
      else if (moneyAll + received - refunded !== total) throw new TRPCError({ code: "BAD_REQUEST", message: "Cash and bank must add up to the total." });
      if (off > 0) raw.push({ ledgerId: await this.accounts.ledgerId(tx, "discountGiven"), paise: off });
      raw.push({ ledgerId: await this.accounts.ledgerId(tx, "sale"), paise: -(priced.subtotal + chargeTaxable) });
      if (cgst > 0) raw.push({ ledgerId: await this.accounts.ledgerId(tx, "outputCgst"), paise: -cgst });
      if (sgst > 0) raw.push({ ledgerId: await this.accounts.ledgerId(tx, "outputSgst"), paise: -sgst });
      if (igst > 0) raw.push({ ledgerId: await this.accounts.ledgerId(tx, "outputIgst"), paise: -igst });
      // (a bill made ₹0, all of it free and nothing paid: no lines to post)
      const posting = netLines(raw);
      if (posting.length > 0) await this.engine.post(tx, { transactionId: t.id, dateTime: input.dateTime, lines: posting });
      // the undo and what was posted again: one correction entry, only what changed (a new day: the entries move)
      await this.engine.finishEdit(tx, mark);

      // the stock moves by what changed in each godown: more leaves (from what an open order holds back first), less
      // comes back free
      const was = new Map<string, number>();
      for (const p of oldParts) was.set(`${p.productId}|${p.godownId}`, (was.get(`${p.productId}|${p.godownId}`) ?? 0) + p.quantity);
      const now = new Map<string, number>();
      for (const p of parts) now.set(`${p.line.productId}|${p.godownId}`, (now.get(`${p.line.productId}|${p.godownId}`) ?? 0) + p.quantity);
      const held = new Map<string, number>();
      const open = new OpenHolds();
      const sizes = new Map(parts.map((p) => [p.line.productId, p.product.size]));
      const [order] = sale.orderId ? await tx.select().from(saleOrdersTable).where(eq(saleOrdersTable.id, sale.orderId)).for("update") : [];
      // what an open order this sale dispatches still holds back of each item
      if (order?.status === "pending") {
        const ordered = await tx.select({ productId: saleOrderProductsTable.productId, held: saleOrderProductsTable.heldQuantity }).from(saleOrderProductsTable).where(eq(saleOrderProductsTable.saleOrderId, order.id));
        for (const o of ordered) if (o.productId) held.set(o.productId, o.held);
        // (its rows naming no brand: held from their size)
        await open.load(tx, order.id);
      }
      const heldBefore = new Map(held);
      const keys = new Set([...was.keys(), ...now.keys()]);
      const leaving = [...keys].flatMap((key) => {
        const [productId, godownId] = key.split("|") as [string, string];
        const delta = (now.get(key) ?? 0) - (was.get(key) ?? 0);
        if (delta <= 0) return [{ productId, godownId, delta: -delta }];
        const fromHeld = Math.min(delta, held.get(productId) ?? 0);
        held.set(productId, (held.get(productId) ?? 0) - fromHeld);
        const fromOpen = open.take(sizes.get(productId)!, delta - fromHeld);
        return [
          { productId, godownId, delta: -fromHeld, reserved: true },
          { productId, godownId, delta: -fromOpen, forOrder: true },
          { productId, godownId, delta: -(delta - fromHeld - fromOpen) },
        ];
      });
      await open.save(tx);
      await this.stock.apply(tx, leaving, { keepOrders: true });
      // the order's lines hold that much less now
      if (order?.status === "pending") {
        for (const [productId, was] of heldBefore) {
          const left = held.get(productId) ?? was;
          if (left === was) continue;
          await tx
            .update(saleOrderProductsTable)
            .set({ heldQuantity: left })
            .where(and(eq(saleOrderProductsTable.saleOrderId, order.id), eq(saleOrderProductsTable.productId, productId)));
        }
      }

      // its lines: a godown part kept is changed in place (a return may point at it later), a new one added, one now
      // empty dropped
      const godowns = await tx.select({ id: godownsTable.id, name: godownsTable.godownName }).from(godownsTable).where(inArray(godownsTable.id, [...new Set(parts.map((p) => p.godownId))]));
      const holds = await tx
        .select({ id: productGodownsTable.id, productId: productGodownsTable.productId, godownId: productGodownsTable.godownId })
        .from(productGodownsTable)
        .where(inArray(productGodownsTable.productId, input.lines.map((l) => l.productId)));
      const kept = new Set<string>();
      for (const [i, p] of parts.entries()) {
        const values = {
          saleId: sale.id,
          productId: p.line.productId,
          productNameSnapshot: p.product.name,
          quantity: p.quantity,
          productGodownId: holds.find((h) => h.productId === p.line.productId && h.godownId === p.godownId)?.id ?? null,
          godownName: godowns.find((g) => g.id === p.godownId)?.name ?? "",
          grossProductPrice: fromPaise(Math.max(p.product.listRate * p.quantity, priced.priced[i]!.value)),
          discountAmount: fromPaise(Math.max(0, p.product.listRate * p.quantity - priced.priced[i]!.value)),
          gstRate: Math.round(p.product.gstRate),
          gstAmount: fromPaise(priced.priced[i]!.gst),
        };
        const old = oldParts.find((o) => o.productId === p.line.productId && o.godownId === p.godownId);
        if (old) {
          kept.add(old.id);
          await tx.update(saleProductsTable).set(values).where(eq(saleProductsTable.id, old.id));
        } else await tx.insert(saleProductsTable).values(values);
      }
      const gone = oldParts.filter((o) => !kept.has(o.id)).map((o) => o.id);
      // a line goods came back on stays
      if (gone.some((id) => locks.referenced.has(id))) throw new TRPCError({ code: "BAD_REQUEST", message: "A godown goods came back on stays on the sale." });
      if (gone.length > 0) await tx.delete(saleProductsTable).where(inArray(saleProductsTable.id, gone));

      // an open order this sale dispatches: complete once everything ordered has gone out
      if (order?.status === "pending") {
        // (an open row counts any brand of its pack size; working it out keeps the dispatched counts up to date)
        if (await saleOrderAllGone(tx, order.id)) await tx.update(saleOrdersTable).set({ status: "completed" }).where(eq(saleOrdersTable.id, order.id));
      } else if (order) await syncSaleOrderDispatched(tx, order.id);

      // the sale as it now reads
      const party = customer?.party ?? null;
      // who it's for, as the sale has it, unless changed in this edit
      const buyer = party ? null : input.buyer;
      const partyName = changed ? changed.detail("name", sale.partyNameSnapshot) : (buyer?.name ?? sale.partyNameSnapshot);
      const partyPhone = changed ? changed.detail("phone", sale.partyPhoneSnapshot) : buyer ? buyer.phone || null : sale.partyPhoneSnapshot;
      const partyEmail = changed ? changed.detail("email", sale.partyEmailSnapshot) : buyer ? buyer.email || null : sale.partyEmailSnapshot;
      await tx
        .update(salesTable)
        .set({
          partyId: party?.id ?? null,
          partyNameSnapshot: partyName.slice(0, 150),
          partyPhoneSnapshot: partyPhone,
          partyEmailSnapshot: partyEmail,
          billToAddressId: billTo?.id ?? null,
          billToGstinSnapshot: billTo?.gstin ?? null,
          billToAddressLine1Snapshot: billTo?.line1.slice(0, 200) ?? null,
          billToAddressLine2Snapshot: billTo?.line2?.slice(0, 200) ?? null,
          billToCitySnapshot: billTo?.city.slice(0, 100) ?? null,
          billToDistrictSnapshot: billTo?.district.slice(0, 100) ?? null,
          billToStateSnapshot: billTo?.state.slice(0, 100) ?? null,
          billToStateCodeSnapshot: billTo?.stateCode ?? null,
          billToPostalCodeSnapshot: billTo?.postalCode ?? null,
          shipToAddressId: shipTo.id,
          shipToAddressLine1Snapshot: shipTo.line1.slice(0, 200),
          shipToAddressLine2Snapshot: shipTo.line2?.slice(0, 200) ?? null,
          shipToCitySnapshot: shipTo.city.slice(0, 100),
          shipToDistrictSnapshot: shipTo.district.slice(0, 100),
          shipToStateSnapshot: shipTo.state.slice(0, 100),
          shipToStateCodeSnapshot: shipTo.stateCode,
          shipToPostalCodeSnapshot: shipTo.postalCode,
          supplyType: intra ? "intra" : "inter",
          vehicleNumber: input.vehicleNumber,
          subtotal: fromPaise(priced.subtotal),
          discountAmount: fromPaise(off),
          gstAmount: fromPaise(gstAll),
          shippingAmount: fromPaise(toPaise(input.transportCharges)),
          packagingAmount: fromPaise(toPaise(input.packingCharges)),
          handlingAmount: fromPaise(toPaise(input.loadingCharges)),
          remarks: input.remarks,
          invoiceDate: indiaDay(input.dateTime),
        })
        .where(eq(salesTable.id, sale.id));
      await tx.update(transactionsTable).set({ dateTime: input.dateTime, amount: fromPaise(total), remarks: input.remarks }).where(eq(transactionsTable.id, t.id));

      // each bank account's part of what came in now, or went back: on the bill's own line for that account
      const bankMoved = await moveBankLines(tx, t.id, input.bankParts, refunded > 0);
      // a UPI ID typed for an account that had none: added to it
      await addNewBankUpiIds(tx, input.bankUpiIds);

      // the due follows the new total: what was settled past it is let go (the newest first: it's their advance)
      // credit: due after its period (none: no set day); cash: no day
      const dueOn = input.kind === "credit" && input.creditPeriodDays !== null ? daysOn(indiaDay(input.dateTime), input.creditPeriodDays) : null;
      if (customer) {
        if (due && total === 0) {
          // made ₹0 (all of it free): it owes nothing, so its due goes, and what was settled on it is let go (their advance now)
          await tx.delete(dueSettlementsTable).where(eq(dueSettlementsTable.dueId, due.id));
          await tx.delete(duesTable).where(eq(duesTable.id, due.id));
        } else if (due) {
          await tx.update(duesTable).set({ amount: fromPaise(total), dueOn }).where(eq(duesTable.id, due.id));
          let over = paid - total;
          for (const s of settlements) {
            if (over <= 0) break;
            const take = Math.min(over, toPaise(s.amount));
            if (take === toPaise(s.amount)) await tx.delete(dueSettlementsTable).where(eq(dueSettlementsTable.id, s.id));
            else await tx.update(dueSettlementsTable).set({ amount: fromPaise(toPaise(s.amount) - take) }).where(eq(dueSettlementsTable.id, s.id));
            over -= take;
          }
        } else if (total > 0) {
          // (a ₹0 bill owes nothing)
          const dueId = await this.dues.createIn(tx, {
            kind: "debtor",
            party: { id: customer.party.id, name: customer.party.name, phone: customer.party.phone },
            transactionId: t.id,
            amount: total / 100,
            dueOn,
            terms: null,
          });
          const settled = Math.min(total, moneyAll);
          if (settled > 0) await tx.insert(dueSettlementsTable).values({ dueId, transactionId: t.id, amount: fromPaise(settled) });
        }
        // what came in now settles what they owe, oldest first, as a sale's does
        if (received + tds + setOff > 0) await this.dues.settleOldestIn(tx, { kind: "debtor", partyId: customer.party.id, transactionId: t.id, amount: (received + tds + setOff) / 100 });
      }

      // the credit period kept with the sale: credit with one has it (changed or added), anything else has none
      const [creditBefore] = await tx
        .select({ days: salePurchaseCreditDetailsTable.creditPeriodInDays })
        .from(salePurchaseCreditDetailsTable)
        .where(eq(salePurchaseCreditDetailsTable.transactionId, t.id));
      await tx.delete(salePurchaseCreditDetailsTable).where(eq(salePurchaseCreditDetailsTable.transactionId, t.id));
      if (input.kind === "credit" && input.creditPeriodDays !== null)
        await tx.insert(salePurchaseCreditDetailsTable).values({ transactionId: t.id, creditPeriodInDays: input.creditPeriodDays });

      // a pack size added with no selling price saved: the price it sold at becomes its price, unless sold at a loss
      for (const [i, l] of input.lines.entries()) {
        // (never ₹0: given free)
        if (!products[i]!.unpriced || l.belowCostOk || before.has(l.productId) || l.rateBeforeGst === 0) continue;
        const priceAfterGst = Math.round(toPaise(l.rateBeforeGst) * (1 + products[i]!.gstRate / 100)) / 100;
        await this.products.setPriceIn(tx, l.productId, priceAfterGst, products[i]!.gstRate, actor);
      }

      // the edit log: what changed, from what to what (the items in one order, so the same items read the same)
      const byId = <T extends { productId: string }>(a: T[]) => [...a].sort((x, y) => x.productId.localeCompare(y.productId));
      const changes = [
        { field: "date", old: indiaDay(t.dateTime), new: indiaDay(input.dateTime) },
        { field: "creditPeriodDays", old: creditBefore?.days ?? null, new: input.kind === "credit" ? input.creditPeriodDays : null },
        { field: "total", old: Number(t.amount), new: total / 100 },
        {
          field: "items",
          old: byId([...before].map(([id, q]) => ({ productId: id, quantity: q, rate: rateBefore.get(id) ?? 0 }))),
          new: byId(input.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, rate: l.rateBeforeGst }))),
        },
        { field: "discount", old: Number(sale.discountAmount), new: off / 100 },
        { field: "charges", old: [sale.shippingAmount, sale.packagingAmount, sale.handlingAmount].map(Number), new: [input.transportCharges, input.packingCharges, input.loadingCharges] },
        {
          field: "billTo",
          old: placeText(sale.billToAddressLine1Snapshot, sale.billToAddressLine2Snapshot, sale.billToCitySnapshot, sale.billToDistrictSnapshot, sale.billToStateSnapshot, sale.billToPostalCodeSnapshot),
          new: billTo ? placeText(billTo.line1, billTo.line2, billTo.city, billTo.district, billTo.state, billTo.postalCode) : "",
        },
        { field: "gstin", old: sale.billToGstinSnapshot, new: billTo?.gstin ?? null },
        {
          field: "shipTo",
          old: placeText(sale.shipToAddressLine1Snapshot, sale.shipToAddressLine2Snapshot, sale.shipToCitySnapshot, sale.shipToDistrictSnapshot, sale.shipToStateSnapshot, sale.shipToPostalCodeSnapshot),
          new: placeText(shipTo.line1, shipTo.line2, shipTo.city, shipTo.district, shipTo.state, shipTo.postalCode),
        },
        { field: "vehicleNumber", old: sale.vehicleNumber, new: input.vehicleNumber },
        { field: "remarks", old: sale.remarks, new: input.remarks },
        { field: "customer", old: sale.partyNameSnapshot, new: partyName },
        { field: "phone", old: sale.partyPhoneSnapshot, new: partyPhone },
        { field: "email", old: sale.partyEmailSnapshot, new: partyEmail },
        ...(received > 0 ? [{ field: "received", old: null, new: received / 100 }] : []),
        ...(tds > 0 ? [{ field: "tds", old: null, new: tds / 100 }] : []),
        ...(refunded > 0 ? [{ field: "refunded", old: null, new: refunded / 100 }] : []),
        ...(bankMoved.length > 0 ? [{ field: "banks", old: null, new: bankMoved }] : []),
      ].filter((c) => JSON.stringify(c.old) !== JSON.stringify(c.new));
      // nothing changed: no edit is recorded
      if (changes.length > 0) await tx.insert(transactionEditLogsTable).values({ transactionId: t.id, editedById: actor.id, editedByName: actor.name.slice(0, 30), changes });

      return { transactionId: t.id, assignedId: t.assignedId, total: total / 100 };
    }));
  }
}
