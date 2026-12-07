# DESIGN.md: WahaDesk Mobile

## Design Read

Reading this as: mobile-first WhatsApp HTTP API (WAHA) client workspace for self-hosted operators and support teams, in a warm-neutral utility style with a single calm forest-green accent, dial ENERGY 1 / RHYTHM 2 / MOTION 1.

## Dial Settings

- **ENERGY 1 (Calm):** Utilitarian clarity built for daily message handling without visual noise or marketing ornament.
- **RHYTHM 2 (Balanced):** Consistent conversation list and settings panels punctuated by distinct session strip, bubble pairs, and sheet overlays.
- **MOTION 1 (Minimal purposeful feedback):** Tactile press, hover, focus, and sheet open/close transitions only; zero looping pulses, zero entrance stagger, and zero motion under `prefers-reduced-motion: reduce`.

## Identity & Motif

- **Product mark (placeholder per R-23):** Geometric square emblem in `#1B5E42` carrying an architectural folded-message "W" monogram in `#F7F6F3`. Marked clearly as a geometric placeholder until a custom brand icon is supplied.
- **Identity motif:** A crisp 3px functional color bar on session chips and active session rows that identifies which WAHA session a thread belongs to at a glance, paired with flat tonal surface elevation and sharp tabular timestamps.

## Color Tokens (WCAG AA Verified)

Limit: 2 neutral base planes + 1 calm forest-green accent, plus semantic status tones reserved exclusively for real states.

### Light Theme (`:root`)

- `--ground`: `#F4F5F4` (mineral-stone neutral canvas to reduce glare on mobile screens)
- `--surface`: `#FFFFFF` (primary reading cards, chat rows, incoming bubbles)
- `--raised`: `#EAECEB` (secondary chips, search input field, composer field)
- `--active`: `#E4ECE7` (selected chat/session surface)
- `--border`: `#DFE2E0` (structural 1px dividers)
- `--control`: `#8B918D` (control borders >= 3:1 non-text contrast against white)
- `--text`: `#141716` (16.51:1 on ground, 18.04:1 on surface)
- `--muted`: `#525855` (6.66:1 on ground, 7.28:1 on surface, 6.13:1 on raised)
- `--accent`: `#1B5E42` (calm forest green; 7.70:1 with `#FFFFFF` ink; reserved for primary actions, unread badges, and active tab cue)
- `--accent-ink`: `#FFFFFF`
- `--accent-soft`: `#E5F2EC`
- `--accent-soft-ink`: `#134731` (9.25:1 on `--accent-soft`)
- `--bubble-out-bg`: `#E5F1EB`
- `--bubble-out-text`: `#11241B` (14.02:1 on `--bubble-out-bg`)
- `--bubble-out-meta`: `#315243` (7.49:1 on `--bubble-out-bg`)
- `--danger`: `#B4232C` (6.53:1 on surface)
- `--danger-soft`: `#FDECEC`
- `--danger-soft-ink`: `#8E1B22` (7.89:1 on `--danger-soft`)
- `--warn-soft`: `#FEF5E4`
- `--warn-soft-ink`: `#7A4106` (7.50:1 on `--warn-soft`)

### Dark Theme (`:root[data-theme="dark"]`)

- `--ground`: `#101211` (true neutral dark charcoal, avoiding blue-slate cast)
- `--surface`: `#181B19` (elevated surface by lightness step)
- `--raised`: `#222624` (chips, inputs, composer surface)
- `--active`: `#1D2621` (selected item surface)
- `--border`: `#292E2B` (structural 1px divider)
- `--control`: `#68706B` (3.40:1 on surface, 3.69:1 on ground)
- `--text`: `#F3F5F4` (17.17:1 on ground, 15.85:1 on surface)
- `--muted`: `#A6AFA9` (8.35:1 on ground, 7.71:1 on surface, 6.80:1 on raised)
- `--accent`: `#48B884` (7.28:1 with `#0B1913` ink, 7.00:1 on surface)
- `--accent-ink`: `#0B1913`
- `--accent-soft`: `#162A21`
- `--accent-soft-ink`: `#6BD1A0` (8.11:1 on `--accent-soft`)
- `--bubble-out-bg`: `#183226`
- `--bubble-out-text`: `#EAF5EF` (12.35:1 on `--bubble-out-bg`)
- `--bubble-out-meta`: `#9AC2AE` (7.03:1 on `--bubble-out-bg`)
- `--danger`: `#F06C76` (5.88:1 on surface)
- `--danger-soft`: `#2D181B`
- `--danger-soft-ink`: `#F48A92` (7.07:1 on `--danger-soft`)
- `--warn-soft`: `#2B2214`
- `--warn-soft-ink`: `#EDB964` (8.74:1 on `--warn-soft`)

