// Small line icons on a 24 x 24 grid. They are decoration beside a text label.
const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  home: 'M4 11l8-7 8 7M6 10v10h12V10',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  eyeOff: 'M4 4l16 16M9.5 5.4A10 10 0 0112 5c6 0 10 7 10 7a18 18 0 01-3 3.7M6.5 7C3.7 8.9 2 12 2 12s4 7 10 7a10 10 0 004.4-1',
  pause: 'M9 6v12M15 6v12',
  play: 'M8 5l11 7-11 7z',
  bill: 'M12 5v14M5 12h14',
  plus: 'M12 5v14M5 12h14',
  bills: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  estimates: 'M6 3h9l4 4v14H6zM15 3v4h4M9 13h6M9 17h4',
  customers: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-4 4-6 8-6s7 2 8 6',
  stock: 'M6 4h12l4 6-10 11L2 10zM2 10h20M9 4l-2 6 5 11 5-11-2-6',
  check: 'M4 4h16v16H4zM8 12l3 3 5-6',
  rates: 'M3 17l6-6 4 4 8-9M15 6h6v6',
  orders: 'M5 4h14v17H5zM9 4V2h6v2M9 11h6M9 15h6',
  store: 'M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6',
  weborders: 'M5 8h14l1 13H4zM8.5 11V7a3.5 3.5 0 017 0v4',
  bookings: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5M9 15l2 2 4-4',
  coupons: 'M3 7h18v4a2 2 0 000 4v3H3v-3a2 2 0 000-4zM10 7v2M10 12v2M10 16v2',
  webschemes: 'M4 11a7 6 0 0114-1l3 1v4l-3 1-2 4h-3v-2h-3v2H7l-1-4a6 6 0 01-2-5zM9 8a6 6 0 014 0M16 12v.5',
  repairs: 'M14 6a4 4 0 005 5l-9 9a2.8 2.8 0 01-4-4l9-9zM14 6l3-3a4 4 0 014 4l-3 3',
  karigars: 'M4 20l9-9M11 5l8 8M14 2l8 8-3 3-8-8z',
  schemes: 'M12 3c4 0 8 1 8 3s-4 3-8 3-8-1-8-3 4-3 8-3zM4 6v6c0 2 4 3 8 3s8-1 8-3V6M4 12v6c0 2 4 3 8 3s8-1 8-3v-6',
  loans: 'M3 9l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18',
  purchases: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  accounts: 'M3 6h18v13H3zM3 10h18M16 15h2',
  staff: 'M9 5a3 3 0 100 6 3 3 0 000-6zM3 20c0-4 3-6 6-6s6 2 6 6M16 6a3 3 0 010 6M18 14c2 1 3 3 3 6',
  reports: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5',
  logout: 'M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9',
  'arrow-right': 'M5 12h14M12 5l7 7-7 7',
  package: 'M16.5 9.4l-9-5.19M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16zM3.27 6.96L12 12.01l8.73-5.05M12 22.08V12',
};

export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name] ?? PATHS.home);
  svg.append(path);
  return svg;
}
