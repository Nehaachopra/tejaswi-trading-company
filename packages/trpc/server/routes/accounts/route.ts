import { z } from "zod";

import {
  createLedgerInputModel,
  ledgerIdInputModel,
  ledgerModel,
  pickLedgersInputModel,
  pickedLedgerModel,
  groupTrendInputModel,
  groupTrendModel,
  ledgerTrendInputModel,
  headMonthsInputModel,
  overviewModel,
  trialBalanceModel,
  setLedgerActiveInputModel,
  ledgerDeletableModel,
  statementInputModel,
  statementModel,
  updateLedgerInputModel,
  groupLedgerModel,
  groupLedgersInputModel,
} from "@repo/services/accounts/model";
import {
  bankAccountIdInputModel,
  bankAccountModel,
  branchModel,
  branchSearchInputModel,
  ifscBranchModel,
  ifscInputModel,
  createBankAccountInputModel,
  listBankAccountsInputModel,
  setBankAccountActiveInputModel,
  updateBankAccountInputModel,
} from "@repo/services/bank/model";
import {
  newPartyInputModel,
  listPartiesInputModel,
  partyIdInputModel,
  partyModel,
  partySummaryModel,
  partyNameCheckInputModel,
  partyNameCheckModel,
  pinPlaceInputModel,
  pinPlaceModel,
  townPinInputModel,
  townPinModel,
  setPartyActiveInputModel,
  updatePartyInputModel,
} from "@repo/services/party/model";
import {
  landlordIdInputModel,
  landlordInputModel,
  landlordModel,
  landlordPickModel,
  listLandlordsInputModel,
  setLandlordActiveInputModel,
  updateLandlordInputModel,
} from "@repo/services/landlord/model";
import { rentedPlaceModel } from "@repo/services/godown/model";
import {
  lenderDetailModel,
  lenderIdInputModel,
  lenderInputModel,
  lenderModel,
  listLendersInputModel,
  setLenderActiveInputModel,
  updateLenderInputModel,
} from "@repo/services/lender/model";

import { accountsService, bankService, godownService, landlordService, lenderService, partyService } from "../../services";
import { adminProcedure, protectedProcedure, router } from "../../trpc";

// bank accounts: only the admin sees or changes them (and their balances)
const bankRouter = router({
  // the banks and their branches (from the IFSC dataset), for picking a branch without knowing its IFSC
  banks: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/banks/directory", tags: ["accounts"] } })
    .input(z.void())
    .output(z.array(z.string()))
    .query(() => bankService.banks()),

  ifsc: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/banks/directory/ifsc/{ifsc}", tags: ["accounts"] } })
    .input(ifscInputModel)
    .output(ifscBranchModel)
    .query(({ input }) => bankService.byIfsc(input)),

  branches: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/banks/directory/branches", tags: ["accounts"] } })
    .input(branchSearchInputModel)
    .output(z.array(branchModel))
    .query(({ input }) => bankService.branches(input)),

  // the active accounts money can go into or come from, for receipts and payments: names, and the UPI IDs a receipt's
  // QR can be paid to with the holder's name it shows (staff use it too; no balances here)
  pickable: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/banks/pickable", tags: ["accounts"] } })
    .input(z.void())
    .output(
      z.array(
        z.object({ id: z.string(), bankName: z.string(), last4: z.string(), accountType: z.string(), accountHolderName: z.string(), upiIds: z.array(z.string()) }),
      ),
    )
    .query(async () =>
      (await bankService.list({ includeInactive: false })).map((b) => ({
        id: b.id,
        bankName: b.bankName,
        last4: b.last4,
        accountType: b.accountType,
        accountHolderName: b.accountHolderName,
        upiIds: b.upiIds.map((u) => u.upiId),
      })),
    ),

  list: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/banks", tags: ["accounts"] } })
    .input(listBankAccountsInputModel)
    .output(z.array(bankAccountModel))
    .query(({ input }) => bankService.list(input)),

  get: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/banks/{id}", tags: ["accounts"] } })
    .input(bankAccountIdInputModel)
    .output(bankAccountModel)
    .query(({ input }) => bankService.get(input)),

  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/accounts/banks", tags: ["accounts"] } })
    .input(createBankAccountInputModel)
    .output(bankAccountModel)
    .mutation(({ ctx, input }) => bankService.create(input, ctx.session.user)),

  update: adminProcedure
    .meta({ openapi: { method: "PATCH", path: "/accounts/banks/{id}", tags: ["accounts"] } })
    .input(updateBankAccountInputModel)
    .output(bankAccountModel)
    .mutation(({ ctx, input }) => bankService.update(input, ctx.session.user)),

  // inactive only at a zero balance
  setActive: adminProcedure
    .meta({ openapi: { method: "POST", path: "/accounts/banks/{id}/active", tags: ["accounts"] } })
    .input(setBankAccountActiveInputModel)
    .output(bankAccountModel)
    .mutation(({ input }) => bankService.setActive(input)),
});

