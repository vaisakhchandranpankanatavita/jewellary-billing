// Live international spot prices in INR. Free endpoint, no API key.
// Spot is not the local retail rate: add your premium (duty and local margin) before saving.
async function fetchSymbol(symbol) {
  const response = await fetch(`https://api.gold-api.com/price/${symbol}/INR`, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Price service returned ${response.status}`);
  const data = await response.json();
  if (data.currency !== 'INR' || !Number.isFinite(data.price) || data.price <= 0) {
    throw new Error('Price service returned unexpected data');
  }
  return data;
}

export async function fetchSpotInr() {
  const [gold, silver] = await Promise.all([fetchSymbol('XAU'), fetchSymbol('XAG')]);
  return {
    gold: gold.price,
    silver: silver.price,
    updatedAt: String(gold.updatedAt ?? ''),
    source: 'gold-api.com',
  };
}
