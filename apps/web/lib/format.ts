// names are stored lowercase and shown in Title Case: "sona masoori" → "Sona Masoori"
// a person's or party's name: English letters and spaces only; anything else is dropped as it's typed or spoken (the
// server holds the same rule)
export const nameChars = (v: string) => v.replace(/[^a-zA-Z ]/g, "");

// a bank or NBFC's name typed or spoken: letters, spaces, & . and - ("L&T Finance", "Bajaj Finance Ltd.")
export const lenderNameChars = (v: string) => v.replace(/[^a-zA-Z &.-]/g, "");

// a town or district typed or spoken: letters, spaces, - and . ("Didwana-Kuchaman", "Dr. B.R. Ambedkar Konaseema")
export const placeChars = (v: string) => v.replace(/[^a-zA-Z .-]/g, "");

// one filled from a PIN or the district list: digits kept too ("North 24 Parganas")
export const placeFilled = (v: string) => v.replace(/[^a-zA-Z0-9 .-]/g, "");

export const titleCase = (name: string) => name.replace(/(^|[\s-])(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase());

// only the first letter a capital, the rest as stored ("bank of baroda hiriyur" → "Bank of baroda hiriyur"; a short
// name kept in capitals stays as it is): particulars lines and the Others form
export const sentenceCase = (name: string) => name.replace(/\p{L}/u, (letter) => letter.toUpperCase());

// rupees with Indian grouping; paise only when there are some: ₹1,45,000 · ₹620.50
export const rupees = (amount: number) =>
  "₹ " +
  amount.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  });

// a pack size as people say it: 25 kg, 5 ltr, 1 box, 12 pcs
const UNIT = { KGS: "kg", LTR: "ltr", BOX: "box", PCS: "pcs" } as const;
// a pack size as read: "25 kg", or with more than one of that size in a pack, "1 ltr × 10" (never "× 1")
export const packLabel = (packSize: number, packSizeCode: keyof typeof UNIT, packCount = 1) =>
  `${packSize} ${UNIT[packSizeCode]}${packCount > 1 ? ` × ${packCount}` : ""}`;

// the first letters of up to two words: "india gate" → "IG"
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");

// a day as the cards show it: the date, then the day ("13 Nov, Fri")
export const dateThenDay = (day: string, locale: string) => {
  const d = new Date(`${day}T12:00:00+05:30`);
  const date = d.toLocaleDateString(`${locale}-IN`, {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
  const weekday = d.toLocaleDateString(`${locale}-IN`, {
    weekday: "short",
    timeZone: "Asia/Kolkata",
  });
  return `${date}, ${weekday}`;
};
