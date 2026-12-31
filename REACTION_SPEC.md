# Reaction rendering, version 2

The same JSON drives Quest interaction, desktop playback and the offline examples in [presets.js](src/ai/presets.js). The model supplies descriptive properties. Three.js owns geometry, animation and particle counts. All timing and volume values are illustrative. They cannot predict a real reaction's rate, severity or safety.

## Material appearance

Set `version` to `2`. Keep the balanced equation, chemical state, formulas, colors, product and explanation fields. Give each reactant its own `appearance` object.

```json
{
  "name": "Lithium",
  "formula": "Li(s)",
  "state": "solid",
  "color": "#c9cdd2",
  "appearance": {
    "form": "metal",
    "opacity": 1,
    "roughness": 0.36,
    "viscosity": "thin",
    "behavior": "float"
  }
}
```

| Field | Choices | Visible result |
| --- | --- | --- |
| form | liquid, powder, crystals, chunks, metal, gas | Chooses liquid, granular, solid or gas geometry |
| opacity | 0–1 | Transparency of liquids and vapor. Solids stay opaque. |
| roughness | 0–1 | Sharp to diffuse reflections |
| viscosity | thin, medium, thick | Liquid transfer rate, stream contraction, breakup and splash |
| behavior | sink, float, dissolve | How solid residue moves in the receiving vessel |

State and formula take precedence over an inconsistent visual form. Dissolved salts use liquid geometry. Elemental lithium uses opaque metallic pieces. Colorless solutions use low opacity. Gas is an illustrative tint, without gas transport physics.

## Reaction motion

Use one `motion` object per reaction. For example, the dry baking soda preset uses

```json
{
  "intensity": 0.84,
  "onset": 0.05,
  "duration": 9,
  "source": "bulk",
  "bubbleSize": 0.42,
  "froth": 0.52,
  "settling": 6,
  "grainSize": 0.5
}
```

- `intensity` (0–1) shapes activity, bubble population, rise rate, splashes and cloud opacity.
- `onset` (0–2 seconds) delays the effect after both ingredients arrive. `duration` (1–24 seconds) controls fizz decay, color transition and solid consumption. Effects can outlive the pour sequence.
- `source` selects bulk, surface or solid for bubble formation. `bubbleSize` and `froth` (0–1) are independent. Use zero froth for a quiet surface.
- `grainSize` (0–1) and `settling` (1–24 seconds) distinguish fine clouds from coarse precipitates. `effectColor` describes the particles and `productColor` the final liquid.

The three preset buttons demonstrate a slow blue cloud, dry powder with brisk fizz and a coarser white precipitate. Type **vinegar + baking soda solution** to compare dissolved and dry forms. Type **lithium + water** for a floating solid with localized fizz. Both examples run offline.

## Implementation boundaries

[reactionSchema.js](src/ai/reactionSchema.js) validates fields and equation balance. [appearance.js](src/ai/appearance.js) provides fallbacks for existing unversioned reactions. [solids.js](src/scene/solids.js) uses instanced pieces and a granular heap. [Playback.js](src/scene/Playback.js) shares stream geometry with manual pouring. [effects.js](src/scene/effects.js) animates the selected effect. One primary effect and one residual solid species are tracked per vessel. The renderer approximates grains, light and fluid motion without a collision or fluid solver.
