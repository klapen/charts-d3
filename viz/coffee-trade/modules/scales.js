import * as d3 from 'd3'

// Chosen by search so every pair stays apart under protan/deutan vision on the
// pale-green ground (worst pair dE 13). South America doubles as the page accent.
export const REGION_COLOR = {
  'South America': '#9c1b20',
  'Africa':        '#e18015',
  'Asia':          '#129c91',
  'Europe':        '#1846b7',
  'North America': '#b168ea',
}
export const GROUND = '#e4e9da'
export const INK = '#2b1a12'
export const FALLBACK_COLOR = '#8d9180'

export function colorFor(meta, iso3) {
  const c = meta.countries[iso3]
  return (c && REGION_COLOR[c.region]) || FALLBACK_COLOR
}

export function buildScales(nodes, edges, { w, h }) {
  const maxNodeTotal = d3.max(nodes, n => n.exports_usd + n.imports_usd) || 1
  const maxEdgeValue = d3.max(edges, e => e.value_usd) || 1
  return {
    nodeRadius: d3.scaleSqrt().domain([0, maxNodeTotal]).range([3, Math.min(w, h) / 18]),
    linkWidth:  d3.scaleSqrt().domain([0, maxEdgeValue]).range([0.5, 4]),
    particleR:  d3.scaleSqrt().domain([0, maxEdgeValue]).range([1.2, 2.5]),
    maxEdgeValue,
  }
}
