# Finance OS Design System — "Ledger Ink"

The institutional confidence of a well-kept ledger: warm paper, green ink, precise numerals.
Light-first (a CA triaging notices in a bright office at 11am); dark mode is a warm-charcoal
sibling for late filing nights, never blue-black.

Every component reads color through the CSS custom properties in
`frontend/src/app/globals.css`. Never hardcode hex values in components; never use pure
`#000`/`#fff`. All tokens are OKLCH, tinted toward the brand hues (paper hue 85, ink hue 168).

## Typography

| Role | Font | CSS var | Tailwind | Usage |
|---|---|---|---|---|
| Display | Newsreader (opsz) | `--font-display` | `font-display` | Page titles (h1 level), landing display, report headers. Weight 500–600, tight leading. |
| UI / body | Instrument Sans | `--font-sans` | `font-sans` (default) | Everything else. |
| Numeric / code | IBM Plex Mono | `--font-plex-mono` | `font-mono` | Amounts, GSTIN/PAN, notice numbers, dates, confidence %. Always `.tabular-nums` for columns of figures. |

Base body 14px / 1.5. Type scale (use these, not arbitrary px): 11 (microtype), 12, 13 (UI default small), 14 (body), 16, 18, 22, 28, 36, 48 (landing only). Hierarchy by weight + size contrast ≥ 1.25 ratio. Body copy line length ≤ 72ch.

## Color tokens (semantics unchanged from v2 — components keep working)

Surfaces `--bg-page / --bg-surface / --bg-elevated / --bg-hover / --bg-muted`; borders
`--border-subtle / -default / -emphasis`; text `--text-primary / -secondary / -muted / -subtle / -disabled`;
accent `--accent / --accent-strong / --accent-soft / --accent-edge`; semantic
`--success / --warning / --danger / --info` each with `-soft`.

Strategy: **Restrained** in-app (accent ≤ 10% of any screen; danger reserved for risk/overdue only).
The landing page may go **Committed** (ink-green carries large surfaces).

- Accent = deep emerald ink `oklch(0.49 0.105 172)` (light) / mint `oklch(0.80 0.12 168)` (dark).
- Danger = burnt sienna, not pure red. Warning = bronze amber. Info = slate blue.
- Success ≠ accent: success is hue 148 (clear green), accent is hue 172 (teal-leaning ink).

## Banned patterns (match-and-refuse; rewrite the element if you reach for one)

1. **Side-stripe accents** — `border-left/right > 1px` colored, and the old `.stat-strip` /
   `.stat-stripe-left` utilities (deleted). Use full-border tints, background tints, or a leading
   icon/number instead.
2. **Gradient text** (`background-clip: text`). Solid color; emphasis via weight/size.
3. **Glassmorphism** (decorative backdrop blur). Solid surfaces with borders.
4. **Hero-metric template** (big number + small label + gradient accent grid of identical cards).
   Metric groups must vary in width/density or merge into tables/lists.
5. **Identical card grids** — vary span, density, or collapse into a list.
6. **Modal-first** — prefer inline & progressive disclosure; `window.confirm()` is forbidden,
   use the existing modal components.
7. **Emoji as icons** — react-icons/fi (Feather) only, consistent sizes (14/16/18px).
8. **Em dashes in copy** — use commas, colons, periods.

## Motion

framer-motion is installed. 150–250ms, ease-out curves (`[0.16, 1, 0.3, 1]`), transform/opacity
only. One orchestrated entrance per page (staggered list/card reveal ≤ 60ms apart), micro
feedback on hover/press. Respect `prefers-reduced-motion` (already global). No bounce, no
elastic, no scale-on-hover that shifts layout.

## Components

- `.surface-card` = bordered, 12px radius, shadow-sm; hover raises border-emphasis. No nesting cards.
- `.pill` = 24px tall, 999px radius, tinted bg + readable fg (use `--*-soft` pairs).
- `.microtype` = 11px / 600 / uppercase / 0.08em tracking for group labels.
- Buttons: use `frontend/src/components/ui/Button.tsx` (heights: sm=32, md=36, lg=40). Primary =
  accent fill; secondary = bordered surface; ghost = text only; danger = danger fill.
- Loading: shared `Skeleton` only — no ad-hoc `animate-pulse` divs. Empty states: icon + one
  sentence + primary action.
- Focus: rely on the global `:focus-visible` ring. Interactive elements get `cursor-pointer`.

## Voice

Sentence case everywhere (buttons, titles, labels). Copy earns its place: no restated headings.
Numbers formatted: ₹ with Indian digit grouping, dates as `12 Jun 2026`, deadlines as relative
("due in 6 days") with absolute on hover/secondary line.

---

## v4 addendum — the landing register & AI surfaces (2026-06-12)

The marketing surface at `/` runs a deliberately DIFFERENT register from the
app: "midnight ledger" — dark ink (`.landing-root` scoped tokens), serif
display headlines, ONE gradient-text moment per viewport, and translucent
`.landing-card` panels. These remain **banned inside the dashboard**; the
contrast is the point — the product opens on warm paper, so signing in
feels like the lights coming on. All landing styles are scoped under
`.landing-root` and cannot leak into app surfaces.

New app-register components (all token-native, both themes):

- **Command palette** (`.cmdk-*`): ⌘K, bordered elevated panel, accent-soft
  selection — no glass, no gradients.
- **Copilot panel**: right dock, `.copilot-markdown` typography, citation
  chips in accent-soft, tool-trace microtype. Out-of-scope answers render
  on `--warning-soft`, never danger.
- **Knowledge graph**: node colors map to the semantic palette (client =
  accent, authority = info, notice = warning, document = success, user =
  danger); risk rings only on critical/high.
- Motion: framer-motion surfaces wrap in `MotionConfig reducedMotion="user"`
  so JS-driven springs honor `prefers-reduced-motion` (the global CSS rule
  only covers CSS transitions).
