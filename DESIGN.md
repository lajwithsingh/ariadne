# DESIGN.md — Ariadne

The design system for every Ariadne screen. Agents follow it exactly; a change to it is a decision
recorded in `docs/PROGRESS.md`.

Ariadne's visual language is adapted from the VoltAgent design analysis in
[VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md)
(`design-md/voltagent/DESIGN.md`, MIT licence, © 2026 VoltAgent): a near-black canvas, hairline
cards, Inter with a monospace partner, calm type. Ariadne keeps that structure and changes the
meaning of colour: **here colour carries clinical state, not brand.** Ariadne has its own name and
mark; nothing copies VoltAgent's logo, lightning glyph, wording or page layouts.

## 1. Principles

1. **Calm and exact.** A clinician should read the answer in two seconds and trust it in ten. No
   gradients, no illustrations, no shadows on cards, no decoration that is not information.
2. **Colour is a verdict.** Green means *eligible*. Nothing else in the product is green: not
   buttons, not links, not success toasts, not "verified", not the logo.
3. **Never colour alone.** Every state also has an icon and a word, so it survives colour blindness,
   greyscale printing and screen readers.
4. **Show the thread.** Every verdict can be opened into its proof: the rule's exact words, the
   patient fact, and the graph path between them. The route line is the only ornament in the product.
5. **Quiet about privacy, loud about proof.** The request counter is always visible and always small.

## 2. Colour

### Surfaces and text (dark, the default)

| Token | Hex | Use | Contrast on canvas |
| --- | --- | --- | --- |
| `--canvas` | `#101010` | Page background; the only page surface | — |
| `--canvas-soft` | `#1a1a1a` | Inputs, code and proof blocks, table headers | — |
| `--hairline` | `#3d3a39` | 1 px borders of cards, rows, dividers (decorative) | 1.7 : 1 |
| `--hairline-strong` | `#75716e` | Borders that identify a control (inputs, outline buttons, checkboxes) | 3.9 : 1 (WCAG 1.4.11) |
| `--ink-strong` | `#ffffff` | Headlines, the verdict word, primary button fill | 18.9 : 1 |
| `--ink` | `#f2f2f2` | Default text | 17.0 : 1 |
| `--body` | `#bdbdbd` | Secondary text | 10.1 : 1 |
| `--mute` | `#8b949e` | Captions, fine print, timestamps | 6.2 : 1 |

### Clinical state (the only chromatic colours)

| Token | Hex | Icon + word | Meaning | Contrast on canvas / soft |
| --- | --- | --- | --- | --- |
| `--eligible` | `#00d992` | ✓ Eligible | Every rule evaluated true for this patient | 10.3 / 9.4 |
| `--ruled-out` | `#ff6b6b` | ✕ Ruled out | At least one rule evaluated false | 6.9 / 6.3 |
| `--check` | `#f5b544` | ? Needs checking | No rule false, at least one unknown | 10.5 / 9.6 |

Tints for backgrounds behind state (pills, proof-row bars): the state colour at 12% opacity on
`--canvas`, with the text in the full state colour. Never fill a large area with a state colour.

Other meanings use ink, not colour: "verified" claims in *Check an AI* are ink with a ✓ (verified
is not eligible); "contradicted" uses `--ruled-out`; "unverifiable" uses `--check`. Links are
`--ink` with an underline. Focus rings are 2 px `--ink-strong` with 2 px offset.

### Print and export (light; feature 6)

| Token | Hex | Contrast on white |
| --- | --- | --- |
| background | `#ffffff` | — |
| text | `#111111` | 18.9 : 1 |
| secondary | `#555555` | 7.5 : 1 |
| eligible | `#0a7a52` | 5.4 : 1 |
| ruled out | `#b42318` | 6.6 : 1 |
| needs checking | `#8a5a00` | 5.9 : 1 |

## 3. Typography

- **Inter** for everything a person reads; **JetBrains Mono** (SF Mono where installed) for anything
  a machine produced: NCT ids, rule text quoted from a record, MeSH ids, Cypher, counts, scores.
