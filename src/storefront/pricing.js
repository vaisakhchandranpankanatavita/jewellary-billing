import { GST_PERCENT } from '../billing.js';

export function livePrice(product, rateMap) {
  const rate = rateMap[product.purity] ?? 0;
  const metal = Math.round(product.net_weight * rate);
  let making;
  if (product.making_type === 'per_gram') making = Math.round(product.net_weight * product.making_value * 100);
  else if (product.making_type === 'percent') making = Math.round((metal * product.making_value) / 100);
  else making = Math.round(product.making_value * 100);
  const stone = product.stone_value ?? 0;
  const base = metal + making + stone;
  const gst = Math.round((base * GST_PERCENT) / 100);
  return {
    rate_per_gram: rate,
    metal, making, stone, gst,
    base_price: base,
    total_price: base + gst,
    breakdown: {
      metal: `${product.net_weight.toFixed(3)} g × ₹${(rate / 100).toFixed(2)}/g`,
      making: makingLabel(product),
      stone: stone ? `Stone ₹${(stone / 100).toFixed(2)}` : null,
      gst: `GST ${GST_PERCENT}% ₹${(gst / 100).toFixed(2)}`,
    },
  };
}

function makingLabel(p) {
  if (p.making_type === 'per_gram') return `Making ₹${p.making_value}/g × ${p.net_weight.toFixed(3)} g`;
  if (p.making_type === 'percent') return `Making ${p.making_value}% of metal`;
  return `Making ₹${p.making_value} flat`;
}
