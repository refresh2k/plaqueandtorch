# Starting-point gazetteer (bundled offline data)

`us-cities.json` + `us-zips.json` are a snapshot (Nov 21, 2026) of the Brass
Booth's bundled gazetteer (`horoscope/src/geo-data/`), copied verbatim so the
game stays fully offline with zero network calls on the starting-point path.
The Booth's world-cities table is not shipped — starting points are US-only.
Whole-state entries live in the game's own `src/data/gazetteer.ts`.

Upstream sources (see the Booth's `geo-data/ATTRIBUTION.md`):

- **US cities** — SimpleMaps free US Cities Database
  (https://simplemaps.com/data/us-cities). City, state, lat/lon,
  population, timezone. Used under the SimpleMaps free-data terms;
  data © SimpleMaps.
- **US ZIP codes** — GeoNames US postal codes
  (https://download.geonames.org/export/zip/US.zip). ZIP, place,
  lat/lon. CC-BY 4.0, © GeoNames (https://www.geonames.org).

Only the place name, region, coordinates, timezone, and population are
kept; rows are dictionary-encoded and rounded to 4 decimals.