- Both fonts are **self-hosted** (`web/fonts/`, OFL licences included). No font CDN: the app runs
  offline and under a strict CSP.
- OpenType features `"calt"`, `"rlig"`, `"tnum"` (tabular numbers wherever numbers line up).

| Token | Size / line | Weight | Tracking | Use |
| --- | --- | --- | --- | --- |
| `display-xl` | 60 / 60 px | 400 | -0.65 px | Evidence screen headline numbers only |
| `display-lg` | 36 / 40 px | 400 | -0.9 px | Screen titles |
| `display-md` | 24 / 32 px | 700 | -0.6 px | Card titles, verdict word on the patient screen |
| `display-sm` | 20 / 28 px | 600 | 0 | Trial titles in lists |
| `eyebrow` | 14 / 20 px | 600 | 2.52 px, uppercase | Section labels ("WHY", "WHAT WOULD CHANGE IT") |
| `body-lg` | 15 / 24 px | 400 | 0 | Landing lead text |
| `body-md` | 14 / 22 px | 400 | 0 | Default body, every screen (compact density, owner decision 2026-12-12) |
| `body-sm` | 13 / 18 px | 400 | 0 | Secondary body, table cells |
| `caption` | 12 / 16 px | 400–500 | 0 | Fine print, the "not medical advice" line |
| `code` | 12 / 16 px | 400–550 | 0 | Mono roles above |
| `button` | 16 / 24 px | 600 | 0 | Button labels |

Display type stays at weight 400: calm, never shouting. Mobile scales `display-xl` to 32 px and
`display-lg` to 28 px.

## 4. Space, shape, depth

- **Spacing:** 4 px base. Tokens `xxs 2 · xs 4 · sm 8 · md 12 · lg 16 · xl 20 · 2xl 24 · 3xl 32 ·
  4xl 40 · 5xl 48 · 6xl 64`. Card padding 24; section padding 48 vertical, 32 horizontal (16 mobile).
- **Radius:** 4 px inline chips · 6 px buttons and inputs · 8 px cards and proof blocks ·
  9999 px status pills only.
- **Depth:** level 0 flat bands; level 1 hairline card (default); level 2 hover glow
  `0 0 15px rgba(92,88,85,.2)`; level 3 dialogs `0 20px 60px rgba(0,0,0,.7)` with a 1 px inset ring.
  No material drop shadows on cards.
- **Dividers:** 1 px `--hairline` between rows; 1 px dashed `rgba(79,93,117,.4)` between sections.

## 5. Layout

- App shell: top bar (Ariadne mark, the four screens, the request counter, offline badge), content
  max-width 1280 px, 12-column grid with 24 px gutters.
- Screens: **Patient**, **Check an AI**, **Trial team**, **Evidence**.
- Breakpoints: mobile < 768 (one column, nav becomes a bottom tab bar of the four screens), tablet
  768–1023 (two columns), desktop ≥ 1024 (list + detail side by side).
- Controls are 34 px tall and never smaller than the 24 × 24 px WCAG 2.2 minimum; this is a laptop and desktop app.

## 6. Components

