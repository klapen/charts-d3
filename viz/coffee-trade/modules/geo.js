import * as d3 from 'd3'

// Corners of the part of the world that trades coffee. Fitting to these rather
// than the whole sphere drops Antarctica and the empty Pacific.
const EXTENT = {
  type: 'MultiPoint',
  coordinates: [[-116, 64], [172, 64], [-116, -42], [172, -42]],
}

// Natural Earth projection fitted to the chart viewBox. Returns a function
// that maps a country meta entry (with lon/lat) to [x, y] in chart space.
export function createProjection({ w, h, padding = 24 }) {
  const projection = d3.geoNaturalEarth1()
    .fitExtent([[padding, padding], [w - padding, h - padding]], EXTENT)

  return function project(country) {
    if (!country || country.lon == null || country.lat == null) return null
    return projection([country.lon, country.lat])
  }
}