// customers, suppliers and parties who are both, for the admin (sales and purchases will pick from them)
const partyRouter = router({
  list: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/parties", tags: ["accounts"] } })
    .input(listPartiesInputModel)
    .output(z.array(partySummaryModel))
    .query(({ input }) => partyService.list(input)),

  get: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/parties/{id}", tags: ["accounts"] } })
    .input(partyIdInputModel)
    .output(partyModel)
    .query(({ input }) => partyService.get(input)),

  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/accounts/parties", tags: ["accounts"] } })
    .input(newPartyInputModel)
    .output(partyModel)
    .mutation(({ ctx, input }) => partyService.create(input, ctx.session.user)),

  update: adminProcedure
    .meta({ openapi: { method: "PATCH", path: "/accounts/parties/{id}", tags: ["accounts"] } })
    .input(updatePartyInputModel)
    .output(partyModel)
    .mutation(({ ctx, input }) => partyService.update(input, ctx.session.user)),

  // inactive only at a zero balance with no pending orders
  setActive: adminProcedure
    .meta({ openapi: { method: "POST", path: "/accounts/parties/{id}/active", tags: ["accounts"] } })
    .input(setPartyActiveInputModel)
    .output(partyModel)
    .mutation(({ input }) => partyService.setActive(input)),

  // before a party is added or renamed: the same name in the same town, and a free short name
  nameCheck: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/parties/name-check", tags: ["accounts"] } })
    .input(partyNameCheckInputModel)
    .output(partyNameCheckModel)
    .query(({ input }) => partyService.nameCheck(input)),

  // a PIN code already on a saved address: its town, district and state, filled into a new address
  pinPlace: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/parties/pin/{postalCode}", tags: ["accounts"] } })
    .input(pinPlaceInputModel)
    .output(pinPlaceModel)
    .query(({ input }) => partyService.pinPlace(input)),

  // a town already on a saved address: the PIN used with it, filled in when no PIN is typed
  townPin: adminProcedure
    .input(townPinInputModel)
    .output(townPinModel)
    .query(({ input }) => partyService.townPin(input)),
});

