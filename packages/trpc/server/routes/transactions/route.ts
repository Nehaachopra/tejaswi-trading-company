import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { storeDocumentsSoon } from "@repo/jobs";
import { storedDocumentModel, storedDocumentsInputModel } from "@repo/services/document/model";

import {
  cancelTransactionInputModel,
  listTransactionsInputModel,
  transactionIdInputModel,
  transactionModel,
  transactionSummaryModel,
  historyMonthModel,
} from "@repo/services/transaction/model";

import { journalLedgerModel, ledgerSummaryModel } from "@repo/services/accounts/model";
import { billReadModel, readBillInputModel } from "@repo/services/bill-reader/model";
import { attachBillInputModel, createPurchaseInputModel, purchaseIdInputModel, purchaseModel, savedPurchaseModel } from "@repo/services/purchase/model";
import { editSaleInputModel, saleForEditModel } from "@repo/services/sale/edit-model";
import { editPurchaseInputModel, purchaseForEditModel } from "@repo/services/purchase/edit-model";
import { createSaleInputModel, saleIdInputModel, saleInvoiceModel, saleShareKeyModel, saleSummaryModel, savedSaleModel, sharedSaleInputModel } from "@repo/services/sale/model";
import { placeOfBusinessModel } from "@repo/services/setting/model";
import { createPurchaseReturnInputModel, debitNoteModel, pendingReplacementModel, purchaseForReturnModel, purchaseReturnIdInputModel, receiveReplacementInputModel, receivedReplacementModel, savedPurchaseReturnModel } from "@repo/services/purchase-return/model";
import { createSaleReturnInputModel, creditNoteModel, exchangeInputModel, pendingSaleReplacementModel, saleForReturnModel, saleReturnIdInputModel, savedSaleReturnModel, sendReplacementInputModel } from "@repo/services/sale-return/model";
import { editReceiptInputModel, receiptForEditModel } from "@repo/services/receipt/edit-model";
import { editPaymentInputModel, paymentForEditModel } from "@repo/services/payment/edit-model";
import { createReceiptInputModel, receiptIdInputModel, receiptModel, receiptShareKeyModel, savedReceiptModel, sharedReceiptInputModel } from "@repo/services/receipt/model";
import {
  cashTodayInputModel,
  createPaymentInputModel,
  interestTdsInputModel,
  interestTdsModel,
  paymentFitsInputModel,
  paymentIdInputModel,
  paymentModel,
  paymentShareKeyModel,
  paymentSourcesModel,
  supplierTdsInputModel,
  supplierTdsModel,
  expenseTaxInputModel,
  expenseTaxModel,
  savedPaymentModel,
  sharedPaymentInputModel,
} from "@repo/services/payment/model";
import {
  addOldDueInputModel,
  updateLoanTermsInputModel,
  dueModel,
  duesBoardModel,
  listDuesInputModel,
  openLoansInputModel,
  partyDuesInputModel,
  partyDuesModel,
} from "@repo/services/due/model";
import { contraIdInputModel, contraModel, type ContraKind, createContraInputModel, createTransferInputModel, savedContraModel } from "@repo/services/contra/model";
import { contraForEditModel, editContraInputModel, editTransferInputModel } from "@repo/services/contra/edit-model";
import { createOtherInputModel, otherIdInputModel, otherModel, otherVoucherModel, savedOtherModel } from "@repo/services/other/model";
import { editOtherInputModel, otherForEditModel } from "@repo/services/other/edit-model";
import { createDrawingInputModel, drawingIdInputModel, drawingModel, savedDrawingModel } from "@repo/services/drawing/model";
import { drawingForEditModel, editDrawingInputModel } from "@repo/services/drawing/edit-model";
import { paySalariesInputModel, paySalaryInputModel, salaryEmployeeModel, salaryIdInputModel, salaryPaymentModel, salaryVoucherModel } from "@repo/services/salary/model";
import { editSalaryInputModel, salaryForEditModel } from "@repo/services/salary/edit-model";
import { checkDate } from "@repo/services/transaction/dates";
import { noteKey, opensNote, opensSale, opensVoucher, saleKey, voucherKey } from "@repo/services/transaction/share-link";

import { accountsService, billReaderService, contraEditService, contraService, documentService, drawingEditService, drawingService, dueService, otherEditService, otherService, paymentEditService, paymentService, purchaseEditService, purchaseReturnService, purchaseService, receiptEditService, receiptService, salaryEditService, salaryService, saleEditService, saleReturnService, saleService, settingService, transactionService } from "../../services";
import { adminProcedure, countAdmin, protectedProcedure, publicProcedure, router } from "../../trpc";
import { limitSaves, onceFor } from "../../guards";

