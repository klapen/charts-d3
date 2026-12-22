// Trade routes bow towards the north, like great circles on a flat map. All
// three layers (SVG, canvas, particles) share this so beans stay on their line.
const BOW = 0.16

export function control(sx, sy, tx, ty) {
  return [(sx + tx) / 2, (sy + ty) / 2 - Math.hypot(tx - sx, ty - sy) * BOW]
}

// Position and heading at t in [0, 1] along the quadratic curve.
export function pointOn(sx, sy, tx, ty, t) {
  const [cx, cy] = control(sx, sy, tx, ty)
  const u = 1 - t
  return {
    x: u * u * sx + 2 * u * t * cx + t * t * tx,
    y: u * u * sy + 2 * u * t * cy + t * t * ty,
    angle: Math.atan2(u * (cy - sy) + t * (ty - cy), u * (cx - sx) + t * (tx - cx)),
  }
}
