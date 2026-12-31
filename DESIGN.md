# Design system

**Platinum.** A cool porcelain canvas, one rounded white work sheet, midnight ink, and gold used only as a point of light
(dots, the current bar, focus, the currency mark). The single expressive element is the large figure
(Manrope) for sales, totals and key numbers; everything else is Inter in sentence case.
Fonts are self-hosted in `public/fonts`. Everything lives in `public/styles.css`; shared components are built by `public/js/ui.js`.

> The tables below predate the Platinum redesign; `:root` in `public/styles.css` is the source of truth for tokens.

## Principles

1. **Edge to edge.** The window fills the screen. The sidebar is frosted over a soft backdrop and the work area is white.
2. **A section is a heading and a hairline.** Cards are for things you read as a unit: a key figure, a piece, a summary.
3. **One black button per view.** Everything else is outlined or reads as a link.
4. **Labels are bold, help is grey.** Fields are boxed, rounded and carry a faint shadow.
5. **Colour is information.** The only colour is a dot: gold or silver for the metal, and green, amber, blue or red for
   status. The word is always written beside it.

## Tokens

Use tokens only. Add a token in `:root` before introducing a new value.

### Colour

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--paper` | `#ffffff` | Work panel, cards, fields | |
| `--wash` | `#f6f6f7` | Quiet fills, table header, hover | |
| `--frost` | translucent warm grey | Sidebar | |
| `--line`, `--line-strong` | `#ebebed`, `#d6d6da` | Dividers, card edges | decorative |
| `--field-line` | `#8e929b` | Field edges | 3.1:1 on white |
| `--ink-3` | `#666a73` | Help text, labels | 5.4:1 on white, 4.6:1 on the sidebar |
| `--ink-2` | `#3f4046` | Navigation | 8.8:1 |
| `--ink` | `#111113` | Text, black button | 16:1 |
| `--danger` | `#b42318` | Errors, cancel | 6.6:1 |
| `--amber-ink` on `--amber-soft` | `#7a4a00` on `#fff7e6` | Notices | 7.0:1 |

Dots: `--dot-gold`, `--dot-silver`, `--dot-green`, `--dot-amber`, `--dot-blue`, `--dot-red`.
Readability floor: nothing below 12px, and 12px only for shortcut hints and chart labels. `:root` holds `--ink-3` `#555C68`,
`--field-line` `#8E929B` and `--gold-ink` `#86641C`. Field edges are a little darker than a light reference design on purpose, so people can see where to type.

### Type

Self-hosted: **Manrope** (`--figure-font`) for headings and large figures, **Inter** (`--text-font`) for body, fields and tables,
**JetBrains Mono** (`--mono`) for tag numbers and HUIDs. Both numbers and text use tabular figures where money is shown.

| Token | Size | Use |
|---|---|---|
| `--size-total` | 34 | Bill total |
| `--size-figure` | 26 | Key figures |
| `--size-title` | 24 | Page title, semibold |
| `--size-section` | 17 | Section heading |
| `--size-body` | 15 | Body, fields |
| `--size-small` | 14 | Buttons, labels |
| `--size-caption` | 13 | Help text, badges |

### Space and shape

Spacing `--s1` 4 to `--s8` 64. Radius `--radius` 10, `--radius-small` 8, `--radius-large` 14. Controls 44 high, small 32.
Motion `--ease` 160ms, switched off for reduced motion. Below 1180 the two-column layouts stack; below 800 the sidebar
becomes a menu and the window is simply the page.

## Dark sidebar, light content

The sidebar and the frame around the work sheet are dark (`--stone-bg`); everything you read or type into is light,
except on the sign-in page. `#side` and `.auth` redefine the colour tokens with dark values, so components inside them need no rules of their own. Never write a
fixed colour in a rule: add a token. Body text is 16px (`--size-body`), weights 400 / 500 / 600.

## Components

| Component | Build with | Notes |
|---|---|---|
| Button | `button()`, `action()` | black, `ghost` outlined, `ghost small` link style, `danger`, `wide` |
| Field | `field()`, `fields()` | bold label, boxed input, 4px focus ring |
| Section | `panel(title, content, ...actions)` | heading and hairline |
| Key figure | `figures([[label, value, tone]])` | tone `gold`, `silver`, `warn` adds a dot |
| Table | `table()`, `searchable()` | grey header band; `num` and `wrap` columns |
| Status badge | `status(word)` | outlined badge with a coloured dot |
| Side sheet | `formDialog()` | floating rounded sheet; full screen on phones |
| Totals | `totalsList()` | |
| Piece card | `.tray > button.piece` | black edge when on the bill; price is before GST |
| Choice card | `.chips.pay > button.chip` | radio dot, black edge when chosen |
| Summary card | `form.ticket` | pieces, customer, payment, total, save |
| Job board | `board()`, `viewSwitch()` | orders and repairs |
| Quick search | `openPalette()` | Ctrl K |
| Sign-in | `authScreen()` in `views/login.js` | dark page, a 20rem form beside a silent demo video (under it below 1000px; its poster and controls stay when motion is off), the form inside the table facet of a very large, faint cut stone. The stone turns once in 4 minutes and its facets gleam; this is the one decorative loop in the app. The pause button stops it and the video, and both are still for reduced motion |
| Notice, empty state | `.notice`, `emptyState()` | |

Shortcuts: **Ctrl K** quick search, **F2** new bill, **F9** save bill. `go(route, 'new')` opens a screen with its
new-record form.

### Usability rules

- Say what is missing next to a button that cannot be used yet.
- A job card has one main button for the next step.
- Keep the total in view while billing. Narrow screens get a **View bill** bar.
- Warn when today's metal rates were not saved.
- An empty screen says how to start.

### Accessibility

- Every field has a visible label or an `aria-label`. Focus draws a ring; keyboard focus on buttons draws a 2px outline.
- The side sheet and quick search are native modal dialogs: Escape closes, focus stays inside.
- Menu group headings stay in the page for screen readers and show as dividers.
- Messages use `role="status"`, form errors `role="alert"`.
