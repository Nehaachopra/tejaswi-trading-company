const indiaDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);

// 1 April of the financial year we're in (India), when every opening balance is struck
export const fyStart = () => {
  const [y, m] = indiaDay(new Date()).split("-").map(Number) as [number, number];
  return new Date(`${m >= 4 ? y : y - 1}-04-01T00:00:00+05:30`);
};
