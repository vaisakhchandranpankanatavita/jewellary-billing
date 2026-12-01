// Pure money and weight arithmetic.
// Money is held as integer paise, weight as integer milligrams.

export const GST_PERCENT = 3; // Jewellery. Confirm with your accountant.
export const HSN = '7113';
export const REPAIR_SAC = '9987';

// Fineness and metal for each purity sold.
export const PURITIES = {
  '24K': { metal: 'gold', fineness: 0.999 },
  '22K': { metal: 'gold', fineness: 0.916 },
  '18K': { metal: 'gold', fineness: 0.75 },
  '14K': { metal: 'gold', fineness: 0.585 },
  S999: { metal: 'silver', fineness: 0.999 },
  S925: { metal: 'silver', fineness: 0.925 },
};
export const MAKING_TYPES = ['per_gram', 'percent', 'flat'];
export const GRAMS_PER_TROY_OUNCE = 31.1034768;

export function priceLine(item, ratePaisePerGram) {
  const metal = Math.round((item.net_mg * ratePaisePerGram) / 1000);
  const wastage = Math.round((metal * (item.wastage_bp ?? 0)) / 10000);
  let making;
  if (item.making_type === 'per_gram') making = Math.round((item.net_mg * item.making_value) / 1000);
  else if (item.making_type === 'percent') making = Math.round((metal * item.making_value) / 10000);
  else making = item.making_value;
  const stone = item.stone_paise;
  return { metal, wastage, making, stone, amount: metal + wastage + making + stone };
}

export function totals(amounts, discountPaise, interState, taxPercent = GST_PERCENT) {
  const subtotal = amounts.reduce((sum, n) => sum + n, 0);
  if (!Number.isInteger(discountPaise) || discountPaise < 0 || discountPaise > subtotal) {
    throw new RangeError('Discount must be between zero and the bill amount');
  }
  const taxable = subtotal - discountPaise;
  const tax = Math.round((taxable * taxPercent) / 100);
  const cgst = interState ? 0 : Math.floor(tax / 2);
  const sgst = interState ? 0 : tax - cgst;
  const igst = interState ? tax : 0;
  const exact = taxable + tax;
  const total = Math.round(exact / 100) * 100; // round off to whole rupee
  return { subtotal, discount: discountPaise, taxable, cgst, sgst, igst, roundOff: total - exact, total };
}

// Value of old gold taken in exchange: net weight x purity x the pure (24K) rate.
export function oldGoldValue(netMg, finenessBp, pureRatePaise) {
  return Math.round((netMg / 1000) * (finenessBp / 10000) * (pureRatePaise / PURITIES['24K'].fineness));
}

// Spot price per troy ounce -> paise per gram for each purity of that metal.
export function ratesFromSpot(metal, inrPerOunce, premiumPercent) {
  const pure = (inrPerOunce / GRAMS_PER_TROY_OUNCE) * (1 + premiumPercent / 100);
  return Object.fromEntries(
    Object.entries(PURITIES)
      .filter(([, p]) => p.metal === metal)
      .map(([name, p]) => [name, Math.round(pure * (p.fineness / 0.999) * 100)]),
  );
}

// Simple interest on the outstanding principal, using a 30-day month.
export function interestFor(principal, monthlyRateBp, days) {
  return Math.round((principal * monthlyRateBp * Math.max(0, days)) / (10000 * 30));
}

export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

// India calendar day (UTC+5:30) as YYYY-MM-DD.
export const indiaDay = (date) => new Date(date.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);

// Indian financial year, April to March.
export function financialYear(date) {
  const day = indiaDay(date);
  const year = Number(day.slice(0, 4));
  const start = Number(day.slice(5, 7)) >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
