# Jewellery Billing

Billing and back office for a jewellery shop. Needs Node.js 24 or newer. There are no packages to install.

## Demo

```powershell
npm run demo
```

Open http://127.0.0.1:3001. The sign-in screen shows an admin login and a counter staff login; press **Sign in**.
The logins are defined in `src/demo/seed.js`.

Demo mode uses its own database (`data/demo.db`), listens on this computer only and is filled with made-up sample data.
The sample metal rates are not market rates. To start the demo again from scratch, stop it and run:

```powershell
npm run demo:reset
```

## Your shop

```powershell
npm start
```

Open http://127.0.0.1:3000. The first visit asks you to create your own admin login. The shop database
(`data/shop.db`) is separate from the demo and has no preset logins.

```powershell
npm test
```

## Features

| Area | What it does |
|---|---|
| Counter | Billing by tag scan or search, wastage, making and stone charges, discount, split payments, credit and dues, old gold exchange, estimates, cancellation with reason |
| Stock | Gold and silver, HUID, barcode labels (Code 128), branches and transfers, stock check by scanning, cost price |
| Metal rates | Fetch live gold and silver prices, add your premium, save as shop rates, rate history |
| Services | Customer orders with advances, repairs with service invoices, karigar metal and labour ledger, savings schemes, gold loans |
| Customers | Purchase history, dues, birthdays and anniversaries, opening a bill message in WhatsApp |
| Back office | Suppliers and purchases, double-entry books, vouchers, staff attendance, advances, commission and payslips |
| Reports | Sales, GST by HSN, collections, dues, purchases, stock value, old gold, day book, trial balance, profit and loss, balance sheet, CSV export |
| Control | Admin and staff logins, activity log, database backup |

Staff can work the counter, stock check, orders, repairs and schemes. Only admins see purchase cost, change stock
and rates, cancel bills, give gold loans and open the back office.

## One set of books

- There is one stock ledger. There is no hidden or tax-free stock, and no login sees a different set of sales.
- Every sale raises a GST invoice. Estimates take no money and move no stock.
- Bills, payments, journal entries and the activity log cannot be deleted from the app, and the database blocks edits
  to ledger lines. Mistakes are fixed by cancelling or reversing, which stays on record.

## Rules built in: confirm them with your accountant

- GST: 3% on jewellery (HSN 7113), charged on the full sale value even when old gold is exchanged. Repairs default to 18% (SAC 9987).
- Cash from one customer must stay below ₹2,00,000 a day, and bills of ₹2,00,000 or more need a PAN.
- Savings schemes are limited to 11 months. Deposit schemes are regulated.
- Gold loans are limited to 75% of metal value, with simple interest on a 30-day month. Lending needs the right licence.
- Salary: each absent day costs 1/30 of the monthly salary and a half day 1/60.

## Not included

These need hardware, paid services or separate apps: RFID, weighing scale link, e-invoice and e-way bill,
GST return filing, TDS/TCS, automatic WhatsApp or SMS, MCX feed, AI photo or voice tools,
online store, customer or mobile apps, and offline sync between branches.

## Gold and silver prices

Live prices come from gold-api.com and are international spot prices in rupees, not your local retail rate.
Set the premium percentages, check the figures, then save.

## Data and backup

Admins can use **Settings, Download backup** for a complete copy of the database. Keep backups somewhere safe:
they contain customer details. The app listens on this computer only. Put it behind HTTPS before opening it to a
network. Sign-ins are cleared when the app restarts.
