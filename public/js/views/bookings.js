// Online store desk work: visits customers booked, coupon codes, and savings schemes started online.
import {
  el, api, show, go, heading, panel, table, searchable, status, action, button, formDialog, toast,
  rupees, date, when, today, emptyState, sku,
} from '../ui.js';

// A customer may sign in with only a phone number, so the number stands in for a missing name.
const person = (name, phone) => {
  if (phone.startsWith('demo-')) return el('div', {}, el('b', {}, name || 'Trial visitor'), el('p', { className: 'muted' }, 'No phone number'));
  return el('div', {}, name && el('b', {}, name),
    el('p', {}, el('a', { className: 'call', href: `tel:${phone}` }, phone)));
};
const storeLink = (label, page) => el('a', { className: 'button ghost', href: `/store/${page}`, target: '_blank' }, label);
const messagesOff = () => el('div', { className: 'notice', role: 'status' },
  el('p', {}, 'WhatsApp messages are off. They open once the WhatsApp keys are set on the server.'));
const sentText = ({ sent, failed }) => `Sent to ${sent} ${sent === 1 ? 'customer' : 'customers'}${failed ? `. ${failed} did not go through, so try again to reach them.` : ''}`;

// ---- bookings ---------------------------------------------------------------
export async function bookings() {
  const { appointments, today: now } = await api('/api/sf/admin/appointments');
  const soon = appointments.filter((a) => a.scheduled_at.slice(0, 10) >= now).reverse(); // nearest first
  const waiting = soon.filter((a) => a.status === 'pending');
  const agreed = soon.filter((a) => a.status === 'confirmed');
  const earlier = appointments.filter((a) => !waiting.includes(a) && !agreed.includes(a));
  const who = (a) => a.customer_name || (a.customer_phone.startsWith('demo-') ? 'the trial visitor' : a.customer_phone);

  const confirm = (a) => action('Confirm', async () => {
    await api(`/api/sf/admin/appointments/${a.id}/confirm`, {});
    toast(`Confirmed for ${when(a.scheduled_at)}`);
    await bookings();
  });
  const cancel = (a) => action('Cancel', () => formDialog(`Cancel the booking for ${who(a)}?`,
    el('p', {}, `${when(a.scheduled_at)}. Their account will show it as cancelled. No message is sent, so call them first.`),
    'Cancel booking', async () => {
      await api(`/api/sf/admin/appointments/${a.id}/cancel`, {});
      toast('Booking cancelled');
      await bookings();
    }, { danger: true, keep: 'Keep booking' }));
  const cells = (a, last) => [when(a.scheduled_at), a.kind === 'video_call' ? 'Video call' : 'Showroom visit',
    person(a.customer_name, a.customer_phone), a.note || el('span', { className: 'muted' }, 'No note'), last];
  const columns = [['Time'], ['Type'], ['Customer'], ['Wants to see', 'wrap']];

  if (!appointments.length) {
    show(heading('Bookings'), emptyState('No bookings yet', 'When a customer books a visit or video call in the store, it waits here for you to confirm.',
      storeLink('Open the booking page', '#/appointment')));
    return;
  }
  show(heading('Bookings'),
    panel('To confirm', [
      el('p', { className: 'muted' }, 'Customers see the answer in their account but get no message, so call them too.'),
      table([...columns, ['', 'num']], waiting.map((a) => cells(a, el('div', { className: 'row' }, confirm(a), cancel(a)))), 'Nothing is waiting for an answer.'),
    ]),
    panel('Coming up', table([...columns, ['', 'num']], agreed.map((a) => cells(a, cancel(a))), 'No confirmed bookings ahead.')),
    earlier.length > 0 && panel('Past and cancelled', searchable([...columns, ['Status']], earlier,
      (a) => cells(a, a.status === 'pending' ? 'Not answered' : status(a.status)), 'Search name, phone or note', 'Nothing here yet.')));
}

// ---- coupons ----------------------------------------------------------------
const couponOffer = (c) => ({
  percent: () => `${c.value / 100}% off`, flat: () => `${rupees(c.value)} off`, free_shipping: () => 'Free delivery',
}[c.kind]());
const couponDays = (c) => {
  if (c.valid_from && c.valid_to) return `${date(c.valid_from)} to ${date(c.valid_to)}`;
  if (c.valid_from) return `From ${date(c.valid_from)}`;
  return c.valid_to ? `Until ${date(c.valid_to)}` : 'Always';
};
const couponState = (c) => {
  if (!c.active) return 'off';
  if (c.valid_to && c.valid_to < today()) return 'ended';
  if (c.max_uses && c.uses >= c.max_uses) return 'used up';
  return c.valid_from > today() ? 'starts later' : 'active';
};

