# Editorial Serif-and-Script Typography Verification

## Font identification and implementation

The supplied Norvel reference was interpreted as a high-contrast Didone editorial serif paired with a formal calligraphic script. RainDetector now uses **Bodoni Moda** for weather-report headlines, section titles, readings, measured figures, and multilingual preloader words. **Pinyon Script** appears only in signature moments: the Daksh greeting, the Detector wordmark tail, and the preloader shadow. **Inter** remains dedicated to controls, labels, location detail, telemetry, and other dense operational information.

## Desktop verification

- The desktop dashboard retains the black, white, graphite, and risk-red monochrome system.
- The Bodoni display hierarchy strengthens the page greeting, current rain state, section headings, selected-location reading, forecast ribbon, and measured values.
- The Pinyon accents remain contained to the greeting and wordmark rather than spreading into telemetry or controls.
- The independent visual review found the design polished, coherent with the Weather Office Editorial direction, and ready to ship without conflicting adjustments.

## Mobile verification

- The reduced script scale preserves the Daksh greeting as a visible signature without crowding the compact header.
- Operational text remains in Inter, while display headings retain their contrast against the monochrome surfaces.
- Cards, controls, selected location, local outlook, recent events, and forecast ribbon remain present in the mobile layout.

## Build verification

- `pnpm check` passed.
- `pnpm build` passed. The existing JavaScript bundle size advisory remains informational and unrelated to this typography change.