| Component | Spec |
| --- | --- |
| `button-primary` | `--ink-strong` fill, `--canvas` text, 6 px, 5 × 12 px padding, 34 px tall. One per view. |
| `button-outline` | `--canvas` fill, `--ink` text, 1 px `--hairline-strong`, otherwise as primary. |
| `button-ghost` | No fill or border, `--ink` text, underline on hover. |
| `text-input` / note box | `--canvas-soft` fill, 1 px `--hairline-strong`, 6 px; note box uses `body-md`, a visible "This note stays on this device" caption, and never autocompletes. |
| `verdict-pill` | Pill, 12% state tint, state-colour text, icon + word (`✓ Eligible`, `✕ Ruled out`, `? Needs checking`). |
| `trial-card` | Level-1 card: verdict pill, trial title (`display-sm`), NCT id (mono chip), phase, distance in rules ("1 fact away"), and the single most important reason in one line. |
| `proof-tree` | `--canvas-soft` block, 8 px. One row per rule: a 2 px left bar in the state colour, the rule's exact words in mono with the matched span underlined, the patient fact it met, and a disclosure to open the graph path (`concept → BROADER → concept`). AND/OR/EXCEPT nodes are labelled in `eyebrow`. |
| `route-map` (S1) | SVG on the canvas: hairline nodes, the route as a 2 px `--ink` line; only the final eligible node is green. Each step names the fact or test that unlocks it. Animates once, 400 ms, skipped under reduced motion. |
| `claim-row` (S2) | The AI's sentence quoted, then the check: ✓ Verified (ink), ✕ Contradicted (red, with the rule that contradicts it), ? Unverifiable (amber). |
| `lockout-counter` (S3) | `display-xl` mono tabular number with an `eyebrow` label; counts change by interpolation, never jump. |
| `request-counter` | Mono chip in the top bar: "privacy check: 0 network requests since your note". Red only if a request ever happens. |
| `data-table` | `--canvas-soft` header in `eyebrow`, `body-sm` cells, 8 × 12 px padding, 1 px row hairlines, tabular numbers right-aligned. |
| `disclaimer` | `caption` line under every verdict: "Ariadne explains trial rules. It is not medical advice." Always visible, never collapsible. |
| `empty-state` | One sentence and one action; no illustration. |
| `toast` | Level-2 card, `body-sm`, no state colour unless it reports a state. |

## 7. Motion

150–200 ms ease-out for hover, focus and disclosure; 400 ms for the route draw. Nothing bounces,
nothing loops. `prefers-reduced-motion` turns all of it off.

## 8. Accessibility (WCAG 2.2 AA, checked by axe-core in CI)

Text contrast at least 4.5 : 1 (all tokens above pass); control borders at least 3 : 1; full
keyboard use with a visible focus ring; `aria-live="polite"` on results that update while typing;
verdict pills expose their word, not just their icon; the route map has a text equivalent list.

## 9. CSS tokens

```css
:root {
  --canvas:#101010; --canvas-soft:#1a1a1a; --hairline:#3d3a39; --hairline-strong:#75716e;
  --ink-strong:#ffffff; --ink:#f2f2f2; --body:#bdbdbd; --mute:#8b949e;
  --eligible:#00d992; --ruled-out:#ff6b6b; --check:#f5b544;
  --eligible-tint:rgba(0,217,146,.12); --ruled-out-tint:rgba(255,107,107,.12); --check-tint:rgba(245,181,68,.12);
  --font-sans:"Inter",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  --font-mono:"JetBrains Mono","SFMono-Regular",Menlo,Consolas,monospace;
  --r-chip:4px; --r-control:6px; --r-card:8px; --r-pill:9999px;
  --s-xxs:2px; --s-xs:4px; --s-sm:8px; --s-md:12px; --s-lg:16px; --s-xl:20px;
  --s-2xl:24px; --s-3xl:32px; --s-4xl:40px; --s-5xl:48px; --s-6xl:64px;
  --glow:0 0 15px rgba(92,88,85,.2); --dialog:0 20px 60px rgba(0,0,0,.7);
}
@media print {
  :root { --canvas:#ffffff; --canvas-soft:#f5f5f5; --hairline:#d0d0d0; --hairline-strong:#767676;
    --ink-strong:#000000; --ink:#111111; --body:#333333; --mute:#555555;
    --eligible:#0a7a52; --ruled-out:#b42318; --check:#8a5a00; }
}
```

## 10. Do and don't

**Do:** keep one primary button per view; quote rule text verbatim in mono; put the verdict word
before the reason; show the proof one click away; keep the patient screen at 18 px body.

**Don't:** use green for anything but eligible; colour without an icon and a word; add shadows,
gradients, stock images or illustrations; load fonts or scripts from a CDN; copy VoltAgent's logo,
copy or page layouts; show a verdict without the not-medical-advice line.
