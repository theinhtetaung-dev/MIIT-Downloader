const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Formats a timestamp as day-month-year with 12-hour AM/PM time (e.g. "24 Dec 2026, 10:40 AM"). */
export function formatDateTime(value: number): string {
  if (!Number.isFinite(value)) return "";
  const date = new Date(value);
  const day = String(date.getDate()).padStart(2, "0");
  const month = MONTHS[date.getMonth()];
  const year = date.getFullYear();
  const hours24 = date.getHours();
  const period = hours24 >= 12 ? "PM" : "AM";
  const hour12 = hours24 % 12 || 12;
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${day} ${month} ${year}, ${hour12}:${minute} ${period}`;
}
