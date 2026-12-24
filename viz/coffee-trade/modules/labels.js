const LABEL_PX = 12.5
const CHAR_W = 0.54  // average glyph width in em for Archivo

export const LABEL_FONT = 'Archivo, system-ui, sans-serif'

// Font size in viewBox units that lands at LABEL_PX on screen, whatever the
// container width or zoom.
export function labelSize(container, w, scale) {
  return (LABEL_PX * w) / (container.clientWidth || w) / scale
}

// Biggest traders claim space first; a label that would overlap one already
// placed is dropped, and one that would leave the view is nudged back in.
// Returns Map(id -> x offset) for the labels to draw.
export function placeLabels(nodes, { size, nameOf, isVisible, pinnedId, view, max = Infinity }) {
  const weight = n => (n.id === pinnedId ? Infinity : n.exports_usd + n.imports_usd)
  const placed = []
  const keep = new Map()
  for (const n of [...nodes].sort((a, b) => weight(b) - weight(a))) {
    if (keep.size >= max) break
    if (n.x == null || !isVisible(n)) continue
    const half = (nameOf(n.id).length * size * CHAR_W) / 2
    const bottom = n.y - n.radius - size * 0.3
    let dx = 0
    if (n.x > view.x0 && n.x < view.x1) {
      dx = Math.max(0, view.x0 + half - n.x) + Math.min(0, view.x1 - half - n.x)
    }
    const pad = size * 0.25
    const x = n.x + dx
    const box = { x0: x - half - pad, x1: x + half + pad, y0: bottom - size, y1: bottom + pad }
    if (placed.some(p => box.x0 < p.x1 && box.x1 > p.x0 && box.y0 < p.y1 && box.y1 > p.y0)) continue
    placed.push(box)
    keep.set(n.id, dx)
  }
  return keep
}
