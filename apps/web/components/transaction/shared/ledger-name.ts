// a ledger's name as typed: letters, digits, spaces and & . - ( ) / only, up to 150 (ledgers.name)
export const ledgerName = (raw: string) =>
  raw
    .replace(/[^\p{L}\p{N} &.\-()/]/gu, "")
    .replace(/\s{2,}/g, " ")
    .slice(0, 150);
