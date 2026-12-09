# Handoff: Home Assistant dashboard — Kerstboom toggle (v9)

> **v9 = v8 + one seasonal feature: a Christmas tree toggle.** If v8 is already implemented, only do this:
> 1. **New optional card config `christmasTree`.** It names the smart plug that powers the tree and the room it stands in. Not configured = nothing changes.
> 2. **Room tile**: a tree button in the glyph column, plus a twinkling garland along the top of the tile while the tree is on.
> 3. **Room sheet**: a festive **Kerstboom** card under the room's lights.
>
> There is **no settings UI** for this. Configuration lives in the card YAML only.

Everything not mentioned here stays as in v8. `Dashboard Adaptief.dc.html` in this folder is the source of truth: open the Living sheet (prop `sheet` = `kamer`) to see the card, and set the `treeEntity` tweak to an empty string to see the not-configured state.

---

## 1. Config

```yaml
christmasTree:
  entity: switch.stekker_2   # required — the smart plug the tree string is plugged into
  area: living               # optional — area id of the room with the tree, default: living
```

- Add `christmasTree?: { entity: string; area?: string }` to the card config type.
- **Hide everything** (tile button, garland, sheet card) when `christmasTree` is missing, `entity` is empty, or `hass.states[entity]` doesn't exist. Same rule as `kioskEntity` in v8.
- The tree is a plain on/off plug: state from `hass.states[entity].state === 'on'`, switched with `<domain>.turn_on` / `turn_off` on the entity's own domain (works for `switch.*`, `light.*` and `input_boolean.*`, so a spare plug exposed as any of them just works).
- If the entity is `unavailable`, show the off look and disable the controls (`aria-disabled`, no toggle).
- If `area` doesn't match a room on the dashboard, nothing is shown.

## 2. Room tile

Only on the tile whose area matches `christmasTree.area`.

- **Tree button** in the glyph column, directly under the light bulb (before window/AC glyphs). A real `<button>`, `aria-label="Kerstboom"`, `aria-pressed`, padding 8, 16 px icon.
  - Icon: `mdiPineTree` (`M10,21V18H3L8,13H5L10,8H7L12,3L17,8H14L19,13H16L21,18H14V21H10Z`) plus a star dot `<circle cx=12 cy=3 r=2.4>`.
  - On: icon `oklch(0.50 0.13 150)`, star `oklch(0.80 0.16 85)`. Off: icon `--glyph-idle` (`#b4afa5`), star transparent.
  - Tap toggles the plug and **stops propagation** (it must not open the sheet), like the light button.
- **Garland** (only while the tree is on): `aria-hidden`, `pointer-events:none`, absolutely positioned `top:0; left:16px; right:16px; height:16px; z-index:1`.
  - Wire: SVG `viewBox="0 0 200 12"`, `preserveAspectRatio="none"`, path `M0 2 Q25 12 50 2 Q75 12 100 2 Q125 12 150 2 Q175 12 200 2`, stroke `#8a877f` at 0.55, 1 px, `vector-effect: non-scaling-stroke`.
  - 7 bulbs at 12.5 % steps (12.5 … 87.5 %), `top` alternating 7 px (in a sag) / 2 px (at a peak). Bulb 5×7 px, `border-radius: 50% 50% 45% 45%`, glow `box-shadow: 0 0 6px <colour>`.
  - Colours, left to right: red `oklch(0.62 0.2 25)`, gold `oklch(0.84 0.15 85)`, green `oklch(0.6 0.15 150)`, blue `oklch(0.64 0.13 245)`, red, gold, green.
  - Twinkle: `xmTwinkle` 1.6 s ease-in-out infinite, delays 0 / 0.5 / 1 / 0.25 / 0.75 / 1.25 / 0.4 s.

## 3. Kerstboom card in the room sheet

Placed after the room's light rows. The whole card is one `<button>` with `aria-pressed` (tap anywhere toggles). `min-height:100px`, radius 20, padding `14px 16px 14px 12px`, gap 14, `overflow:hidden`, background transition 240 ms.

| | On | Off |
| --- | --- | --- |
| Background | `radial-gradient(120% 140% at 12% 18%, oklch(0.43 0.09 155), oklch(0.27 0.06 165))` | `#eae7e0` |
| Title `Kerstboom` (17/500, −0.015em) | `#fbfaf7` | `#111318` |
| Entity id (mono 10) — the configured `entity` | `oklch(0.86 0.05 150)` | `#6e6b64` |
| Status (mono 11, uppercase) | `aan · fijne feestdagen` in `oklch(0.88 0.13 88)` | `uit · tik om te laten stralen` in `#6e6b64` |
| Tree fill / trunk | `oklch(0.60 0.13 150)` / `oklch(0.48 0.07 55)` | `#b4afa5` / `#a8a49c` |
| Tinsel | `oklch(0.88 0.12 88 / 0.85)` | `#d8d4cc` |
| Baubles A / B / C | red `oklch(0.64 0.21 25)` / gold `oklch(0.86 0.15 88)` / blue `oklch(0.72 0.12 240)` | all `#d8d4cc` |
| Star | `oklch(0.86 0.16 88)` + glow | `#c7c3ba` |
| Switch track (52×30, radius 15) | candy cane: `repeating-linear-gradient(135deg, oklch(0.58 0.19 25) 0 6px, #fbfaf7 6px 12px)` | `#d6d2ca` |
| Knob (24 px `#fbfaf7`, star glyph 12 px) | `left:25px`, star `oklch(0.70 0.15 80)` | `left:3px`, star `#c7c3ba` |

- **Tree illustration**: 56×70 px SVG, `viewBox="0 0 48 60"`, `aria-hidden`. Copy the paths straight from the design file: tiers, trunk, two tinsel swoops, 8 baubles (`class="xm-bulb"`, staggered delays) and the star (`class="xm-star"`).
- **Snow** (on only): 7 white dots (3–4 px) across the card, falling 118 px over 3.6 s linear, staggered delays 0–3 s.
- Drive the on/off CSS with a `data-xmas="on|off"` attribute on the card, as the design does.

## 4. Motion

```css
@keyframes xmTwinkle { 0%, 100% { opacity:1 } 50% { opacity:0.28 } }
@keyframes xmFall { 0% { transform:translateY(-8px); opacity:0 } 15% { opacity:0.9 } 100% { transform:translateY(118px); opacity:0 } }
@keyframes xmGlow { 0%, 100% { filter:drop-shadow(0 0 1.5px oklch(0.88 0.14 90)) } 50% { filter:drop-shadow(0 0 5px oklch(0.88 0.14 90)) } }
```

- Bulbs on the tree: `xmTwinkle` 1.4 s. Star: `xmGlow` 2.4 s. Snow: `xmFall` 3.6 s.
- **`prefers-reduced-motion: reduce`**: no snow, no twinkle, no glow. The colours still show the on state.

## Files
- `Dashboard Adaptief.dc.html`: source of truth (v8 + this feature). New prop `treeEntity` stands in for `christmasTree.entity`: empty = not configured.
- `support.js`: runtime needed to open the `.dc.html` file in a browser.

## Repo files this touches
the card config type, wherever it lives (add `christmasTree`) · `src/components/RoomTile.tsx` (tree button + garland) · the room sheet's content (render `ChristmasTreeCard` after the lights) · new `src/components/ChristmasTreeCard.tsx` · `src/ui/styles.css` (keyframes, reduced-motion rule) · `src/ui/icons.ts` (`mdiPineTree`)