// the people we pay rent to, for the admin
const landlordRouter = router({
  list: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/landlords", tags: ["accounts"] } })
    .input(listLandlordsInputModel)
    .output(z.array(landlordModel))
    .query(({ input }) => landlordService.list(input)),

  // who can be picked on a rent payment, which staff record too: names only
  pick: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/landlords/pick", tags: ["accounts"] } })
    .output(z.array(landlordPickModel))
    .query(async ({ ctx }) => {
      const landlords = await landlordService.pick();
      return ctx.session.user.role === "admin" ? landlords : landlords.map((l) => ({ ...l, godowns: [] }));
    }),

  get: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/landlords/{id}", tags: ["accounts"] } })
    .input(landlordIdInputModel)
    .output(landlordModel)
    .query(({ input }) => landlordService.get(input)),

  // the godowns and offices rented from them, with the rent for a month, for Edit rent details
  places: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/landlords/{id}/places", tags: ["accounts"] } })
    .input(landlordIdInputModel)
    .output(z.array(rentedPlaceModel))
    .query(({ input }) => godownService.placesOf(input.id)),

  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/accounts/landlords", tags: ["accounts"] } })
    .input(landlordInputModel)
    .output(landlordModel)
    .mutation(({ input }) => landlordService.create(input)),

  update: adminProcedure
    .meta({ openapi: { method: "PATCH", path: "/accounts/landlords/{id}", tags: ["accounts"] } })
    .input(updateLandlordInputModel)
    .output(landlordModel)
    .mutation(({ ctx, input }) => landlordService.update(input, ctx.session.user)),

  // inactive only once no active godown is rented from them
  setActive: adminProcedure
    .meta({ openapi: { method: "POST", path: "/accounts/landlords/{id}/active", tags: ["accounts"] } })
    .input(setLandlordActiveInputModel)
    .output(landlordModel)
    .mutation(({ input }) => landlordService.setActive(input)),
});

// banks and NBFCs we took term loans from: added with a loan or in Entities; staff pick them on a loan received
const lenderRouter = router({
  list: protectedProcedure
    .input(listLendersInputModel)
    .output(z.array(lenderModel))
    .query(({ input }) => lenderService.list(input)),

  create: adminProcedure
    .input(lenderInputModel)
    .output(lenderModel)
    .mutation(({ input }) => lenderService.create(input)),

  update: adminProcedure
    .input(updateLenderInputModel)
    .output(lenderModel)
    .mutation(({ ctx, input }) => lenderService.update(input, ctx.session.user)),

  // one lender, with its opening balance
  get: adminProcedure
    .input(lenderIdInputModel)
    .output(lenderDetailModel)
    .query(({ input }) => lenderService.get(input)),

  // inactive only once it has no loan left to repay
  setActive: adminProcedure
    .input(setLenderActiveInputModel)
    .output(lenderModel)
    .mutation(({ input }) => lenderService.setActive(input)),
});

