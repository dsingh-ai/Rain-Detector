// Weather Office Editorial support layer: Google supplies address precision; the UI only surfaces a mapped label when the provider actually returns one.

import { loadGoogleMapsScript } from "./googleMaps";

export type GoogleLocationDetail = {
  name?: string;
  country?: string;
  detail?: string;
  detailType?: "society" | "neighborhood" | "street" | "postcode";
  source: "google";
};

function findComponent(result: google.maps.GeocoderResult, types: string[]) {
  return result.address_components.find((component) => types.some((type) => component.types.includes(type)))?.long_name;
}

function parseGoogleResult(result: google.maps.GeocoderResult): GoogleLocationDetail {
  const society = findComponent(result, ["premise", "subpremise"])
    || (result.types.some((type) => type === "point_of_interest" || type === "establishment") ? result.address_components.find((component) => component.types.includes("point_of_interest") || component.types.includes("establishment"))?.long_name : undefined);
  const neighborhood = findComponent(result, ["neighborhood", "sublocality_level_2", "sublocality_level_1", "sublocality"]);
  const street = findComponent(result, ["route"]);
  const postcode = findComponent(result, ["postal_code"]);
  const city = findComponent(result, ["locality", "postal_town", "administrative_area_level_2", "administrative_area_level_1"]);
  const countryComponent = result.address_components.find((component) => component.types.includes("country"));
  const country = countryComponent?.short_name || countryComponent?.long_name;
  const detail = society || neighborhood || street || postcode;
  const detailType = society ? "society" : neighborhood ? "neighborhood" : street ? "street" : postcode ? "postcode" : undefined;

  return { name: city, country, detail, detailType, source: "google" };
}

export async function reverseGeocodeWithGoogle(latitude: number, longitude: number) {
  await loadGoogleMapsScript();
  const geocoder = new window.google!.maps.Geocoder();
  const response = await geocoder.geocode({ location: { lat: latitude, lng: longitude } });
  const result = response.results?.[0];
  return result ? parseGoogleResult(result) : null;
}
