# RainDetector redesign — visual direction

## Three possible directions

### Theme Name: Weather Office Editorial
Very Brief Intro: A calm, magazine-like climate intelligence workspace that turns sensor data into clear, human decisions. Ink navy, paper mist and saffron signal details make the interface feel considered rather than technical for its own sake.
Probability: 0.07

### Theme Name: Field Instrument
Very Brief Intro: A rugged, tactile monitoring console inspired by field notebooks and analog instruments. Warm paper, olive markers and utility typography would make the system feel dependable and physical.
Probability: 0.03

### Theme Name: Quiet Storm
Very Brief Intro: A cinematic dark interface built around atmospheric gradients, glass surfaces and restrained electric accents. It would feel immersive and alert-focused without becoming a generic neon dashboard.
Probability: 0.05

## Chosen direction: Weather Office Editorial

### Design Movement
Contemporary editorial information design, borrowing the calm hierarchy of a premium weather bureau, the precision of an operations console and the warmth of a well-designed print report.

### Core Principles
1. **Read the situation in one breath.** The current condition, intensity and next action are always visible before supporting detail.
2. **Give data room to breathe.** Strong whitespace, soft surfaces and an asymmetrical split layout create confidence instead of density.
3. **Use color as a signal, not decoration.** Sea-glass teal means live intelligence, saffron means attention, and rust red is reserved for genuine risk.
4. **Make machine output feel human.** Every technical measurement is paired with plain-language guidance.

### Color Philosophy
Ink navy is the visual ground: serious, stable and quiet enough for high-frequency data. Frosted blue-gray surfaces bring the tactility of paper and glass. Sea-glass teal communicates live sensor confidence and continuity, while saffron is a single warm interruption for “pay attention” moments. Color is sparse so changes in rain level remain legible.

### Layout Paradigm
A persistent narrow rail anchors the product. The main canvas is an editorial column: a wide status hero establishes the current moment, a slim metric rail quantifies it, then a wide chart and two lower operational panels finish the story. The layout favors an off-center narrative spine over a uniform card grid.

### Signature Elements
1. A **weather bureau mark**: a geometric raindrop fused with a radar ring.
2. **Signal ticks** and small all-caps labels that feel like instruments without becoming retro.
3. A **forecast ribbon** with photographic weather fragments, used as a human counterpoint to the telemetry.

### Interaction Philosophy
Controls should feel like committing an operational preference, not playing with a toy. Buttons use concise verbs, active states are visible, and low-risk toggles remain quiet. Helpful toast messages explain mode changes and exports without interrupting the primary read.

### Animation
Use short, physically plausible transitions: the intensity dial eases to its new position, chart points enter with a soft fade, live indicators pulse slowly, and alert surfaces slide from their origin. Avoid perpetual movement except for the small live pulse and rain texture. Respect reduced-motion preferences.

### Typography System
Use **Cormorant Garamond** for editorial display moments, brand treatment, weather readings, section titles, numbers, and the word preloader. Use **Inter** for interface copy, controls, labels, search, and telemetry details. Headlines are compact and sentence case. Micro labels use 10–11px uppercase with generous tracking. Numeric values use tabular figures and generous line height so they read like measured instruments.

### Brand Essence
RainDetector is a calm, intelligent rain-awareness system for people who need to make a quick decision before the weather makes it for them. Personality: **observant, composed, useful**.

### Brand Voice
Headlines are direct and atmospheric; CTAs are specific; microcopy translates signals into action. Avoid empty product language.

Example lines:

> Rain is quiet right now. We’re watching the horizon for you.

> Storm mode is ready — use it when you want to test the system.

### Wordmark & Logo
Use the generated geometric raindrop-radar mark in the rail and favicon. Pair it with a compact wordmark set in Cormorant Garamond, with “Rain” in ink and “Detector” in sea-glass teal.

### Signature Brand Color
**Sea-glass teal — #3aa6a0.** It is ownable, calm and legible against ink navy without looking like default tech blue.

## Style Decisions

