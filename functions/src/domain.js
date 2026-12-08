import { HttpsError } from 'firebase-functions/v2/https';

export const STAT_FIELDS = ['fgm', 'fga', 'ftm', 'fta', 'assists', 'rebounds', 'fouls', 'turnovers'];
export const IMAGE_LIMIT = 2_000_000;

export function invalid(message) {
  throw new HttpsError('invalid-argument', message);
}

export function identifier(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) invalid('Invalid record ID.');
  return value;
}

export function label(value, max, field, optional = false) {
  if (typeof value !== 'string' || value.trim().length > max || (!optional && !value.trim())) {
    invalid(field + ' must ' + (optional ? 'have up to ' : 'have 1 to ') + max + ' characters.');
  }
  return value.trim();
}

export function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid('Enter a valid date.');
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value) invalid('Enter a valid date.');
  return value;
}

export function statistics(value) {
  const result = {};
  for (const field of STAT_FIELDS) {
    const number = value?.[field];
    if (!Number.isSafeInteger(number) || number < 0) invalid('Enter non-negative whole numbers for all statistics.');
    result[field] = number;
  }
  if (result.fgm > result.fga || result.ftm > result.fta) invalid('Makes cannot exceed attempts.');
  return result;
}

export function imageBytes(value) {
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(IMAGE_LIMIT / 3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    invalid('Image must be a JPEG up to 2 MB.');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length < 5 || bytes.length > IMAGE_LIMIT || bytes.toString('base64') !== value ||
    bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 ||
    bytes.at(-2) !== 255 || bytes.at(-1) !== 217) invalid('Image must be a JPEG up to 2 MB.');
  return bytes;
}

export function adelaideGameDate(value) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Adelaide', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(value));
}
