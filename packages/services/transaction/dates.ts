import { TRPCError } from "@trpc/server";

// the dates a transaction may carry

const DAY_MS = 24 * 60 * 60 * 1000;

// the day a moment falls on in India, as YYYY-MM-DD
const indiaDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);

// how far back staff may date a transaction; the admin may go back as far as needed (old books being entered)
export const STAFF_DAYS_BACK = 7;

// a transaction's date: never after today (India); staff no further back than STAFF_DAYS_BACK days
export function checkDate(dateTime: Date, role: string) {
  const day = indiaDay(dateTime);
  const today = indiaDay(new Date());
  if (day > today) throw new TRPCError({ code: "BAD_REQUEST", message: "The date can't be after today." });
  if (role !== "admin") {
    const earliest = indiaDay(new Date(Date.now() - STAFF_DAYS_BACK * DAY_MS));
    if (day < earliest) throw new TRPCError({ code: "BAD_REQUEST", message: `Staff can date it at most ${STAFF_DAYS_BACK} days back.` });
  }
}
