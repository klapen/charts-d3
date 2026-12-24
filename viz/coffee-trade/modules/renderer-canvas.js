import * as d3 from 'd3'
import { colorFor, GROUND, INK } from './scales.js'
import { control } from './route.js'
import { countryName } from './country-names.js'
import { labelSize, placeLabels, LABEL_FONT } from './labels.js'
import { getState, setState, subscribe } from './state.js'

// "Out of scope" elements are hidden entirely so the chart honors the active
// scope literally — clicking "All" with a region/pin shows only that scope's
// trade, not the global map dimmed.
const DIM_OPACITY = 0
const FOCUS_LINK_OPACITY = 0.7
const BASE_LINK_OPACITY = 0.09  // thousands of routes overlap in this tier
const NODE_OPACITY = 1
const REGION_DIM_NODE = 0
const REGION_LINK_INSIDE = 0.45
const REGION_LINK_OUTSIDE = 0

export function createCanvasRenderer(container, meta, viewport, { w, h, dpr }) {
  const canvas = document.createElement('canvas')
  canvas.style.cursor = 'pointer'
  container.appendChild(canvas)
  const ctx = canvas.getContext('2d')

  let currentDpr = dpr
  function resize(next) {
    canvas.width  = next.w * next.dpr
    canvas.height = next.h * next.dpr
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.scale(next.dpr, next.dpr)
    currentDpr = next.dpr
  }
  resize({ w, h, dpr })

  let _nodes = [], _edges = [], _scales = null
  let _quadtree = null
  let labelDx = new Map()
  let frameNo = 0

  function srcId(e) { return e.source.id || e.source }
  function tgtId(e) { return e.target.id || e.target }

  function update(nodes, edges, scales) {
    for (const n of nodes) n.radius = scales.nodeRadius(n.exports_usd + n.imports_usd)
    _nodes = nodes
    _edges = edges
    _scales = scales
    frameNo = 0
    _quadtree = null  // rebuild lazily on next pointAt
  }

  function regionOf(id) { return meta.countries[id]?.region }

  function edgePassesFlow(e, flow, pinnedId, regionFilter) {
    if (flow === 'both') return true
    if (pinnedId) {
      if (flow === 'exports') return srcId(e) === pinnedId
      if (flow === 'imports') return tgtId(e) === pinnedId
    }
    if (regionFilter) {
      if (flow === 'exports') return regionOf(srcId(e)) === regionFilter
      if (flow === 'imports') return regionOf(tgtId(e)) === regionFilter
    }
    return true
  }

  function tick() {
    if (!_scales) return
    const cw = canvas.width / currentDpr
    const ch = canvas.height / currentDpr
    // clearRect runs in the untransformed coordinate space, before we push
    // the zoom transform on the stack.
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.scale(currentDpr, currentDpr)
    ctx.clearRect(0, 0, cw, ch)
    ctx.restore()

    const vp = viewport.value()
    ctx.save()
    ctx.translate(vp.tx, vp.ty)
    ctx.scale(vp.scale, vp.scale)

    const { pinnedId, regionFilter, flow } = getState()
    const connected = pinnedId ? collectConnected(pinnedId, flow) : null

    // Net role helpers for the no-pin flow filter.
    const isNetExporter = n => (n?.exports_usd || 0) > (n?.imports_usd || 0)
    const isNetImporter = n => (n?.imports_usd || 0) > (n?.exports_usd || 0)
    const inScope = id => !regionFilter || regionOf(id) === regionFilter

    const nodeAlpha = n => {
      if (pinnedId) return connected.has(n.id) ? NODE_OPACITY : DIM_OPACITY
      if (!inScope(n.id)) return REGION_DIM_NODE
      if (flow === 'exports') return isNetExporter(n) ? NODE_OPACITY : 0
      if (flow === 'imports') return isNetImporter(n) ? NODE_OPACITY : 0
      return NODE_OPACITY
    }
    const linkAlpha = e => {
      if (pinnedId) {
        if (!edgePassesFlow(e, flow, pinnedId, regionFilter)) return DIM_OPACITY * 0.4
        return (srcId(e) === pinnedId || tgtId(e) === pinnedId)
          ? FOCUS_LINK_OPACITY : DIM_OPACITY * 0.4
      }
      // No pin. Region defines candidate endpoints; flow further narrows by
      // net role. Edges where the relevant endpoint isn't a visible
      // net-role match are hidden.
      const base = regionFilter ? REGION_LINK_INSIDE : BASE_LINK_OPACITY
      if (flow === 'exports') {
        return (inScope(srcId(e)) && isNetExporter(e.source)) ? base : REGION_LINK_OUTSIDE
      }
      if (flow === 'imports') {
        return (inScope(tgtId(e)) && isNetImporter(e.target)) ? base : REGION_LINK_OUTSIDE
      }
      // 'both'
      if (regionFilter) {
        return (inScope(srcId(e)) || inScope(tgtId(e))) ? base : REGION_LINK_OUTSIDE
      }
      return BASE_LINK_OPACITY
    }

    // Links
    for (const e of _edges) {
      const sx = e.source.x, sy = e.source.y, tx = e.target.x, ty = e.target.y
      if (sx == null || tx == null) continue
      ctx.globalAlpha = linkAlpha(e)
      ctx.strokeStyle = e._color || colorFor(meta, srcId(e))
      ctx.lineWidth = _scales.linkWidth(e.value_usd)
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.quadraticCurveTo(...control(sx, sy, tx, ty), tx, ty)
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // Nodes
    for (const n of _nodes) {
      if (n.x == null) continue
      ctx.beginPath()
      ctx.globalAlpha = nodeAlpha(n)
      ctx.fillStyle = colorFor(meta, n.id)
      ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2)
      ctx.fill()
      ctx.lineWidth = 1
      ctx.strokeStyle = GROUND
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // Labels — as many as fit without overlapping, biggest traders first.
    const { lang } = getState()
    const nameOf = id => countryName(meta, id, lang)
    const size = labelSize(container, cw, vp.scale)
    if (frameNo++ % 20 === 0) {
      labelDx = placeLabels(_nodes, {
        size, nameOf, isVisible: n => nodeAlpha(n) > 0, pinnedId,
        max: pinnedId || vp.scale > 1.5 ? Infinity : 24,
        view: { x0: -vp.tx / vp.scale, x1: (cw - vp.tx) / vp.scale },
      })
    }
    ctx.font = `${size}px ${LABEL_FONT}`
    ctx.lineJoin = 'round'
    ctx.textAlign = 'center'
    for (const n of _nodes) {
      if (!labelDx.has(n.id)) continue
      ctx.globalAlpha = nodeAlpha(n)
      const name = nameOf(n.id)
      ctx.strokeStyle = GROUND
      ctx.lineWidth = size * 0.28
      ctx.strokeText(name, n.x + labelDx.get(n.id), n.y - n.radius - size * 0.35)
      ctx.fillStyle = INK
      ctx.fillText(name, n.x + labelDx.get(n.id), n.y - n.radius - size * 0.35)
    }
    ctx.globalAlpha = 1
    ctx.restore()  // pop the zoom transform
  }

  function collectConnected(pinnedId, flow) {
    const ids = new Set([pinnedId])
    for (const e of _edges) {
      const s = srcId(e), t = tgtId(e)
      if (flow === 'exports') { if (s === pinnedId) ids.add(t) }
      else if (flow === 'imports') { if (t === pinnedId) ids.add(s) }
      else {
        if (s === pinnedId) ids.add(t)
        else if (t === pinnedId) ids.add(s)
      }
    }
    return ids
  }

  function pointAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect()
    const cw = canvas.width / currentDpr
    const ch = canvas.height / currentDpr
    const x = (clientX - rect.left) * (cw / rect.width)
    const y = (clientY - rect.top)  * (ch / rect.height)
    // Invert the viewport transform so we hit-test in viewBox space (where
    // the node positions live).
    const vp = viewport.value()
    const px = (x - vp.tx) / vp.scale
    const py = (y - vp.ty) / vp.scale
    if (!_quadtree) {
      _quadtree = d3.quadtree().x(d => d.x).y(d => d.y)
        .addAll(_nodes.filter(n => n.x != null))
    }
    // The hit radius shrinks because the world is bigger after zoom-in;
    // 30 viewBox-px / scale keeps the click target the same on-screen.
    return _quadtree.find(px, py, 30 / vp.scale)
  }

  canvas.addEventListener('click', evt => {
    const n = pointAt(evt.clientX, evt.clientY)
    const cur = getState().pinnedId
    if (n) setState({ pinnedId: cur === n.id ? null : n.id })
    else if (cur) setState({ pinnedId: null })
  })

  // Force a redraw when pin or region filter changes. The simulation runs
  // perpetually so the next tick already handles it, but force one in case
  // alpha has settled below the tick threshold.
  const unsubscribe = subscribe((next, prev) => {
    if (
      next.pinnedId !== prev.pinnedId
      || next.regionFilter !== prev.regionFilter
      || next.flow !== prev.flow
      || next.lang !== prev.lang
    ) {
      frameNo = 0
      tick()
    }
  })

  function destroy() {
    unsubscribe()
    canvas.remove()
    _nodes = []
    _edges = []
    _scales = null
    _quadtree = null
  }

  return { update, tick, resize, destroy, root: canvas }
}