## Typography

- **Primary family:** `@fontsource-variable/plus-jakarta-sans`, system-ui, sans-serif. Chosen because its open counters, clean Indonesian diacritic/punctuation rhythm, and steady stroke width stay legible on dense 390px phone screens without feeling sterile.
- **Technical monospace:** `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` used strictly for WhatsApp JIDs, server URLs, session logs, and numeric counters alongside `font-variant-numeric: tabular-nums`.
- **Scale:** Page title `clamp(1.25rem, 1.15rem + 0.4vw, 1.5rem)` (`20px` to `24px`), section headings `16px`, body and chat text `14px` to `15px`, metadata and timestamps `12px` (never smaller than `12px`).

## Spacing, Radii, and Mobile Layout Rules

- **Viewport & keyboard resilience:** Root shell locked to `100dvh` with `viewport-fit=cover` and `interactive-widget=resizes-content`, plus `env(safe-area-inset-*)` padding so the Android software keyboard pushes the message composer above the keyboard without clipping.
- **Three responsive layout bands:**
  - `< 640px` (Phone): Single-pane navigation (`Pesan`, `Sesi`, `Setelan` in a compact 58px bottom nav bar). Entering a chat hides the bottom bar so the composer owns the bottom thumb zone.
  - `640px to 839px` (Tablet portrait): Persistent 84px left rail with clear labels, keeping full width for the active list, chat room, or settings view.
  - `>= 840px` (Tablet landscape / Desktop): Left 84px rail, 364px chat list column, and fluid conversation workspace side by side.
- **Radii (deliberate hierarchy, not uniform pills):**
  - `--radius-panel`: `12px` (cards, modal sheets, media frames)
  - `--radius-control`: `8px` (buttons, inputs, composer box)
  - `--radius-bubble`: `14px` (with `4px` corner anchor on sender side)
  - `--radius-tag`: `6px` (session status indicators, quick filter buttons)
- **Touch targets:** Every clickable button, tab, chip, and action item has a minimum `44px x 44px` hit box and at least `6px` spacing between neighbors.

## One-Line Reasons for Major Visual Decisions (R-31)

- **Color (`#F4F5F4` + `#1B5E42`):** Mineral-stone neutral ground reduces mobile screen glare during long customer-support replies while one forest-green hue reserves visual weight strictly for unread messages and send actions.
- **Layout (push navigation + hidden bottom bar inside chat):** Eliminates desktop sidebar bloat on 360px to 412px phones and frees the entire bottom thumb zone for message typing and attachments.
- **Typography (`Plus Jakarta Sans Variable` + `tabular-nums`):** Crisp open letterforms keep Indonesian chat threads readable at 14px, while tabular digits prevent timestamps and queue counts from jittering when messages update.
- **Spacing (`12px` / `16px` mobile gutter, `68px` chat rows):** Tighter mobile margins maximize message preview width without horizontal scroll while keeping adjacent rows comfortably separable by thumb.
- **Flat surfaces & selective shadows:** Surfaces separate via 1px hairline borders and tonal steps rather than heavy drop shadows, reserving shadow strictly for floating action sheets, popovers, and dialogs.
- **Custom utilitarian inline SVGs:** A small 1.75px square-cap icon set keeps bundle size under a few kilobytes and avoids generic template icon aesthetics.
