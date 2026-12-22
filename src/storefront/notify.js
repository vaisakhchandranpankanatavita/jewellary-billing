const WA_TOKEN = process.env.WA_TOKEN ?? '';
const WA_PHONE_ID = process.env.WA_PHONE_ID ?? '';

export const whatsappReady = Boolean(WA_TOKEN && WA_PHONE_ID);

async function whatsapp(to, template, params = []) {
  if (!whatsappReady) {
    console.log(`[notify] wa to=${to} template=${template}`, params);
    return;
  }
  const res = await fetch(`https://graph.facebook.com/v19.0/${WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: `91${to.replace(/\D/g, '').slice(-10)}`,
      type: 'template',
      template: {
        name: template, language: { code: 'en' },
        components: params.length ? [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p) })) }] : [],
      },
    }),
  });
  if (!res.ok) throw new Error(`WhatsApp refused ${template}: ${await res.text()}`);
}

export async function sendOtp(phone, code) {
  return whatsapp(phone, 'otp_message', [code, '10']);
}

export async function notifyOrderConfirmed(customer, order) {
  if (customer.whatsapp_opt_in && customer.phone) {
    await whatsapp(customer.phone, 'order_confirmed', [
      customer.name || 'Customer', order.number, `₹${(order.total / 100).toLocaleString('en-IN')}`,
    ]);
  }
}

export async function notifyOrderDispatched(customer, order) {
  if (customer.whatsapp_opt_in && customer.phone) {
    await whatsapp(customer.phone, 'order_dispatched', [
      customer.name || 'Customer', order.number, order.courier, order.tracking_id,
    ]);
  }
}

export async function notifyOrderDelivered(customer, order) {
  if (customer.whatsapp_opt_in && customer.phone) {
    await whatsapp(customer.phone, 'order_delivered', [customer.name || 'Customer', order.number]);
  }
}

export async function notifySchemeDue(customer, scheme) {
  if (customer.whatsapp_opt_in && customer.phone) {
    await whatsapp(customer.phone, 'scheme_due', [
      customer.name || 'Customer', scheme.number, `₹${(scheme.monthly / 100).toLocaleString('en-IN')}`,
    ]);
  }
}

export async function notifyDailyRates(customers, rates) {
  const lines = rates.map((r) => `${r.purity}: ₹${(r.paise_per_gram / 100).toLocaleString('en-IN')}/g`).join('\n');
  for (const c of customers) {
    if (c.whatsapp_opt_in && c.phone) {
      await whatsapp(c.phone, 'daily_rate_update', [new Date().toLocaleDateString('en-IN'), lines]);
    }
  }
}
