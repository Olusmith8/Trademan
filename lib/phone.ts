/** UK phone numbers: accepts 07700 900111, +44 7700 900111, (0161) 123 4567 etc. Returns a tidy national format, or null if invalid. */
export function normalisePhone(raw: string): string | null {
  let d = raw.replace(/[\s\-().]/g, "");
  if (d.startsWith("+44")) d = "0" + d.slice(3);
  else if (d.startsWith("0044")) d = "0" + d.slice(4);
  if (!/^0\d{9,10}$/.test(d)) return null;
  if (d.startsWith("07") && d.length === 11) return `${d.slice(0, 5)} ${d.slice(5)}`; // mobile
  if (d.startsWith("02") && d.length === 11) return `${d.slice(0, 3)} ${d.slice(3, 7)} ${d.slice(7)}`; // London etc.
  return d.length === 11 ? `${d.slice(0, 5)} ${d.slice(5)}` : `${d.slice(0, 4)} ${d.slice(4)}`;
}
