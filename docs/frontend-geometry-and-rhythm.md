# Mudaala front-end geometry and rhythm

This is the geometry contract for the Mudaala application. It governs spacing, alignment, type hierarchy, and common control dimensions. It does **not** require every screen to have the same density or content width: each screen keeps the width and density that serve its task.

## 1. Base unit

The spacing system uses a **4px (0.25rem) base unit**, matching Tailwind's default spacing scale. Use spacing utilities rather than one-off pixel values.

| Token | Value | Typical use |
|---|---:|---|
| 0.5 | 2px | Optical correction only |
| 1 | 4px | Tight label/icon separation |
| 1.5 | 6px | Icon-to-label and compact inline groups |
| 2 | 8px | Related controls and list rhythm |
| 2.5 | 10px | Icon-bearing small-button horizontal inset |
| 3 | 12px | Compact component padding |
| 4 | 16px | Standard component padding and mobile page gutter |
| 5 | 20px | Comfortable form/panel grouping |
| 6 | 24px | Distinct card groups and roomy card internals |
| 8 | 32px | Desktop page gutter / major separation |

The values are not interchangeable. Choose them by relationship: controls that belong together stay close; sections that represent different tasks receive more separation.

## 2. Shared application frame

The primary application frame uses one shared horizontal gutter token across the header, page content, and footer:

| Viewport | Gutter on each side |
|---|---:|
| Phone (<640px) | 16px |
| Tablet (640–1023px) | 24px |
| Desktop (>=1024px) | 32px |

Use `.mudaala-shell-gutter` for these three frame surfaces. Do not reintroduce separate `px-3`, `px-4`, `sm:px-6`, or `lg:px-8` recipes on the same shared frame.

The content widths remain task-specific:
- Marketplace/discovery: `max-w-7xl`, to give product browsing room.
- Merchant workspace: `max-w-6xl`, to keep operational content more focused.
- Admin, legal, and focused forms: narrower widths appropriate to reading or form completion.

The merchant rail is 240px (`w-60`); the buyer cart rail is 64px (`w-16`). Their reserved shell offsets must match those dimensions exactly.

## 3. Panel and section rhythm

Use the spacing scale consistently within each screen:
- **Inline elements:** 4–8px. Icon and label pairs normally use 6px.
- **Related controls:** 8–12px.
- **Compact card content:** 12px.
- **Standard panel padding:** 16px.
- **Form/panel group separation:** 16–20px.
- **Distinct sections:** 20–24px.
- **Large page-level separation:** 24px or more when the information hierarchy calls for it.

A dashboard may use 20px between major groups while a simple product page uses 16px. That is intentional when the content hierarchy differs; what must stay consistent is the mapping from relationship to spacing, not a forced identical gap everywhere.

Keep spacing on the Tailwind scale. Arbitrary spacing is reserved for unavoidable environment geometry such as safe-area insets, viewport calculations, or fluid decorative geometry. Do not use arbitrary pixel offsets to optically compensate for a component whose real padding is already known.

## 4. Typography and numbers

The current hierarchy is:
- Body: 14px with 1.55 line-height.
- H1: 22px / 1.25.
- H2: 18px / 1.3.
- H3: 15px / 1.4.
- Supporting copy: normally 12px.
- Dense metadata and compact badges: 10–11px only where the small text is supplementary, not the primary action or essential instruction.

Use tabular numerals for UGX amounts, quantities, counts, and analytics so changing values do not disturb alignment. Do not shrink important instructions merely to fit; wrap or restructure the layout instead.

## 5. Controls and alignment

- Small buttons: 32px high; standard buttons: 36px; large buttons: 40px.
- Navigation destinations: at least 44px high.
- Mobile bottom navigation targets: at least 60px high.
- Icon sizes should come from the shared Lucide size scale; avoid text glyphs when a named icon already exists.
- When a small button contains a direct SVG and uses the default `has-[>svg]:px-2.5` inset, a flush leading icon requires `-ml-2.5`. If the button explicitly sets `px-2`, the matching offset is `-ml-2`. Never use a guessed offset such as `-ml-[15px]`.

## 6. Review checklist

Before a screen or component is considered visually complete, verify:
1. Its left and right content edges align with the shared frame or its intentionally narrower content column.
2. Related controls use the same gap and height across sibling screens.
3. Panel padding and panel-to-panel gaps follow the semantic rhythm above.
4. Text baselines, icon centers, badges, and tabular numbers remain aligned at phone, tablet, and desktop widths.
5. Narrow screens do not clip labels, create horizontal page overflow, or compress essential tap targets.
6. Loading, empty, error, and populated states preserve the same geometry.
7. Any exception is tied to a real content, accessibility, safe-area, or viewport requirement—not an arbitrary pixel nudge.

The design system is a measured framework, not a reason to make every screen identical. Preserve intentional differences in content density and hierarchy while keeping the underlying geometry predictable.

## 7. Browse Product Spotlight

A row of up to five featured listings, not a single wide banner.

- Every photo sits in a square frame and is shown whole (`object-contain`) over a blurred copy of itself. Do not return to a short, full-width crop.
- Phone: horizontal swipe with the next card peeking in. Desktop: five columns.
- Each card shows price, title and shop name. The whole card opens the product.