// History: every past transaction of every type (staff: only their own), one in full, and cancelling one (the admin
// only)
const historyRouter = router({
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions", tags: ["transactions"] } })
    .input(listTransactionsInputModel)
    .output(z.array(transactionSummaryModel))
    .query(({ ctx, input }) => transactionService.list(input, ctx.session.user)),

  // the months it can be narrowed to
  months: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/months", tags: ["transactions"] } })
    .input(z.void())
    .output(z.array(historyMonthModel))
    .query(({ ctx }) => transactionService.months(ctx.session.user)),

  get: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/{id}", tags: ["transactions"] } })
    .input(transactionIdInputModel)
    .output(transactionModel)
    .query(({ ctx, input }) => transactionService.get(input, ctx.session.user)),

  // reverses it with entries dated today; the number is kept and it's marked cancelled with the reason
  cancel: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/{id}/cancel", tags: ["transactions"] } })
    .input(cancelTransactionInputModel)
    .output(transactionModel)
    .mutation(async ({ ctx, input }) => {
      const cancelled = await transactionService.cancel(input, ctx.session.user);
      storeDocumentsSoon();
      return cancelled;
    }),

  // the GST documents kept for it, newest version first
  documents: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/{transactionId}/documents", tags: ["transactions"] } })
    .input(storedDocumentsInputModel)
    .output(z.array(storedDocumentModel))
    .query(({ input }) => documentService.list(input)),
});

