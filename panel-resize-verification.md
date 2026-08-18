# Panel Contrast and Resize Stability Verification

## Visual checks

| Viewport | Finding |
|---|---|
| Desktop, 1280×720 | The globe and live telemetry sections sit on darker local surfaces that separate the readings from the enhanced rain background. The globe remains fully rendered, and the chart hierarchy stays legible. |
| Mobile, 375×812 | The report stacks cleanly. The globe renders within its panel, telemetry remains readable, and the darker local panel treatment does not obscure weather controls. |

## Expected resize behavior

The globe now schedules `ResizeObserver` work into a single animation frame, avoids applying unchanged bitmap dimensions, and leaves CSS in charge of its display box. This removes the observer-to-layout feedback pattern that produced the reported browser warning.
