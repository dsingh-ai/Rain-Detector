# Reverse-Geocoding Sources for Precise Location

## BigDataCloud

The current client-side endpoint is `https://api.bigdatacloud.net/data/reverse-geocode-client`. Its documented response includes country, state, city, locality, suburb-level information, postcode, and locality metadata. The provider describes this endpoint as a browser-only, real-time GPS reverse-geocoder and explicitly positions it as locality-level rather than a full street-address service.

Sources: [BigDataCloud client-side reverse geocoding](https://www.bigdatacloud.com/free-api/free-reverse-geocode-to-city-api), [BigDataCloud JavaScript client](https://github.com/bigdatacloudapi/js-reverse-geocode-client)

## OpenStreetMap Nominatim

Nominatim reverse geocoding uses the closest suitable OpenStreetMap object and can return detailed address fields such as house number, road, suburb, neighbourhood, postcode, and city when mapped data exists. Its `zoom` parameter can request building-level detail at 18, while `addressdetails=1` returns structured address components. Results are data-dependent and may not exactly identify the building or society containing the device.

Source: [Nominatim Reverse API](https://nominatim.org/release-docs/latest/api/Reverse/)

## Product decision

Use the browser’s high-accuracy live coordinates, ask BigDataCloud first for the consent-compliant current locality, then use Nominatim as a best-effort detail fallback for neighbourhood, street, postcode, or mapped society/building names. Never claim a society name when the reverse-geocoder does not return one.