// sales: goods going out for cash or on credit, recorded by the admin or staff
const saleRouter = router({
  create: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/sales", tags: ["transactions"] } })
    .input(createSaleInputModel)
    .output(savedSaleModel)
    .mutation(async ({ ctx, input }) => {
      // only the admin adds a customer while recording one
      if (input.newCustomer && ctx.session.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the admin adds customers." });
      // and a UPI ID to one of our accounts
      if (input.bankUpiIds?.length && ctx.session.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the admin adds a UPI ID." });
      // one from a stock count's Resolve: by the admin signed in to the stock count
      if (input.stockCountLineId) await countAdmin(ctx.session.sessionId);
      // dated today or before (staff a few days back at most), within the user's saves a minute, and once per form
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return saleService.create(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // a sale as its edit form opens it (the admin's)
  forEdit: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sales/{transactionId}/edit", tags: ["transactions"] } })
    .input(saleIdInputModel)
    .output(saleForEditModel)
    .query(({ input }) => saleEditService.forEdit(input)),

  // an edit saved (the admin's): dated today or before, within the saves a minute, once per form
  edit: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/sales/{transactionId}/edit", tags: ["transactions"] } })
    .input(editSaleInputModel)
    .output(savedSaleModel)
    .mutation(({ ctx, input }) => {
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return saleEditService.edit(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // a saved sale for its success page
  get: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sales/{transactionId}", tags: ["transactions"] } })
    .input(saleIdInputModel)
    .output(saleSummaryModel)
    .query(({ input }) => saleService.get(input)),

  // a sale as its tax invoice
  invoice: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sales/{transactionId}/invoice", tags: ["transactions"] } })
    .input(saleIdInputModel)
    .output(saleInvoiceModel)
    .query(({ input }) => saleService.invoice(input)),

  // the key for the invoice's link, sent to the customer on WhatsApp
  shareKey: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sales/{transactionId}/share-key", tags: ["transactions"] } })
    .input(saleIdInputModel)
    .output(saleShareKeyModel)
    .query(({ input }) => ({ key: saleKey(input.transactionId) })),

  // the invoice from a shared link, for the customer: no login, only with the key from that link
  shared: publicProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sales/{transactionId}/shared", tags: ["transactions"] } })
    .input(sharedSaleInputModel)
    .output(saleInvoiceModel)
    .query(({ input }) => {
      if (!opensSale(input.transactionId, input.key)) throw new TRPCError({ code: "NOT_FOUND", message: "Sale not found." });
      return saleService.invoice({ transactionId: input.transactionId });
    }),

  // where a cash sale goes unless changed: our place of business
  placeOfBusiness: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sales/place-of-business", tags: ["transactions"] } })
    .input(z.void())
    .output(placeOfBusinessModel)
    .query(() => settingService.get("placeOfBusiness")),
});

// receipts: money coming in, recorded by the admin or staff
// purchases: goods coming in from a supplier, for cash or on credit, recorded by the admin or staff
const purchaseRouter = router({
  // a purchase as its edit form opens it (the admin's)
  forEdit: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/purchases/{transactionId}/edit", tags: ["transactions"] } })
    .input(purchaseIdInputModel)
    .output(purchaseForEditModel)
    .query(({ input }) => purchaseEditService.forEdit(input)),

  // an edit saved (the admin's): dated today or before, within the saves a minute, once per form
  edit: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/purchases/{transactionId}/edit", tags: ["transactions"] } })
    .input(editPurchaseInputModel)
    .output(savedPurchaseModel)
    .mutation(({ ctx, input }) => {
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return purchaseEditService.edit(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  create: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/purchases", tags: ["transactions"] } })
    .input(createPurchaseInputModel)
    .output(savedPurchaseModel)
    .mutation(async ({ ctx, input }) => {
      // only the admin adds a supplier or a product while recording one
      if (input.newSupplier && ctx.session.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the admin adds suppliers." });
      // one from a stock count's Resolve: by the admin signed in to the stock count
      if (input.stockCountLineId) await countAdmin(ctx.session.sessionId);
      if (input.newProducts.length + input.makeActive.length > 0 && ctx.session.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the admin adds products." });
      // dated today or before (staff a few days back at most), within the user's saves a minute, and once per form
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return purchaseService.create(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // a purchase as it was recorded
  get: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/purchases/{transactionId}", tags: ["transactions"] } })
    .input(purchaseIdInputModel)
    .output(purchaseModel)
    .query(({ input }) => purchaseService.get(input)),

  // the supplier's bill (photo or PDF) attached or changed after saving
  attachBill: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/purchases/{transactionId}/bill", tags: ["transactions"] } })
    .input(attachBillInputModel)
    .output(purchaseModel)
    .mutation(({ input }) => purchaseService.attachBill(input)),

  // Auto fill: an uploaded bill read by Gemini, its supplier and products matched to ours (nothing is saved)
  readBill: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/purchases/read-bill", tags: ["transactions"] } })
    .input(readBillInputModel)
    .output(billReadModel)
    .mutation(({ ctx, input }) => {
      limitSaves(ctx.session.user.id);
      return billReaderService.read(input);
    }),
});

const receiptRouter = router({
  create: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/receipts", tags: ["transactions"] } })
    .input(createReceiptInputModel)
    .output(savedReceiptModel)
    .mutation(({ ctx, input }) => {
      // only the admin adds a new ledger while recording one
      if ((input.newLedger || input.newParty || input.newBuyer) && ctx.session.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the admin adds ledgers." });
      // and only the admin adds a UPI ID to our bank account (its QR is what customers pay into)
      if (input.bankUpiIds.length > 0 && ctx.session.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the admin adds UPI IDs." });
      // dated today or before (staff a few days back at most), within the user's saves a minute, and once per form
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return receiptService.create(input, ctx.session.user);
      };
      return (input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save()).then((r) =>
        ctx.session.user.role === "admin" ? r : { ...r, balances: null },
      );
    }),

  // a receipt as its edit form opens it (the admin's)
  forEdit: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/receipts/{transactionId}/edit", tags: ["transactions"] } })
    .input(receiptIdInputModel)
    .output(receiptForEditModel)
    .query(({ input }) => receiptEditService.forEdit(input)),

  // an edit saved (the admin's): dated today or before, within the saves a minute, once per form
  edit: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/receipts/{transactionId}/edit", tags: ["transactions"] } })
    .input(editReceiptInputModel)
    .output(z.object({ transactionId: z.string().uuid() }))
    .mutation(({ ctx, input }) => {
      checkDate(input.receipt.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return receiptEditService.edit(input, ctx.session.user);
      };
      return input.receipt.saveKey ? onceFor(ctx.session.user.id, input.receipt.saveKey, save) : save();
    }),

  // the ledgers it moved with their balances now, for the page after a save; the admin's only (staff never see
  // balances, so they get none)
  balances: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/receipts/{transactionId}/balances", tags: ["transactions"] } })
    .input(receiptIdInputModel)
    .output(z.array(ledgerSummaryModel).nullable())
    .query(({ ctx, input }) => (ctx.session.user.role === "admin" ? receiptService.balances(input) : null)),

  // its details and voucher: for staff too (no balances in it)
  get: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/receipts/{transactionId}", tags: ["transactions"] } })
    .input(receiptIdInputModel)
    .output(receiptModel)
    .query(({ input }) => receiptService.get(input)),

  // the key for its voucher's link, to share it with the customer on WhatsApp
  shareKey: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/receipts/{transactionId}/share-key", tags: ["transactions"] } })
    .input(receiptIdInputModel)
    .output(receiptShareKeyModel)
    .query(({ input }) => ({ key: voucherKey(input.transactionId) })),

  // its voucher from a shared link, for the customer: no login, only with the key from that link
  shared: publicProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/receipts/{transactionId}/shared", tags: ["transactions"] } })
    .input(sharedReceiptInputModel)
    .output(receiptModel)
    .query(({ input }) => {
      if (!opensVoucher(input.transactionId, input.key)) throw new TRPCError({ code: "NOT_FOUND", message: "Receipt not found." });
      return receiptService.get({ transactionId: input.transactionId });
    }),
});

// payments: money going out, recorded by the admin or staff
const paymentRouter = router({
  create: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/payments", tags: ["transactions"] } })
    .input(createPaymentInputModel)
    .output(savedPaymentModel)
    .mutation(({ ctx, input }) => {
      // only the admin adds a new ledger or party while recording one
      if ((input.newLedger || input.newParty || input.newPayee) && ctx.session.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the admin adds ledgers." });
      // dated today or before (staff a few days back at most), within the user's saves a minute, and once per form
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return paymentService.create(input, ctx.session.user);
      };
      return (input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save()).then((p) => {
        if (p.rcm) storeDocumentsSoon();
        return ctx.session.user.role === "admin" ? p : { ...p, balances: null };
      });
    }),

  // a payment as its edit form opens it (the admin's)
  forEdit: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/payments/{transactionId}/edit", tags: ["transactions"] } })
    .input(paymentIdInputModel)
    .output(paymentForEditModel)
    .query(({ input }) => paymentEditService.forEdit(input)),

  // an edit saved (the admin's): dated today or before, within the saves a minute, once per form
  edit: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/payments/{transactionId}/edit", tags: ["transactions"] } })
    .input(editPaymentInputModel)
    .output(z.object({ transactionId: z.string().uuid() }))
    .mutation(({ ctx, input }) => {
      checkDate(input.payment.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return paymentEditService.edit(input, ctx.session.user);
      };
      return (input.payment.saveKey ? onceFor(ctx.session.user.id, input.payment.saveKey, save) : save()).then((r) => {
        storeDocumentsSoon();
        return r;
      });
    }),

  // cash and the bank accounts it can come from, with what each holds (the admin's only)
  sources: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/payments/sources", tags: ["transactions"] } })
    .output(paymentSourcesModel)
    .query(({ ctx }) => paymentService.sources(ctx.session.user.role === "admin")),

  // whether an amount can be paid from cash or bank accounts: never more than each holds today. The form's own check,
  // not in the API docs: its list of more accounts can't go in a GET address
  fits: protectedProcedure
    .input(paymentFitsInputModel)
    .output(z.object({ fits: z.boolean() }))
    .query(({ input }) => paymentService.fits(input)),

  // the cash already paid that day to the same person, for the cash limit warning (section 40A(3))
  cashToday: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/payments/cash-today", tags: ["transactions"] } })
    .input(cashTodayInputModel)
    .output(z.object({ paid: z.number() }))
    .query(({ input }) => paymentService.cashToday(input)),

  // (not in the OpenAPI document: its GST is an object, which a GET's query string can't carry)
  // an expense's tax as it's filled in: TDS on rent, contract work or brokerage, and reverse-charge GST on rent from a
  // landlord without a GSTIN; the website works both out, never typed
  expenseTax: protectedProcedure
    .input(expenseTaxInputModel)
    .output(expenseTaxModel)
    .query(({ input }) => paymentService.expenseTax(input)),

  // TDS on a loan's interest as it's filled in; the website works it out, never typed
  interestTds: protectedProcedure
    .input(interestTdsInputModel)
    .output(interestTdsModel)
    .query(({ input }) => paymentService.interestTds(input)),

  // a supplier's TDS for a payment being filled in: the website works it out (section 194Q), never typed
  supplierTds: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/payments/supplier-tds", tags: ["transactions"] } })
    .input(supplierTdsInputModel)
    .output(supplierTdsModel)
    .query(({ input }) => paymentService.supplierTds(input)),

  // the ledgers it moved with their balances now, for the page after a save; the admin's only
  balances: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/payments/{transactionId}/balances", tags: ["transactions"] } })
    .input(paymentIdInputModel)
    .output(z.array(ledgerSummaryModel).nullable())
    .query(({ ctx, input }) => (ctx.session.user.role === "admin" ? paymentService.balances(input) : null)),

  // its details and voucher: for staff too (no balances in it)
  get: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/payments/{transactionId}", tags: ["transactions"] } })
    .input(paymentIdInputModel)
    .output(paymentModel)
    .query(({ input }) => paymentService.get(input)),

  // the key for its voucher's link, to share it with the party on WhatsApp
  shareKey: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/payments/{transactionId}/share-key", tags: ["transactions"] } })
    .input(paymentIdInputModel)
    .output(paymentShareKeyModel)
    .query(({ input }) => ({ key: voucherKey(input.transactionId) })),

  // its voucher from a shared link, for the party: no login, only with the key from that link
  shared: publicProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/payments/{transactionId}/shared", tags: ["transactions"] } })
    .input(sharedPaymentInputModel)
    .output(paymentModel)
    .query(({ input }) => {
      if (!opensVoucher(input.transactionId, input.key)) throw new TRPCError({ code: "NOT_FOUND", message: "Payment not found." });
      return paymentService.get({ transactionId: input.transactionId });
    }),
});

// dues: what's owed both ways (debtors, creditors, loans given and taken), and old ones from before the app
const dueRouter = router({
  // one kind's totals and each party's open dues, for /dues; the admin only
  list: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/dues", tags: ["transactions"] } })
    .input(listDuesInputModel)
    .output(duesBoardModel)
    .query(({ input }) => dueService.list(input)),

  // one party's dues page: its dues of one kind, what settled them, its pace; the admin only
  party: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/dues/party", tags: ["transactions"] } })
    .input(partyDuesInputModel)
    .output(partyDuesModel)
    .query(({ input }) => dueService.party(input)),

  // the open loans of one kind, for a receipt or payment to name the one it repays or pays interest on
  openLoans: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/dues/loans", tags: ["transactions"] } })
    .input(openLoansInputModel)
    .output(z.array(dueModel))
    .query(({ input }) => dueService.openLoans(input)),

  // a due from before the app, posted against Capital; the admin only
  addOld: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/dues/old", tags: ["transactions"] } })
    .input(addOldDueInputModel)
    .output(dueModel)
    .mutation(({ ctx, input }) => dueService.addOld(input, ctx.session.user)),

  // an open loan's terms changed, from now on; the admin only
  updateTerms: adminProcedure
    .meta({ openapi: { method: "PATCH", path: "/transactions/dues/loans/terms", tags: ["transactions"] } })
    .input(updateLoanTermsInputModel)
    .output(dueModel)
    .mutation(({ input }) => dueService.updateTerms(input)),
});

// money between cash and our bank accounts, recorded by the admin or staff: what every kind has, under its own path:
// cash and the accounts with their balances now (the admin's only), and its details (for staff too, no balances)
const contraReads = (kind: ContraKind) => {
  const path = `/transactions/${kind}s` as const;
  return {
    balances: protectedProcedure
      .meta({ openapi: { method: "GET", path: `${path}/{transactionId}/balances`, tags: ["transactions"] } })
      .input(contraIdInputModel)
      .output(z.array(ledgerSummaryModel).nullable())
      .query(({ ctx, input }) => (ctx.session.user.role === "admin" ? contraService.balances(input) : null)),

    get: protectedProcedure
      .meta({ openapi: { method: "GET", path: `${path}/{transactionId}`, tags: ["transactions"] } })
      .input(contraIdInputModel)
      .output(contraModel)
      .query(({ input }) => contraService.get(kind, input)),
  };
};

// a save's guards: dated today or before (staff a few days back at most), within the user's saves a minute, once per
// form; balances only for the admin
const saveContra = <T extends { saveKey: string | null; dateTime: Date }>(
  user: { id: string; role: string; name: string },
  input: T,
  save: () => Promise<{ balances: unknown }>,
) => {
  checkDate(input.dateTime, user.role);
  const run = () => {
    limitSaves(user.id);
    return save();
  };
  return (input.saveKey ? onceFor(user.id, input.saveKey, run) : run()).then((c) => (user.role === "admin" ? c : { ...c, balances: null }));
};

// a deposit (cash into a bank account) or a withdrawal (cash out of one)
const contraRouter = (kind: "deposit" | "withdrawal") =>
  router({
    create: protectedProcedure
      .meta({ openapi: { method: "POST", path: `/transactions/${kind}s`, tags: ["transactions"] } })
      .input(createContraInputModel)
      .output(savedContraModel)
      .mutation(({ ctx, input }) => saveContra(ctx.session.user, input, () => contraService.create(kind, input, ctx.session.user)) as ReturnType<typeof contraService.create>),
    ...contraReads(kind),

    // one as its edit form opens it (the admin's)
    forEdit: adminProcedure
      .meta({ openapi: { method: "GET", path: `/transactions/${kind}s/{transactionId}/edit`, tags: ["transactions"] } })
      .input(contraIdInputModel)
      .output(contraForEditModel)
      .query(({ input }) => contraEditService.forEdit(kind, input)),

    // an edit saved (the admin's): dated today or before, within the saves a minute, once per form
    edit: adminProcedure
      .meta({ openapi: { method: "POST", path: `/transactions/${kind}s/{transactionId}/edit`, tags: ["transactions"] } })
      .input(editContraInputModel)
      .output(z.object({ transactionId: z.string().uuid() }))
      .mutation(({ ctx, input }) => {
        checkDate(input.contra.dateTime, ctx.session.user.role);
        const save = () => {
          limitSaves(ctx.session.user.id);
          return contraEditService.edit(kind, input, ctx.session.user);
        };
        return input.contra.saveKey ? onceFor(ctx.session.user.id, input.contra.saveKey, save) : save();
      }),
  });

// a transfer: from one of our bank accounts to another
const transferRouter = router({
  create: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/transfers", tags: ["transactions"] } })
    .input(createTransferInputModel)
    .output(savedContraModel)
    .mutation(({ ctx, input }) => saveContra(ctx.session.user, input, () => contraService.transfer(input, ctx.session.user)) as ReturnType<typeof contraService.transfer>),
  ...contraReads("transfer"),

  // one as its edit form opens it (the admin's)
  forEdit: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/transfers/{transactionId}/edit", tags: ["transactions"] } })
    .input(contraIdInputModel)
    .output(contraForEditModel)
    .query(({ input }) => contraEditService.forEdit("transfer", input)),

  // an edit saved (the admin's): dated today or before, within the saves a minute, once per form
  edit: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/transfers/{transactionId}/edit", tags: ["transactions"] } })
    .input(editTransferInputModel)
    .output(z.object({ transactionId: z.string().uuid() }))
    .mutation(({ ctx, input }) => {
      checkDate(input.transfer.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return contraEditService.editTransfer(input, ctx.session.user);
      };
      return input.transfer.saveKey ? onceFor(ctx.session.user.id, input.transfer.saveKey, save) : save();
    }),
});

// drawings: what the owner takes out for themselves, money (cash or a bank account) or goods (from the godowns at
// cost); the admin's only. Dated today or before, within the user's saves a minute, once per form
const drawingRouter = router({
  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/drawings", tags: ["transactions"] } })
    .input(createDrawingInputModel)
    .output(savedDrawingModel)
    .mutation(({ ctx, input }) => {
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return drawingService.create(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // one as its edit form opens it (the admin's)
  forEdit: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/drawings/{transactionId}/edit", tags: ["transactions"] } })
    .input(drawingIdInputModel)
    .output(drawingForEditModel)
    .query(({ input }) => drawingEditService.forEdit(input)),

  // an edit saved (the admin's): dated today or before, within the saves a minute, once per form
  edit: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/drawings/{transactionId}/edit", tags: ["transactions"] } })
    .input(editDrawingInputModel)
    .output(z.object({ transactionId: z.string().uuid() }))
    .mutation(({ ctx, input }) => {
      checkDate(input.drawing.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return drawingEditService.edit(input, ctx.session.user);
      };
      return input.drawing.saveKey ? onceFor(ctx.session.user.id, input.drawing.saveKey, save) : save();
    }),

  get: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/drawings/{transactionId}", tags: ["transactions"] } })
    .input(drawingIdInputModel)
    .output(drawingModel)
    .query(({ input }) => drawingService.get(input)),
});

// Others: a journal entry for anything no other page covers; the admin's only
const otherRouter = router({
  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/others", tags: ["transactions"] } })
    .input(createOtherInputModel)
    .output(savedOtherModel)
    .mutation(({ ctx, input }) => saveContra(ctx.session.user, input, () => otherService.create(input, ctx.session.user)) as ReturnType<typeof otherService.create>),

  // the ledgers it can use: our own heads only, with their balances
  ledgers: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/others/ledgers", tags: ["transactions"] } })
    .output(z.array(journalLedgerModel))
    .query(() => accountsService.journalLedgers()),

  // whether a ledger already has a new one's name (cash and banks too)
  nameUsed: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/others/name-used", tags: ["transactions"] } })
    .input(z.object({ name: z.string().trim().min(1).max(150) }))
    .output(z.boolean())
    .query(({ input }) => otherService.nameUsed(input.name)),

  balances: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/others/{transactionId}/balances", tags: ["transactions"] } })
    .input(otherIdInputModel)
    .output(z.array(ledgerSummaryModel))
    .query(({ input }) => otherService.balances(input)),

  get: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/others/{transactionId}", tags: ["transactions"] } })
    .input(otherIdInputModel)
    .output(otherModel)
    .query(({ input }) => otherService.get(input)),

  // a journal entry, an old due added or a bad debt written off, as History shows it: each line with what it is and
  // the loans or dues it made or settled
  voucher: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/others/{transactionId}/voucher", tags: ["transactions"] } })
    .input(otherIdInputModel)
    .output(otherVoucherModel)
    .query(({ input }) => otherService.voucher(input)),

  // one as its edit form opens it (a journal entry, an old due or a bad debt)
  forEdit: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/others/{transactionId}/edit", tags: ["transactions"] } })
    .input(otherIdInputModel)
    .output(otherForEditModel)
    .query(({ input }) => otherEditService.forEdit(input)),

  // an edit saved: dated today or before, within the saves a minute, once per form
  edit: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/others/{transactionId}/edit", tags: ["transactions"] } })
    .input(editOtherInputModel)
    .output(z.object({ transactionId: z.string().uuid() }))
    .mutation(({ ctx, input }) => {
      checkDate(input.other.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return otherEditService.edit(input, ctx.session.user);
      };
      return input.other.saveKey ? onceFor(ctx.session.user.id, input.other.saveKey, save) : save();
    }),
});

// salary: what each employee is owed, and paying them (a month's salary or an advance); the admin's only. Months are
// posted by the jobs on each pay day
const salaryRouter = router({
  employees: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/salaries/employees", tags: ["transactions"] } })
    .output(z.array(salaryEmployeeModel))
    .query(() => salaryService.employees()),

  pay: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/salaries", tags: ["transactions"] } })
    .input(paySalaryInputModel)
    .output(salaryPaymentModel)
    .mutation(({ ctx, input }) => {
      // dated today or before, within the user's saves a minute, and once per form
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return salaryService.pay(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // salary to many employees in one save: a transaction each
  payAll: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/salaries/many", tags: ["transactions"] } })
    .input(paySalariesInputModel)
    .output(z.array(salaryPaymentModel))
    .mutation(({ ctx, input }) => {
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return salaryService.payAll(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  get: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/salaries/{transactionId}", tags: ["transactions"] } })
    .input(salaryIdInputModel)
    .output(salaryPaymentModel)
    .query(({ input }) => salaryService.get(input)),

  // a salary or advance as its edit form opens it (the admin's)
  forEdit: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/salaries/{transactionId}/edit", tags: ["transactions"] } })
    .input(salaryIdInputModel)
    .output(salaryForEditModel)
    .query(({ input }) => salaryEditService.forEdit(input)),

  // editing it: the amount (and a salary's advance set off), where it's paid from, the day within its month, the remarks
  edit: adminProcedure
    .meta({ openapi: { method: "PUT", path: "/transactions/salaries/{transactionId}", tags: ["transactions"] } })
    .input(editSalaryInputModel)
    .output(z.object({ transactionId: z.string().uuid() }))
    .mutation(({ ctx, input }) => {
      limitSaves(ctx.session.user.id);
      return salaryEditService.edit(input, ctx.session.user);
    }),

  // a salary or advance as History shows it: who, the months it paid, where from
  voucher: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/salaries/{transactionId}/voucher", tags: ["transactions"] } })
    .input(salaryIdInputModel)
    .output(salaryVoucherModel)
    .query(({ input }) => salaryService.voucher(input)),
});

// sale returns: goods back against a saved sale, refunded or exchanged for a new sale (the admin's)
const saleReturnRouter = router({
  // a sale as the return form opens it
  forReturn: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sales/{transactionId}/return", tags: ["transactions"] } })
    .input(saleIdInputModel)
    .output(saleForReturnModel)
    .query(({ input }) => saleReturnService.forReturn(input)),

  // a refund saved: dated today or before, within the saves a minute, once per form
  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/sale-returns", tags: ["transactions"] } })
    .input(createSaleReturnInputModel)
    .output(savedSaleReturnModel)
    .mutation(({ ctx, input }) => {
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return saleReturnService.create(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // an exchange saved: the return and its new sale together
  exchange: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/sale-returns/exchange", tags: ["transactions"] } })
    .input(exchangeInputModel)
    .output(savedSaleReturnModel)
    .mutation(({ ctx, input }) => {
      checkDate(input.saleReturn.dateTime, ctx.session.user.role);
      checkDate(input.sale.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return saleReturnService.exchange(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // a return's items replaced later, still to go out
  pending: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sale-returns/{transactionId}/pending", tags: ["transactions"] } })
    .input(saleReturnIdInputModel)
    .output(pendingSaleReplacementModel)
    .query(({ input }) => saleReturnService.pending(input)),

  // replaced packs going out later (a sale to the customer): dated today or before
  send: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/sale-returns/{returnTransactionId}/send", tags: ["transactions"] } })
    .input(sendReplacementInputModel)
    .output(savedSaleModel)
    .mutation(({ ctx, input }) => {
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return saleReturnService.send(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // a return as its credit note
  creditNote: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sale-returns/{transactionId}/credit-note", tags: ["transactions"] } })
    .input(saleReturnIdInputModel)
    .output(creditNoteModel)
    .query(({ input }) => saleReturnService.creditNote(input)),

  // the key for the credit note's link, sent to the customer on WhatsApp
  shareKey: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sale-returns/{transactionId}/share-key", tags: ["transactions"] } })
    .input(saleReturnIdInputModel)
    .output(z.object({ key: z.string() }))
    .query(({ input }) => ({ key: noteKey(input.transactionId) })),

  // the credit note from a shared link, for the customer: no login, only with the key from that link
  shared: publicProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/sale-returns/{transactionId}/shared", tags: ["transactions"] } })
    .input(z.object({ transactionId: z.string().uuid(), key: z.string().min(1).max(64) }))
    .output(creditNoteModel)
    .query(({ input }) => {
      if (!opensNote(input.transactionId, input.key)) throw new TRPCError({ code: "NOT_FOUND", message: "Credit note not found." });
      return saleReturnService.creditNote({ transactionId: input.transactionId });
    }),
});

// purchase returns: goods back to the supplier against a saved purchase, refunded or replaced (the admin's)
const purchaseReturnRouter = router({
  // a purchase as the return form opens it
  forReturn: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/purchases/{transactionId}/return", tags: ["transactions"] } })
    .input(purchaseReturnIdInputModel)
    .output(purchaseForReturnModel)
    .query(({ input }) => purchaseReturnService.forReturn(input)),

  // a return saved: dated today or before, within the saves a minute, once per form
  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/purchase-returns", tags: ["transactions"] } })
    .input(createPurchaseReturnInputModel)
    .output(savedPurchaseReturnModel)
    .mutation(({ ctx, input }) => {
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return purchaseReturnService.create(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // a return's replaced items still to come
  pending: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/purchase-returns/{transactionId}/pending", tags: ["transactions"] } })
    .input(purchaseReturnIdInputModel)
    .output(pendingReplacementModel)
    .query(({ input }) => purchaseReturnService.pending(input)),

  // replaced packs coming on the supplier's new invoice (a purchase): dated today or before
  receive: adminProcedure
    .meta({ openapi: { method: "POST", path: "/transactions/purchase-returns/{returnTransactionId}/receive", tags: ["transactions"] } })
    .input(receiveReplacementInputModel)
    .output(receivedReplacementModel)
    .mutation(({ ctx, input }) => {
      checkDate(input.dateTime, ctx.session.user.role);
      const save = () => {
        limitSaves(ctx.session.user.id);
        return purchaseReturnService.receive(input, ctx.session.user);
      };
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // a return as our debit note
  debitNote: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/purchase-returns/{transactionId}/debit-note", tags: ["transactions"] } })
    .input(purchaseReturnIdInputModel)
    .output(debitNoteModel)
    .query(({ input }) => purchaseReturnService.debitNote(input)),

  // the key for the debit note's link, sent to the supplier on WhatsApp
  shareKey: adminProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/purchase-returns/{transactionId}/share-key", tags: ["transactions"] } })
    .input(purchaseReturnIdInputModel)
    .output(z.object({ key: z.string() }))
    .query(({ input }) => ({ key: noteKey(input.transactionId) })),

  // the debit note from a shared link, for the supplier: no login, only with the key from that link
  shared: publicProcedure
    .meta({ openapi: { method: "GET", path: "/transactions/purchase-returns/{transactionId}/shared", tags: ["transactions"] } })
    .input(z.object({ transactionId: z.string().uuid(), key: z.string().min(1).max(64) }))
    .output(debitNoteModel)
    .query(({ input }) => {
      if (!opensNote(input.transactionId, input.key)) throw new TRPCError({ code: "NOT_FOUND", message: "Debit note not found." });
      return purchaseReturnService.debitNote({ transactionId: input.transactionId });
    }),
});

export const transactionsRouter = router({
  history: historyRouter,
  sale: saleRouter,
  saleReturn: saleReturnRouter,
  purchase: purchaseRouter,
  purchaseReturn: purchaseReturnRouter,
  receipt: receiptRouter,
  payment: paymentRouter,
  deposit: contraRouter("deposit"),
  withdrawal: contraRouter("withdrawal"),
  transfer: transferRouter,
  drawing: drawingRouter,
  other: otherRouter,
  salary: salaryRouter,
  due: dueRouter,
});
