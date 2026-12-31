import { el, api, show, rupees, grams, date, isAdmin, go, today } from '../ui.js';
import { icon } from '../icons.js';

// Split rupees string for typographic control: { symbolAndInt, dec }
// rupees() returns e.g. "\u20B91,23,456.78"  or "\u22121,234.56" (minus sign)
function splitRupees(paise) {
  const str = rupees(paise);
  const dotIdx = str.lastIndexOf('.');
  if (dotIdx === -1) return { intStr: str, decStr: '' };
  return { intStr: str.slice(0, dotIdx), decStr: str.slice(dotIdx) };
}

// Split grams string for typographic control: "23.456 g" => { intStr:"23", decStr:".456", unit:" g" }
function splitGrams(mg) {
  const str = grams(mg); // e.g. "23.456 g"
  const spaceIdx = str.lastIndexOf(' ');
  const unit = spaceIdx !== -1 ? str.slice(spaceIdx) : ' g';
  const numPart = spaceIdx !== -1 ? str.slice(0, spaceIdx) : str;
  const dotIdx = numPart.lastIndexOf('.');
  if (dotIdx === -1) return { intStr: numPart, decStr: '', unit };
  return { intStr: numPart.slice(0, dotIdx), decStr: numPart.slice(dotIdx), unit };
}

// Render a rupee KPI figure with typographic split (currency smaller/lighter, decimal muted)
function kpiRupees(paise, className) {
  const { intStr, decStr } = splitRupees(paise);
  // intStr starts with \u20B9 (rupee symbol) possibly preceded by \u2212 (minus)
  // Split out the currency symbol for styling
  let prefix = '';
  let mainInt = intStr;
  // Handle negative
  if (intStr.startsWith('\u2212') || intStr.startsWith('-')) {
    prefix = intStr[0];
    mainInt = intStr.slice(1);
  }
  // mainInt now starts with \u20B9
  const symbol = mainInt[0]; // \u20B9
  const digits = mainInt.slice(1);
  return el('div', { className: className || 'kpi-hero' },
    prefix && el('span', { className: 'currency' }, prefix),
    el('span', { className: 'currency' }, symbol),
    el('span', { className: 'kpi-int' }, digits),
    el('span', { className: 'decimal' }, decStr));
}

// Ops panel empty state
function opsEmpty(iconName, label, actionLabel, actionFn) {
  return el('div', { className: 'ops-empty' },
    el('div', { className: 'ops-empty-icon' }, icon(iconName)),
    el('div', { className: 'ops-empty-label' }, label),
    actionFn && el('button', { type: 'button', className: 'ops-empty-action', onclick: actionFn }, actionLabel));
}

