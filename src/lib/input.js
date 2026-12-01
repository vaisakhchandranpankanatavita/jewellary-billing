export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const bad = (message) => new HttpError(400, message);
export const conflict = (message) => new HttpError(409, message);

export function text(value, label, { required = true, max = 200 } = {}) {
  const result = String(value ?? '').trim();
  if (required && !result) throw bad(`${label} is required`);
  if (result.length > max) throw bad(`${label} is too long`);
  return result;
}
export const optional = (value, label, max = 200) => text(value, label, { required: false, max });

// Decimal input -> integer in a smaller unit (rupees -> paise, grams -> mg, percent -> x100).
export function scaled(value, factor, label, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = value === '' || value === null || value === undefined ? NaN : Number(value);
  const result = Math.round(number * factor);
  if (!Number.isSafeInteger(result) || result < min || result > max) throw bad(`${label} is not a valid number`);
  return result;
}
export const money = (value, label, options) => scaled(value === '' || value == null ? 0 : value, 100, label, options);
export const positiveMoney = (value, label) => scaled(value, 100, label, { min: 1 });
export const weight = (value, label) => scaled(value, 1000, label, { min: 1 });

export function oneOf(value, allowed, label) {
  if (!allowed.includes(value)) throw bad(`${label} is not valid`);
  return value;
}
export function day(value, label, { required = true } = {}) {
  const result = String(value ?? '').trim();
  if (!result && !required) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(result))) throw bad(`${label} must be a date`);
  return result;
}
export const MODES = ['Cash', 'Card', 'UPI', 'Bank transfer'];
export const mode = (value) => oneOf(value, MODES, 'Payment mode');
