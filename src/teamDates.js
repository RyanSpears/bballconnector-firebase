const zone = 'Australia/Adelaide';
const localParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
export const gameTime = new Intl.DateTimeFormat('en-AU', {
  timeZone: zone, dateStyle: 'full', timeStyle: 'short'
});
export function localInput(value) {
  const parts = Object.fromEntries(localParts.formatToParts(new Date(value)).map(({ type, value }) => [type, value]));
  return parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute;
}
export function adelaideInstant(value) {
  // Try both Adelaide offsets. Prefer the first occurrence during the autumn clock change.
  const wallTime = Date.parse(value + ':00Z');
  for (const minutes of [630, 570]) {
    const date = new Date(wallTime - minutes * 60000);
    if (Number.isFinite(+date) && localInput(date) === value) return date.toISOString();
  }
  throw new Error('Choose a valid Adelaide date and time.');
}
export const today = () => localInput(Date.now()).slice(0, 10);
