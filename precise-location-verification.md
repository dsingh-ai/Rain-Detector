# Precise Location Verification Notes

The desktop dashboard remains stable after the precise-location update. When browser permission is unavailable, the selected-location card now shows a clear **Use precise location** action instead of silently falling back. The new detail line is conditional, so it will only display a mapped society/building, neighbourhood, street, or postcode after the user grants precise coordinates and the reverse-geocoders return that data.

The local server remains available at `http://localhost:3000/`. The sandbox preview cannot grant the user’s private device location, so an actual society name must be resolved from the visitor’s own browser session after permission is accepted.

## Observed Pune Result

The browser runtime did return a precise coordinate in Pune and the reverse-geocoders resolved it to **Pimpri-Chinchwad, Maharashtra**, with **DY Patil University Road** and postcode **411047**. Neither provider returned a mapped society/building name for that coordinate, so the interface correctly shows the road and postcode rather than inventing a society. The mobile screenshot remains readable with the retry control and conditional detail line.

## Google Maps Provider Update

The project now shares one proxy-safe Google Maps loader between the existing map component and the location resolver. When the Google Maps JavaScript API is available, the dashboard calls Google reverse geocoding first and extracts `premise`, `subpremise`, point-of-interest, neighbourhood, street, and postcode components. BigDataCloud and OpenStreetMap remain graceful fallbacks, and the selected-location card identifies Google-backed detail as **Google Maps precision**. The build and localhost restart completed without TypeScript errors; the provider remains optional so transferred environments without the injected Google configuration continue to use the public fallbacks.
