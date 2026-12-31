# Mudaala interface design philosophy

## Borderless surfaces, spatial hierarchy

Mudaala should feel like one calm, continuous working environment, not a collection of outlined modules. This principle applies across the entire application: public storefronts, home and Browse discovery, product and shop details, merchant workspaces, customer-care flows, onboarding, account settings, dialogs and future interfaces.

**Core principle: space defines the interface; outlines do not.**

### Default treatment

- Ordinary content containers may still be cards or boxes, but should not have a visible perimeter stroke by default.
- Establish grouping through spacing, alignment, typography, content hierarchy and subtle tonal differences between surfaces.
- Use softly differentiated surface backgrounds rather than drawing a line around every region.
- Use elevation and shadows sparingly, only when they communicate a meaningful layer or interaction.
- Keep corner radii restrained and consistent. Avoid turning every element into a pill or floating tile.
- Avoid unnecessary section dividers. Use whitespace first; use a divider only when it clarifies a meaningful relationship or transition.
- Make the layout work on narrow, low-cost Android devices: spacing must improve comprehension and touch comfort, not waste screen area.

### Boundaries that must remain

Borderless does not mean boundaryless. Preserve clear affordances for:

- Inputs, textareas, selects and other editable controls.
- Keyboard focus indicators and accessible focus states.
- Selected, checked, expanded and active states.
- Toggle tracks, sliders, separators with a real semantic purpose, and status indicators.
- Any control whose boundary is necessary to prevent ambiguity or accidental interaction.

### Decision test

Before adding an outline, ask: **Does this boundary help someone understand or operate the interface?** If not, use space, tone or hierarchy instead.

### Product philosophy

This visual language supports Mudaala's wider product principle: **simple outside, powerful inside.** A farmer or small-business owner should be able to understand what matters and what to do next without first learning the software.
