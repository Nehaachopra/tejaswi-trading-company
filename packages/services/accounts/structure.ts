// the accounting structure the app creates itself (the one exception to "no seed data"):
// groups, the masters that hold one ledger per bank account, party or employee, and the fixed ledgers

export type GroupType = "asset" | "liability" | "income" | "expense" | "profit" | "loss";

// the six heads. Profit and Loss hold ledgers of their own (profit on selling machinery, a loss by theft) besides the
// result worked out from everything (see overview)
export const GROUPS: Record<GroupType, string> = {
  asset: "Asset",
  liability: "Liability",
  income: "Income",
  expense: "Expense",
  profit: "Profit",
  loss: "Loss",
};

export const MASTERS = {
  debtors: { group: "asset", name: "Debtors" },
  // parties who are both customer and supplier: one net ledger each
  debtorCreditors: { group: "asset", name: "Debtor-creditors" },
  bank: { group: "asset", name: "Bank" },
  creditors: { group: "liability", name: "Creditors" },
  employees: { group: "liability", name: "Employees" },
  // banks and NBFCs we took term loans from, one ledger each
  lenders: { group: "liability", name: "Bank loans" },
  // landlords, one ledger each: the rent owed to them
  rentPayable: { group: "liability", name: "Rent payable" },
  // people who lend to us (not banks or NBFCs, which are Bank loans), one ledger each
  personalLenders: { group: "liability", name: "Lenders" },
  // brokers we pay brokerage, one ledger each
  agents: { group: "liability", name: "Agents" },
  // parties with no sale or purchase yet (added from a receipt or in Entities); their first sale or purchase moves
  // them to Debtors or Creditors
  parties: { group: "asset", name: "Parties" },
} as const satisfies Record<string, { group: GroupType; name: string }>;

export type MasterKey = keyof typeof MASTERS;

// names are stored in lowercase (screens show them in the reader's language, by key)
export const LEDGERS = {
  cash: { group: "asset", name: "cash" },
  inputCgst: { group: "asset", name: "input cgst" },
  inputSgst: { group: "asset", name: "input sgst" },
  inputIgst: { group: "asset", name: "input igst" },
  // TDS customers deduct from us (it was "tds receivable": renamed in place, entries kept)
  tdsReceivable: { group: "asset", name: "tds", was: "tds receivable" },

  // GST collected, until it's paid
  outputCgst: { group: "liability", name: "output cgst payable" },
  outputSgst: { group: "liability", name: "output sgst payable" },
  outputIgst: { group: "liability", name: "output igst payable" },
  // reverse-charge GST owed, until it's paid; apart from output GST, which it never touches
  rcmCgstPayable: { group: "liability", name: "input cgst payable (rcm)" },
  rcmSgstPayable: { group: "liability", name: "input sgst payable (rcm)" },
  rcmIgstPayable: { group: "liability", name: "input igst payable (rcm)" },
  // TDS we deduct from others
  tdsPayable: { group: "liability", name: "tds payable" },
  tcs: { group: "liability", name: "tcs" },
  drawings: { group: "liability", name: "drawings" },
  // the other side of every opening balance
  capital: { group: "liability", name: "capital" },

  sale: { group: "income", name: "sale" },
  // goods sent back to a supplier take back what the purchase cost
  purchaseReturn: { group: "income", name: "purchase return" },
  discountReceived: { group: "income", name: "discount received" },
  scrapSale: { group: "income", name: "scrap sale" },
  insuranceClaim: { group: "income", name: "insurance claim" },
  interestReceived: { group: "income", name: "interest received" },
  // goods the owner takes home leave at cost through here (a drawing); kept under Income and listed under Expense too
  // (counted once, in Income)
  trading: { group: "income", name: "trading", alsoIn: "expense" },

  salary: { group: "expense", name: "salary" },
  purchase: { group: "expense", name: "purchase" },
  // goods a customer sends back take back what the sale earned
  saleReturn: { group: "expense", name: "sale return" },
  discountGiven: { group: "expense", name: "discount given" },
  // the paise between what a purchase's figures come to and the supplier's bill, rounded to the rupee
  roundOff: { group: "expense", name: "round off" },
  rent: { group: "expense", name: "rent" },
  // paid to truck owners: TDS as contract work, and no GST where there's no consignment note
  transport: { group: "expense", name: "transport" },
  // the other heads whose tax follows from what they are: people never pick a TDS type or a GST treatment for these
  labour: { group: "expense", name: "labour" },
  brokerage: { group: "expense", name: "brokerage" },
  professionalFees: { group: "expense", name: "professional fees" },
  legalFees: { group: "expense", name: "legal fees" },
  electricity: { group: "expense", name: "electricity" },
  wifi: { group: "expense", name: "wifi expense" },
  // the interest part of a loan we repay
  interestPaid: { group: "expense", name: "interest paid" },
  // what a debtor or a borrower will never pay, written off in Others (a loss; moved there with its entries on start)
  badDebts: { group: "loss", name: "bad debts" },
  // a stock count's mismatches, each at weighted average cost against Stock (an asset that gathers every count change,
  // so Trading takes them as one line): goods damaged, stolen or short for another reason (a loss, the input GST on
  // them reversed), or found over (a profit)
  stock: { group: "asset", name: "stock" },
  damagedGoods: { group: "loss", name: "damaged goods" },
  lossByTheft: { group: "loss", name: "loss by theft" },
  stockShortage: { group: "loss", name: "stock shortage" },
  stockExcess: { group: "profit", name: "stock excess" },
} as const satisfies Record<string, { group: GroupType; name: string; was?: string; alsoIn?: GroupType }>;

export type LedgerKey = keyof typeof LEDGERS;
