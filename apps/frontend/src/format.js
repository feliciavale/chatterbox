// One fixed format for every date and time in the app. Built by hand rather than with the
// browser's locale formatting, because browsers format dates differently depending on their
// language setting and version. Times use the 24-hour clock and the viewer's own time zone.

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];

const pad = (n) => String(n).padStart(2, "0");

// 14:05
export function formatTime(value) {
  const d = new Date(value);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Today, Yesterday, or Wednesday 16 December 2026
export function formatDay(value, now = new Date()) {
  const d = new Date(value);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

// 16 Dec 2026, 14:05
export function formatDateTime(value) {
  const d = new Date(value);
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}, ${formatTime(d)}`;
}
