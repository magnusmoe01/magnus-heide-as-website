/**
 * Adressesøk med Photon (OpenStreetMap-data, komoot). Gratis og uten nøkkel.
 * https://photon.komoot.io
 */

const unique = (list) => list.filter((x, i) => x && list.indexOf(x) === i);

function toSuggestion(feature) {
  const p = feature.properties;
  const [lng, lat] = feature.geometry.coordinates;
  const street = [p.street, p.housenumber].filter(Boolean).join(" ");
  const main = p.name || street || p.city || p.country || "";
  const secondary = unique([
    p.name && street,
    [p.postcode, p.city !== main && p.city].filter(Boolean).join(" "),
    p.state !== main && p.state,
    p.country !== main && p.country,
  ]).join(", ");
  return {
    id: `${p.osm_type}${p.osm_id}`,
    main,
    secondary,
    text: [main, secondary].filter(Boolean).join(", "),
    // Navnet følger posisjonen, så rutene kan vise «Oslo lufthavn» i stedet for hele adressen.
    point: { lat, lng, name: main },
  };
}

/** Adresseforslag for `input`. */
export async function suggestPlaces(input, signal) {
  const params = new URLSearchParams({ q: input, limit: "6" });
  const res = await fetch(`https://photon.komoot.io/api/?${params}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.features.map(toSuggestion);
}
