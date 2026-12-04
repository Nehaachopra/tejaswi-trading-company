// a plain ledger (not a bank account's, a lender's or a party's) is never named after a bank: a bank goes in as a bank
// account or a lender. Caught: a listed bank's full name anywhere in it (HDFC Bank, Bank of Baroda Hiriyur) and the
// short names banks go by (SBI, HDFC, Canara) as words of their own. Bank charges, Bank interest stay allowed.
// The ledger name popup in the web app keeps the same list (components/transaction/shared/ledger-name.ts)
const FULL = [
  "state bank of india", "bank of baroda", "bank of india", "bank of maharashtra", "canara bank", "central bank of india",
  "indian bank", "indian overseas bank", "punjab and sind bank", "punjab national bank", "uco bank", "union bank of india",
  "axis bank", "bandhan bank", "csb bank", "city union bank", "dcb bank", "dhanlaxmi bank", "federal bank", "hdfc bank",
  "icici bank", "idbi bank", "idfc first bank", "indusind bank", "jammu and kashmir bank", "karnataka bank",
  "karur vysya bank", "kotak mahindra bank", "nainital bank", "rbl bank", "south indian bank", "tamilnad mercantile bank",
  "yes bank", "au small finance bank", "capital small finance bank", "equitas small finance bank", "esaf small finance bank",
  "jana small finance bank", "north east small finance bank", "shivalik small finance bank", "suryoday small finance bank",
  "ujjivan small finance bank", "unity small finance bank", "utkarsh small finance bank", "airtel payments bank",
  "fino payments bank", "india post payments bank", "jio payments bank", "nsdl payments bank", "paytm payments bank",
  "karnataka gramin bank", "karnataka vikas grameena bank", "karnataka state co op apex bank",
  "saraswat co op bank", "cosmos co op bank", "abhyudaya co op bank", "bharat co op bank",
  "janata sahakari bank", "tjsb sahakari bank", "shamrao vithal co op bank",
];
const SHORT = ["sbi", "hdfc", "icici", "pnb", "bob", "boi", "iob", "ubi", "idbi", "idfc", "kotak", "indusind", "canara", "axis", "uco", "rbl", "kvb"];

// lowercase words only, one space between ("Co-op." reads as "co op")
// (Co-operative and Co-op read the same)
const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `.replace(/ co operative /g, " co op ");

export const isBankName = (name: string) => {
  const w = words(name);
  return FULL.some((b) => w.includes(` ${b} `)) || SHORT.some((b) => w.includes(` ${b} `));
};
