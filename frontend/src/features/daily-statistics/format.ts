/** "2027-01-02" as "2-Jan-27", the way the registrar's sheets write it. */
export function shortDate(date: string | null): string {
  if (!date) return "—";
  const d = new Date(`${date}T00:00:00`);
  return `${d.getDate()}-${d.toLocaleString("en-GB", { month: "short" })}-${String(d.getFullYear()).slice(2)}`;
}

export function monthName(month: string): string {
  return new Date(`${month}-01T00:00:00`).toLocaleString("en-GB", { month: "long", year: "numeric" });
}