export async function dashboard() {
  const data = await api('/api/dashboard');

  // ---- Page header ----
  const pageHead = el('div', { className: 'page-head' },
    el('div', {},
      el('h1', {}, 'Today'),
      el('p', { className: 'page-subtitle' },
        `Daily counter summary \u00B7 ${data.todayBills} ${data.todayBills === 1 ? 'bill' : 'bills'} billed`)),
    el('div', { className: 'row' },
      el('button', { type: 'button', onclick: () => go('bill') },
        el('span', {}, '+ New bill'),
        el('span', { className: 'shortcut-badge' }, 'F2'))));

  // ---- Quick actions row (4 tiles) ----
  const quickTiles = [
    ['repairs', 'Receive repair', 'Take in an article', () => go('repairs', 'new')],
    ['orders', 'New order', 'Custom piece with advance', () => go('orders', 'new')],
    ['schemes', 'Collect instalment', 'Savings schemes', () => go('schemes')],
    ['stock', 'Add stock', 'Tag a new piece', () => go('stock', 'new')],
  ].map(([iconName, title, description, onclick]) =>
    el('button', { type: 'button', className: 'action-tile', onclick },
      el('div', { className: 'action-tile-icon' }, icon(iconName)),
      el('div', {}, el('b', {}, title), el('span', {}, description))));
  const quickActions = el('div', { className: 'quick-actions' }, ...quickTiles);

  // ---- Sales KPI card (bento col-8) ----
  const peak = Math.max(...data.trend.map((t) => t.total), 1);
  const todayStr = today();
  const quiet = data.trend.every((t) => t.total === 0);

  // Build hero figure with count-up animation
  const { intStr: salesInt, decStr: salesDec } = splitRupees(data.todaySales);
  let salesCurrencyPrefix = '';
  let salesCurrencySymbol = '\u20B9';
  let salesDigits = salesInt.slice(1); // strip leading \u20B9
  if (salesInt.startsWith('\u2212') || salesInt.startsWith('-')) {
    salesCurrencyPrefix = salesInt[0];
    salesCurrencySymbol = salesInt[1];
    salesDigits = salesInt.slice(2);
  }
  const kpiIntSpan = el('span', { className: 'kpi-int' }, salesDigits);
  const salesHero = el('div', { className: 'kpi-hero' },
    salesCurrencyPrefix && el('span', { className: 'currency' }, salesCurrencyPrefix),
    el('span', { className: 'currency' }, salesCurrencySymbol),
    kpiIntSpan,
    el('span', { className: 'decimal' }, salesDec));

  // Count-up animation on the integer portion only
  if (data.todaySales > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min((now - start) / 450, 1);
      const v = Math.round(data.todaySales * (1 - (1 - t) ** 3));
      const animated = rupees(v);
      const dotIdx = animated.lastIndexOf('.');
      const intPart = dotIdx !== -1 ? animated.slice(0, dotIdx) : animated;
      // Strip currency symbol (and possible minus)
      let d = intPart;
      if (d.startsWith('\u2212') || d.startsWith('-')) d = d.slice(2); else d = d.slice(1);
      kpiIntSpan.textContent = d;
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // Build bar chart
  const gridLines = el('div', { className: 'chart-gridlines' }, el('i'), el('i'), el('i'), el('i'));
  const barWraps = data.trend.map((t) => {
    const isToday = t.day === todayStr;
    const barDiv = el('div', {
      className: isToday ? 'chart-bar today' : 'chart-bar',
      title: `${date(t.day)}: ${rupees(t.total)}`,
    });
    barDiv.style.height = peak > 0 && t.total > 0 ? `${(t.total / peak) * 100}%` : '3px';
    return el('div', { className: 'chart-bar-wrap' },
      barDiv,
      el('span', { className: isToday ? 'chart-bar-label today' : 'chart-bar-label' }, t.day.slice(8)));
  });
  const chartEmpty = quiet
    ? el('div', { className: 'chart-empty' },
        el('p', {}, 'No sales recorded in the last 14 days \u00B7 Bars appear automatically as you bill.'))
    : null;
  const chartArea = el('div', { className: 'chart-area' },
    gridLines,
    el('div', { className: 'chart-bars' }, ...barWraps),
    ...(chartEmpty ? [chartEmpty] : []));

  const countPill = el('span', { className: 'kpi-pill' },
    `${data.todayBills} ${data.todayBills === 1 ? 'bill' : 'bills'}`);

  const salesCard = el('div', { className: 'sales-card bento-col-8' },
    el('div', { className: 'sales-card-top' },
      el('div', {},
        el('div', { className: 'kpi-label' }, 'Sales today'),
        salesHero,
        countPill),
      el('div', { className: 'period-label' }, 'Last 14 days')),
    chartArea);

  // ---- Right stack: Gold stock + Customer dues (bento col-4) ----
  const goldStock = data.stock.find((s) => s.metal.toLowerCase() === 'gold')
    || data.stock.find((s) => /gold/i.test(s.metal))
    || null;
  const goldNet = goldStock?.net ?? 0;
  const goldPieces = goldStock?.pieces ?? 0;
  const { intStr: gInt, decStr: gDec, unit: gUnit } = splitGrams(goldNet);

  const stockCard = el('div', { className: 'stock-card bento-half' },
    el('div', { className: 'stock-card-header' },
      el('div', { className: 'stock-label-row' },
        el('span', { className: 'gold-dot' }),
        el('span', {}, 'Gold in stock')),
      el('span', { className: 'stock-piece-pill' },
        `${goldPieces} ${goldPieces === 1 ? 'piece' : 'pieces'}`)),
    el('div', { className: 'kpi-secondary' },
      el('span', { className: 'kpi-int' }, gInt),
      el('span', { className: 'decimal' }, gDec),
      el('span', { className: 'unit' }, gUnit)),
    el('a', { href: '#stock', className: 'card-micro-link' }, 'View inventory \u2192'));

  let duesCard;
  if (isAdmin()) {
    const { intStr: dInt, decStr: dDec } = splitRupees(data.customerDues);
    let dCurrencySymbol = '\u20B9';
    let dDigits = dInt.slice(1);
    const duesKpi = el('div', { className: 'kpi-secondary' },
      el('span', { className: 'currency' }, dCurrencySymbol),
      el('span', { className: 'kpi-int' }, dDigits),
      el('span', { className: 'decimal' }, dDec));
    const duesStatusText = data.customerDues === 0 ? 'All accounts settled' : `${rupees(data.customerDues)} outstanding`;
    duesCard = el('div', { className: 'dues-card bento-half' },
      el('div', { className: 'dues-label' }, 'Customer dues'),
      duesKpi,
      el('p', { className: 'dues-status' }, duesStatusText));
  } else {
    duesCard = el('div', { className: 'dues-card bento-half' },
      el('div', { className: 'dues-label' }, 'Customer dues'),
      el('p', { className: 'dues-status' }, 'Sign in as admin to view dues'));
  }

  const rightStack = el('div', { className: 'bento-col-4' },
    el('div', { className: 'bento-stack' }, stockCard, duesCard));

  const bentoGrid = el('div', { className: 'bento-grid' }, salesCard, rightStack);

  // ---- Operational panels row ----

  // Needs attention data
  const attention = [
    ...data.lowStock.map((s) => [
      `${s.category} stock is low`,
      `${s.pieces} left`,
      '#stock',
    ]),
    ...(data.bookings ? [['Store bookings to confirm', String(data.bookings), '#bookings']] : []),
    ...(data.schemesDue ? [['Scheme instalments not collected this month', String(data.schemesDue), '#schemes']] : []),
    ...(data.overdueLoans ? [['Gold loans past their due date', String(data.overdueLoans), '#loans']] : []),
    ...data.upcoming.map((u) => [
      `${u.kind}: ${u.name}`,
      u.in === 0 ? 'Today' : `In ${u.in} days`,
      '#customers',
    ]),
  ];

  const attentionContent = attention.length > 0
    ? el('div', { className: 'ops-list' },
        ...attention.map(([what, detail, link]) =>
          el('div', { className: 'ops-list-row' },
            el('span', { className: 'ops-amber-dot' }),
            el('a', { href: link, className: 'ops-row-label' }, what),
            el('span', { className: 'ops-row-badge' }, detail),
            el('span', { className: 'ops-row-chevron' }, '\u2192'))))
    : opsEmpty('check', 'Nothing needs attention', null, null);

  const attentionPanel = el('div', { className: 'ops-panel' },
    el('div', { className: 'ops-panel-header' },
      el('span', { className: 'ops-panel-title' }, 'Needs attention'),
      el('span', { className: attention.length > 0 ? 'ops-badge has-items' : 'ops-badge' }, String(attention.length))),
    attentionContent);

  // Open customer orders
  const orderRows = data.orders.length > 0
    ? el('div', { className: 'ops-list' },
        ...data.orders.map((r) =>
          el('div', { className: 'ops-list-row' },
            el('span', { className: 'ops-amber-dot' }),
            el('span', { className: 'ops-row-label' }, r.description),
            el('span', { className: 'ops-row-badge' }, date(r.due_date)),
            el('span', { className: 'ops-row-chevron' }, '\u2192'))))
    : opsEmpty('orders', 'Nothing pending', '+ Create order', () => go('orders', 'new'));

  const ordersPanel = el('div', { className: 'ops-panel' },
    el('div', { className: 'ops-panel-header' },
      el('span', { className: 'ops-panel-title' }, 'Open customer orders'),
      el('span', { className: data.orders.length > 0 ? 'ops-badge has-items' : 'ops-badge' }, String(data.orders.length))),
    orderRows);

  // Open repairs
  const repairRows = data.repairs.length > 0
    ? el('div', { className: 'ops-list' },
        ...data.repairs.map((r) =>
          el('div', { className: 'ops-list-row' },
            el('span', { className: 'ops-amber-dot' }),
            el('span', { className: 'ops-row-label' }, r.article),
            el('span', { className: 'ops-row-badge' }, date(r.due_date)),
            el('span', { className: 'ops-row-chevron' }, '\u2192'))))
    : opsEmpty('repairs', 'Nothing pending', '+ Receive repair', () => go('repairs', 'new'));

  const repairsPanel = el('div', { className: 'ops-panel' },
    el('div', { className: 'ops-panel-header' },
      el('span', { className: 'ops-panel-title' }, 'Open repairs'),
      el('span', { className: data.repairs.length > 0 ? 'ops-badge has-items' : 'ops-badge' }, String(data.repairs.length))),
    repairRows);

  const opsRow = el('div', { className: 'ops-row' }, attentionPanel, ordersPanel, repairsPanel);

  show(pageHead, quickActions, bentoGrid, opsRow);
}
