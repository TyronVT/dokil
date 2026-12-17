const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Whole calendar days from today, so a day with a clock change still counts as one. */
function daysFromToday(date: Date) {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  return day(date) - day(new Date());
}
const monthDay = (d: Date) =>
  `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === new Date().getFullYear() ? '' : `, ${d.getFullYear()}`}`;

/** "6:00 PM" */
export const clock = (d: Date) =>
  `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;

/** "Sat, 6:00 PM", with the date when the weekday alone could mean another week. */
export const meetBy = (d: Date) =>
  `${Math.abs(daysFromToday(d)) < 7 ? DAYS[d.getDay()] : `${DAYS[d.getDay()]}, ${monthDay(d)}`}, ${clock(d)}`;

/** "Today", "Yesterday" or "Mon, Dec 14" */
export function dayLabel(d: Date) {
  const days = daysFromToday(d);
  if (days === 0) return 'Today';
  if (days === -1) return 'Yesterday';
  return `${DAYS[d.getDay()]}, ${monthDay(d)}`;
}

/** "2 minutes ago", from unix seconds. */
export function ago(unix: number) {
  const minutes = Math.floor((Date.now() / 1000 - unix) / 60);
  if (minutes < 1) return 'just now';
  const [n, unit] = minutes < 60 ? [minutes, 'minute']
    : minutes < 1440 ? [Math.floor(minutes / 60), 'hour']
    : [Math.floor(minutes / 1440), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}
