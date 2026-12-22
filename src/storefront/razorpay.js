import { createHmac, timingSafeEqual } from 'node:crypto';

const KEY_ID = process.env.RAZORPAY_KEY_ID ?? '';
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET ?? '';

async function rp(path, body) {
  if (!KEY_ID || !KEY_SECRET) {
    return { id: `order_dev_${Date.now()}`, status: 'created', amount: body?.amount ?? 0, currency: 'INR' };
  }
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: body !== undefined ? 'POST' : 'GET',
    headers: {
      Authorization: `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Razorpay: ${data.error?.description ?? JSON.stringify(data)}`);
  return data;
}

export const createOrder = ({ amount, receipt, notes = {} }) =>
  rp('/orders', { amount, currency: 'INR', receipt, notes });

export function verifySignature(orderId, paymentId, signature) {
  if (!KEY_SECRET) return true;
  const expected = createHmac('sha256', KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signature, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export const checkoutOptions = ({ razorpayOrderId, amount, customerName, customerPhone }) => ({
  key: KEY_ID || 'rzp_test_placeholder',
  amount,
  currency: 'INR',
  name: process.env.SHOP_NAME ?? 'Jewellery Billing',
  order_id: razorpayOrderId,
  prefill: { name: customerName, contact: customerPhone },
  theme: { color: '#5c3a21' },
});
