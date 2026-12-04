import { BANKS } from "~/components/account/bank/bank-list";

// a ledger's name as typed: letters, digits, spaces and & . - ( ) / only, up to 150 (ledgers.name)
export const ledgerName = (raw: string) =>
  raw
    .replace(/[^\p{L}\p{N} &.\-()/]/gu, "")
    .replace(/\s{2,}/g, " ")
    .slice(0, 150);

// never a bank's name (a bank is a bank account or a lender, not a plain ledger), as the server checks it: a listed
// bank's full name anywhere in it ("The" and a bracketed town left off) or a short name banks go by, as its own word.
// Bank charges, Bank interest stay allowed
// (Co-operative and Co-op read the same)
const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `.replace(/ co operative /g, " co op ");
const FULL = BANKS.map((b) => words(b.replace(/\(.*\)/, "").replace(/^the /i, "")));
const SHORT = ["sbi", "hdfc", "icici", "pnb", "bob", "boi", "iob", "ubi", "idbi", "idfc", "kotak", "indusind", "canara", "axis", "uco", "rbl", "kvb"].map((b) => ` ${b} `);
export const isBankName = (name: string) => {
  const w = words(name);
  return FULL.some((b) => w.includes(b)) || SHORT.some((b) => w.includes(b));
};
