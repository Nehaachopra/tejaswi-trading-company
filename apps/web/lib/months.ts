// months as India counts them, shared by every list grouped or filtered by month (History, Moves history)

// a month as "YYYY-MM"
export type MonthKey = string;

// India is 5½ hours ahead of UTC
const IST_MS = 5.5 * 60 * 60 * 1000;

// a month's first and last moment in India
export const monthSpan = (key: MonthKey) => {
  const [y, m] = key.split("-").map(Number) as [number, number];
  return { from: new Date(Date.UTC(y, m - 1, 1) - IST_MS), to: new Date(Date.UTC(y, m, 1) - IST_MS - 1) };
};

// the month (in India) a moment falls in, as "YYYY-MM"
export const monthOf = (at: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).format(at).slice(0, 7);

// a month's name in the reader's language: "November 2026"
export const monthName = (key: MonthKey, locale: string) =>
  new Date(`${key}-15T12:00:00+05:30`).toLocaleDateString(`${locale}-IN`, {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

// rows in their months, newest first as they came
export function byMonth<T>(rows: T[], at: (row: T) => Date) {
  const groups: { month: MonthKey; rows: T[] }[] = [];
  for (const row of rows) {
    const month = monthOf(at(row));
    const last = groups.at(-1);
    if (last?.month === month) last.rows.push(row);
    else groups.push({ month, rows: [row] });
  }
  return groups;
}