- The Weather Office Editorial direction should read as a layered weather report first and a dashboard second: primary reading surfaces use brighter frosted report materials, with ink navy as the surrounding ground.
- Sea-glass teal #3aa6a0 appears only on live intelligence, active states, key readings, and the RainDetector wordmark accent; saffron is reserved for advisory attention and rust red for genuine risk.
- The raindrop-radar mark language repeats through the larger rail mark and the small signal ticks beside panel titles, reinforcing the brand without adding decorative noise.
- The user-requested near-black ground is now the dominant material system; charcoal report surfaces and quiet silver text provide hierarchy without returning to the previous blue-heavy UI.
- The globe and selected-location panel form a useful narrative spine between the status rail and telemetry, rather than acting as decorative content.
- Weather emojis remain small actionable location tokens because the user explicitly requested them; they are secondary to the numeric reading and restrained signal palette.
- Cormorant Garamond is reserved for brand, display headlines, weather readings, section titles, measured numbers, and the word preloader; Inter carries interface copy, labels, search, controls, and telemetry details.
- The font contrast should feel intentional: Cormorant Garamond gives the product a refined weather-report character while Inter keeps operational information easy to scan at small sizes.
- The Cormorant Garamond display face stays restrained in the hero and selected-location readings, while Inter remains the dependable layer for the dense operational details and mobile controls.
- Cormorant Garamond display moments are intentionally oversized in the greeting, hero condition, selected weather, and forecast story; Inter stays compact so the larger serif hierarchy does not compromise scanning.
- Verification note: the enlarged Cormorant scale creates a clearer editorial anchor on desktop while the mobile overrides keep the greeting, hero, selected-location, and forecast moments within their cards.
- The reference template palette is now the UI surface language: #1A2340 navy surfaces, #F4EAD5 cream text, #D4A574 warm primary, #E8C77A golden accent, #243054 secondary surface, and #4E4B46 graphite border.
- Warm colors are reserved for action, selected state, live signals, and measured emphasis; the globe, rain layer, and weather photography stay atmospheric but subordinate to the report surfaces.
- The supplied globe reference is a D3 canvas orthographic projection with Natural Earth land data, white graticule and outlines, halftone land dots, auto-rotation, drag rotation, and scroll zoom. It will replace the hosted earth texture so the visual is reproducible in Antigravity.
- The globe’s D3 land-data request remains an explicit runtime dependency and must have a visible fallback if the external dataset is unavailable.
- Verification note: the supplied globe now renders as a navy orthographic canvas with cream outlines, warm dotted land, gold selected-location marker, visible loading/error copy, and drag/zoom affordances on both desktop and mobile.
- The selected-location metadata now sits beneath the heading with deliberate separation and aligns to the heading text rather than colliding with the heading marker.

## Preloader reference check

The referenced Dennis Snellenberg experience uses a nearly full-screen dark field, centered multilingual word swaps, a small leading dot, and a quiet transition into the main site. RainDetector adapts that rhythm rather than copying the source: the words are rain translations, the leading dot becomes the sea-glass signal mark, and the surrounding curved orbit lines echo the radar identity. The preview was checked at the initial load state and showed the animated word “Lluvia” with the progress baseline, counter, and weather-office metadata visible before the dashboard reveal.

## Vercel/shadcn Monochrome Update

- The supplied Vercel/shadcn token chart supersedes the navy, cream, tan, and gold surface system: pure black is the canvas, `#0A0A0A` is the card material, `#18181B` is the secondary/hover surface, `#27272A` is the border, and white carries primary hierarchy.
- The dashboard now uses Bodoni Moda for editorial weather language and Inter for operational detail, reading as a sharper monochrome weather instrument. Card corners are compact, borders are hairline, and atmospheric imagery is desaturated so data remains dominant.
- Red `#FF5C5C` is reserved for heavy rain, high-risk driving, and destructive system signals; it is not a general accent.
- The opening preloader follows the same chart explicitly: its five multilingual rain words step through white, light graphite, neutral gray, muted gray, then red. The progress trace, orbit markers, and word dot repeat that controlled primary-to-destructive sequence.

## Style Decisions

- The Vercel/shadcn monochrome system remains the source of truth, so the suggested sea-glass accent is not adopted: it conflicts with the user-supplied chart and would dilute the deliberately restrained black, white, graphite, and risk-red language.
- Weather emojis are retained only as small secondary status tokens. They are visually reduced and desaturated so the primary weather expression comes from measured typography, desaturated photography, radar/globe geometry, and signal marks.
- The desktop grid now has a stronger editorial spine: current conditions lead, the globe/location pair carries the global-local story, telemetry follows as the evidence layer, and automations/activity sit as quieter operational support.
- Repeated white signal ticks now connect the globe, chart, panel headings, ruler, and live status without adding a new color family.
- The supplied “Norvel” reference is interpreted as a high-contrast Didone serif paired with a formal calligraphic script. **Bodoni Moda** now carries large weather-report headings, temperatures, display numbers, and preloader words; **Pinyon Script** is reserved for Daksh’s signature, the Detector wordmark tail, and the preloader’s shadow signature. **Inter** remains the operational font for controls, location data, telemetry, and labels.
- The storm layer is intentionally visible as a silver, screen-blended field behind report surfaces: higher density rain, brief pale lightning, and thin directional rain traces add depth without introducing a new accent color or compromising reduced-motion behavior.
- The report hierarchy is reinforced through material weight rather than color: current conditions, globe/location, and telemetry receive brighter report edges and more transparent storm-facing surfaces; operational cards recede into darker graphite support materials.
- Forecast fragments function as an atmospheric editorial ribbon. Desaturated photography is slightly larger and more contrasty than utility cards, while the information remains subordinate to the primary condition and telemetry read.
