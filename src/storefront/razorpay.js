// Razorpay orders and payment checks. Without both keys the store cannot take payments, and nothing counts as paid.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError, bad } from '../lib/input.js';

export function createPayments({
  keyId = process.env.RAZORPAY_KEY_ID ?? '', keySecret = process.env.RAZORPAY_KEY_SECRET ?? '', request = fetch,
} = {}) {
  const ready = Boolean(keyId && keySecret);

  async function call(path, body) {
    if (!ready) throw new HttpError(503, 'Online payment is not open yet. Please contact the showroom to buy.');
    let response;
    let data;
    try {
      response = await request(`https://api.razorpay.com/v1${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      data = await response.json();
    } catch (error) {
      console.error('Razorpay could not be reached:', error.message);
      throw new HttpError(502, 'The payment service is not answering. Please try again in a few minutes.');
    }
    if (!response.ok) {
      console.error(`Razorpay refused ${path}:`, data.error?.description ?? response.status);
      throw new HttpError(502, 'The payment service could not do that. Please try again, or contact the showroom.');
    }
    return data;
  }

  // Money counts only once it is captured, for the right order and the right amount.
  async function capture(payment, orderId, amount) {
    if (payment.order_id !== orderId || payment.amount !== amount || payment.currency !== 'INR') return null;
    const settled = payment.status === 'authorized'
      ? await call(`/payments/${payment.id}/capture`, { amount, currency: 'INR' }) : payment;
    return settled.status === 'captured' ? settled.id : null;
  }

  return {
    ready,
    createOrder: ({ amount, receipt }) => call('/orders', { amount, currency: 'INR', receipt }),

    // The browser reports a payment. Returns the payment id, or throws.
    async confirm({ razorpay_order_id, razorpay_payment_id, razorpay_signature }, orderId, amount) {
      const expected = createHmac('sha256', keySecret || 'unset').update(`${orderId}|${razorpay_payment_id}`).digest();
      const given = Buffer.from(String(razorpay_signature ?? ''), 'hex');
      const genuine = ready && razorpay_order_id === orderId && /^pay_\w+$/.test(razorpay_payment_id ?? '')
        && given.length === expected.length && timingSafeEqual(given, expected);
      if (!genuine) throw bad('This payment could not be verified. Please contact the showroom before paying again.');
      const id = await capture(await call(`/payments/${razorpay_payment_id}`), orderId, amount);
      if (!id) throw bad('This payment has not gone through. Please contact the showroom before paying again.');
      return id;
    },

    // Finds a payment the browser never reported, for example when the page was closed. Null when there is none.
    async find(orderId, amount) {
      const { items } = await call(`/orders/${orderId}/payments`);
      const paid = items.find((p) => p.status === 'captured' || p.status === 'authorized');
      return paid ? capture(paid, orderId, amount) : null;
    },

    checkoutOptions: ({ orderId, amount, shopName, description, customer }) => ({
      key: keyId, amount, currency: 'INR', name: shopName, description, order_id: orderId,
      prefill: { name: customer.name, contact: customer.phone },
      theme: { color: '#5A1322' },
    }),
  };
}