export async function coupons() {
  const { coupons: list } = await api('/api/sf/coupons');
  const add = () => {
    const form = formDialog('New coupon', [
      { name: 'code', label: 'Code customers type', required: true, maxLength: 30, pattern: '[A-Za-z0-9\\-]{3,30}', title: '3 or more letters and digits, with no spaces', autocomplete: 'off' },
      { name: 'kind', label: 'What it gives', options: [['percent', 'Percent off'], ['flat', 'Amount off'], ['free_shipping', 'Free delivery']] },
      { name: 'value', label: 'Percent off', type: 'number', required: true, min: '1', max: '99' },
      { name: 'minOrder', label: 'Smallest order, ₹ (optional)', type: 'number' },
      { name: 'validFrom', label: 'First day (optional)', type: 'date' },
      { name: 'validTo', label: 'Last day (optional)', type: 'date' },
      { name: 'maxUses', label: 'Number of uses (optional)', type: 'number', step: '1' },
    ], 'Create coupon', async (data) => {
      await api('/api/sf/coupons', data);
      toast(`${data.code.toUpperCase()} is ready to use`);
      await coupons();
    });
    const { kind, value } = form.elements;
    kind.addEventListener('change', () => {
      const none = kind.value === 'free_shipping';
      value.closest('label').hidden = none;
      value.disabled = none;
      value.previousSibling.textContent = kind.value === 'flat' ? 'Amount off, ₹' : 'Percent off';
      if (kind.value === 'flat') value.removeAttribute('max'); else value.max = '99';
    });
  };
  const cells = (c) => [sku(c.code), couponOffer(c), c.min_order ? rupees(c.min_order) : 'Any order', couponDays(c),
    c.max_uses ? `${c.uses} of ${c.max_uses}` : String(c.uses), status(couponState(c)),
    couponState(c) === 'ended' ? '' : action(c.active ? 'Turn off' : 'Turn on', async () => {
      await api(`/api/sf/coupons/${c.id}/toggle`, {});
      toast(`${c.code} is ${c.active ? 'off' : 'on'}`);
      await coupons();
    })];
  show(heading('Coupons', list.length > 0 && button('New coupon', add)),
    list.length
      ? panel(null, searchable([['Code'], ['Gives'], ['Smallest order', 'num'], ['Days'], ['Paid orders', 'num'], ['Status'], ['', 'num']],
        list, cells, 'Search codes', 'Nothing here yet.'))
      : emptyState('No coupons yet', 'Customers type a code at checkout to get money off or free delivery.', button('Create a coupon', add)));
}

// ---- savings schemes started online -------------------------------------------
export async function onlineSchemes() {
  const { schemes, whatsapp, to_remind: count } = await api('/api/sf/admin/schemes');
  const remind = button('Send reminders', () => formDialog(`Remind ${count} ${count === 1 ? 'customer' : 'customers'}?`,
    el('p', {}, "Each one gets a WhatsApp message about this month's instalment. Anyone already reminded today is left out."),
    'Send reminders', async () => {
      toast(sentText(await api('/api/sf/admin/remind-schemes', {})));
      await onlineSchemes();
    }));
  const cells = (s) => [sku(s.number), person(s.customer_name, s.phone), rupees(s.monthly), `${s.count} of ${s.months}`, rupees(s.paid),
    date(s.start_date), status(s.due ? 'due' : s.count >= s.months && s.status === 'active' ? 'ready' : s.status)];
  show(heading('Online savings', whatsapp && count > 0 && remind),
    !whatsapp && messagesOff(),
    schemes.length
      ? panel(null, [el('p', { className: 'muted' }, 'Due means this month is not paid yet. Ready means every month is paid.'),
        ...searchable([['Scheme'], ['Customer'], ['Monthly', 'num'], ['Months paid', 'num'], ['Saved', 'num'], ['Started'], ['Status']],
          schemes, cells, 'Search scheme, name or phone', 'Nothing here yet.')])
      : emptyState('No online savings yet', 'A scheme appears here once a customer pays its first month in the store. Schemes started at the counter are under Savings schemes.',
        storeLink('Open the savings page', '#/schemes'), button('Go to savings schemes', () => go('schemes'), 'ghost')));
}

// ---- today's rates by WhatsApp, shown on the Metal rates screen -----------------
export async function rateMessage(done) {
  const { whatsapp, saved_today: saved, to_send: count } = await api('/api/sf/admin/notify-rates');
  const people = `${count} ${count === 1 ? 'customer' : 'customers'}`;
  const send = button('Send on WhatsApp', () => formDialog(`Send today's rates to ${people}?`,
    el('p', {}, 'Everyone who agreed to WhatsApp messages gets the rates saved today. Anyone already sent them today is left out.'),
    'Send rates', async () => {
      toast(sentText(await api('/api/sf/admin/notify-rates', {})));
      await done();
    }), 'ghost');
  let text = `${people} will get the rates you saved today.`;
  if (!whatsapp) text = 'WhatsApp messages are off. They open once the WhatsApp keys are set on the server.';
  else if (!saved) text = "Save today's rates first, then you can send them.";
  else if (!count) text = "Every store customer who agreed to messages has today's rates.";
  return panel('Tell store customers', [el('p', { className: 'muted' }, text), whatsapp && saved && count > 0 && el('div', { className: 'row' }, send)]);
}