// any ledger and its statement, for the admin; ledgers of its own (a loan, other income, an expense head) added,
// renamed and made inactive, and any ledger's opening balance set
const ledgerRouter = router({
  // the ledgers a receipt can come from or a payment go to; staff record receipts and payments too, but only the
  // admin sees balances
  pickable: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/ledgers/pickable", tags: ["accounts"] } })
    .input(pickLedgersInputModel)
    .output(z.array(pickedLedgerModel))
    .query(async ({ ctx, input }) => {
      const ledgers = await accountsService.pickable(input);
      return ctx.session.user.role === "admin" ? ledgers : ledgers.map((l) => ({ ...l, balance: null }));
    }),

  // one ledger as the pick lists show it (a party's same name in the same town, picked by Use them)
  picked: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/ledgers/{id}/picked", tags: ["accounts"] } })
    .input(z.object({ id: z.string().uuid() }))
    .output(pickedLedgerModel.nullable())
    .query(async ({ ctx, input }) => {
      const ledger = await accountsService.pickedById(input.id);
      return ledger && ctx.session.user.role !== "admin" ? { ...ledger, balance: null } : ledger;
    }),

  // what one customer owes or has in advance, for the sale being made to them: the only balance staff see (none for
  // any other ledger)
  customerBalance: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/ledgers/{id}/customer-balance", tags: ["accounts"] } })
    .input(z.object({ id: z.string().uuid() }))
    .output(pickedLedgerModel.shape.balance)
    .query(async ({ input }) => {
      const ledger = await accountsService.pickedById(input.id);
      return ledger?.party?.types.includes("customer") ? ledger.balance : null;
    }),

  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/accounts/ledgers", tags: ["accounts"] } })
    .input(createLedgerInputModel)
    .output(ledgerModel)
    .mutation(({ input }) => accountsService.createLedger(input)),

  update: adminProcedure
    .meta({ openapi: { method: "PATCH", path: "/accounts/ledgers/{id}", tags: ["accounts"] } })
    .input(updateLedgerInputModel)
    .output(ledgerModel)
    .mutation(({ ctx, input }) => accountsService.updateLedger(input, ctx.session.user)),

  // only ledgers the admin added, at a zero balance
  setActive: adminProcedure
    .meta({ openapi: { method: "POST", path: "/accounts/ledgers/{id}/active", tags: ["accounts"] } })
    .input(setLedgerActiveInputModel)
    .output(ledgerModel)
    .mutation(({ input }) => accountsService.setLedgerActive(input)),

  // whether a ledger can be deleted, and if not why (for the hint under its Delete button)
  deletable: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/ledgers/{id}/deletable", tags: ["accounts"] } })
    .input(ledgerIdInputModel)
    .output(ledgerDeletableModel)
    .query(({ ctx, input }) => accountsService.ledgerDeletable(input.id, ctx.session.user)),

  // a ledger with no transactions, with the party, bank account or lender it belongs to
  delete: adminProcedure
    .meta({ openapi: { method: "DELETE", path: "/accounts/ledgers/{id}", tags: ["accounts"] } })
    .input(ledgerIdInputModel)
    .output(z.void())
    .mutation(({ ctx, input }) => accountsService.deleteLedger(input.id, ctx.session.user)),

  get: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/ledgers/{id}", tags: ["accounts"] } })
    .input(ledgerIdInputModel)
    .output(ledgerModel)
    .query(({ input }) => accountsService.ledger(input)),

  // the ledgers of a sub-group with no list of its own (bank loans, rent payable, employees)
  group: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/ledgers/group/{master}", tags: ["accounts"] } })
    .input(groupLedgersInputModel)
    .output(z.array(groupLedgerModel))
    .query(({ input }) => accountsService.groupLedgers(input)),

  statement: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/ledgers/{ledgerId}/statement", tags: ["accounts"] } })
    .input(statementInputModel)
    .output(statementModel)
    .query(({ input }) => accountsService.statement(input)),
});


export const accountsRouter = router({
  // /account: the six heads with their sub-groups, ledgers and totals
  overview: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts", tags: ["accounts"] } })
    .input(z.void())
    .output(overviewModel)
    .query(() => accountsService.overview()),

  // Statements → Trial balance: every ledger with a balance today, Debit and Credit, with their totals
  trialBalance: adminProcedure
    .meta({ openapi: { method: "GET", path: "/accounts/trial-balance", tags: ["accounts"] } })
    .input(z.void())
    .output(trialBalanceModel)
    .query(() => accountsService.trialBalance()),

  // a ledger group's balance at the close of each of its last few days, for its page's line
  groupTrend: adminProcedure
    .input(groupTrendInputModel)
    .output(groupTrendModel)
    .query(({ input }) => accountsService.groupTrend(input)),

  // one ledger's balance at the close of each of its last few days, for its page's line
  ledgerTrend: adminProcedure
    .input(ledgerTrendInputModel)
    .output(groupTrendModel)
    .query(({ input }) => accountsService.ledgerTrend(input)),

  // a head's balance at each month end from 1 April to this month, for its page's insights (Expense)
  headMonths: adminProcedure
    .input(headMonthsInputModel)
    .output(groupTrendModel)
    .query(({ input }) => accountsService.headMonths(input)),

  // a sub-group page's balance at each month end from 1 April to this month, for its insights when it has no towns
  groupMonths: adminProcedure
    .input(groupLedgersInputModel)
    .output(groupTrendModel)
    .query(({ input }) => accountsService.groupMonths(input)),

  bank: bankRouter,
  party: partyRouter,
  landlord: landlordRouter,
  lender: lenderRouter,
  ledger: ledgerRouter,
});
