import * as d3 from 'd3'

const TROPIC = 23.44

// Backdrop: the coffee belt (the band between the tropics, where coffee grows)
// and a faint dot per country so the active nodes read against a world.
// Follows the shared viewport every frame, so it zooms with the renderers.
export function createBasemap(container, meta, viewport) {
  const svg = d3.select(container).insert('svg', ':first-child')
    .attr('class', 'basemap').attr('aria-hidden', 'true')
  const g = svg.append('g')

  function draw({ w, h, project }) {
    svg.attr('viewBox', `0 0 ${w} ${h}`)
    g.selectAll('*').remove()
    const top = project({ lon: 0, lat: TROPIC })[1]
    const bottom = project({ lon: 0, lat: -TROPIC })[1]
    g.append('rect').attr('class', 'belt')
      .attr('x', -4 * w).attr('width', 9 * w).attr('y', top).attr('height', bottom - top)
    g.append('g').selectAll('circle')
      .data(Object.values(meta.countries).map(project).filter(Boolean))
      .join('circle').attr('class', 'country-dot')
      .attr('r', w / 540).attr('cx', d => d[0]).attr('cy', d => d[1])
  }

  function frame() {
    const t = viewport.value()
    g.attr('transform', `translate(${t.tx},${t.ty}) scale(${t.scale})`)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  return { draw }
}
