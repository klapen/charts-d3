import * as d3 from 'd3'
import { getState, subscribe } from './state.js'
import { loadYtd } from './data-loader.js'
import { countryName } from './country-names.js'

// "This year so far": one exporter's top destinations against the same months
// of the year before. Bars are this year, the tick on each row is last year.
// Colombia and Brazil share this module; markup lives in index.html.
const TYPES = ['green', 'roasted', 'soluble']
const COLORS = { green: '#4d9a4a', roasted: '#84401b', soluble: '#1f6fb0' }
const INK = '#2b1a12'
const AXIS_TEXT = '#5d5346'
const AXIS_LINE = '#a9ae99'
const CHERRY = '#9c1b20'
const TOP = 12

const TEXT = {
  en: {
    title: (m, y) => `${y} so far (January to ${m}): where the coffee goes`,
    lastYear: y => `Same months of ${y}`,
    green: 'Green', roasted: 'Roasted', soluble: 'Soluble and extracts',
    bags: 'bags', isNew: 'new', total: 'Total',
  },
  es: {
    title: (m, y) => `${y} hasta ahora (enero a ${m}): a dónde va el café`,
    lastYear: y => `Mismos meses de ${y}`,
    green: 'Verde', roasted: 'Tostado', soluble: 'Soluble y extractos',
    bags: 'sacos', isNew: 'nuevo', total: 'Total',
  },
}

const locale = lang => (lang === 'es' ? 'es-CO' : 'en-US')

function formatValue(v, measure, lang) {
  const nf = d => new Intl.NumberFormat(locale(lang), { maximumFractionDigits: d })
  const digits = x => (x < 10 ? 1 : 0)
  if (measure === 'usd') return `$${nf(digits(v / 1e6)).format(v / 1e6)}M`
  return `${nf(digits(v / 1e3)).format(v / 1e3)}${lang === 'es' ? ' mil' : 'k'}`
}

function formatChange(now, before, lang) {
  if (!before) return TEXT[lang].isNew
  const pct = Math.round((now / before - 1) * 100)
  if (Math.abs(pct) >= 300) return `×${(now / before).toFixed(0)}`
  return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`
}

export function wireYtdChart(prefix, origin, highlight = null) {
  const root = document.getElementById(`${prefix}-ytd-canvas`)
  if (!root) return
  const title = document.getElementById(`${prefix}-ytd-title`)
  const legend = document.getElementById(`${prefix}-ytd-legend`)
  const measureButtons = document.querySelectorAll(`#${prefix}-ytd-measure button`)
  const typeSelect = document.getElementById(`${prefix}-ytd-type`)

  const tooltip = document.createElement('div')
  tooltip.className = 'absolute pointer-events-none bg-neutral-900/95 border border-neutral-700 ' +
    'text-neutral-100 text-xs px-2 py-1 tabular-nums z-10'
  tooltip.style.display = 'none'
  root.appendChild(tooltip)

  let data = null
  let width = 0
  let measure = 'usd'
  let type = 'all'

  for (const btn of measureButtons) {
    btn.addEventListener('click', () => {
      measure = btn.dataset.measure
      for (const b of measureButtons) b.setAttribute('aria-pressed', String(b === btn))
      render()
    })
  }
  typeSelect.addEventListener('change', () => { type = typeSelect.value; render() })
  subscribe((next, prev) => { if (next.lang !== prev.lang) render() })

  // Loads on first reveal: the section is hidden until its tab opens.
  let requested = false
  new ResizeObserver(entries => {
    const w = entries[0].contentRect.width
    if (!w || w === width) return
    width = w
    if (data) return requestAnimationFrame(render)
    if (requested) return
    requested = true
    loadYtd()
      .then(all => { data = all[origin]; render() })
      .catch(err => { requested = false; width = 0; console.error('ytd chart failed', err) })
  }).observe(root)

  function render() {
    if (!data || !width) return
    const { lang } = getState()
    const t = TEXT[lang]
    const shown = type === 'all' ? TYPES : [type]
    // Cell layout from build_viz_data.py: [usd, bags, usd before, bags before]
    const col = measure === 'usd' ? 0 : 1
    const sum = (cells, i) => d3.sum(shown, k => cells[k][i])
    const rows = Object.entries(data.destinations)
      .map(([iso3, cells]) => ({ iso3, cells, now: sum(cells, col), before: sum(cells, col + 2) }))
      .filter(d => d.now > 0)
      .sort((a, b) => b.now - a.now)
      .slice(0, TOP)

    const month = new Date(2000, data.last_month - 1, 1)
      .toLocaleDateString(locale(lang), { month: 'long' })
    title.textContent = t.title(month, data.year)
    legend.innerHTML = shown.map(k =>
      `<li class="flex items-center gap-1.5"><span class="inline-block w-3 h-3" style="background:${COLORS[k]}"></span>${t[k]}</li>`,
    ).join('') + `<li class="flex items-center gap-1.5"><span class="tick-key"></span>${t.lastYear(data.year - 1)}</li>`

    const M = { top: 4, right: 104, bottom: 24, left: width < 480 ? 104 : 136 }
    const rowH = 27
    const innerW = Math.max(0, width - M.left - M.right)
    const innerH = rows.length * rowH
    const x = d3.scaleLinear()
      .domain([0, d3.max(rows, d => Math.max(d.now, d.before)) || 1]).range([0, innerW])
    const y = d3.scaleBand().domain(rows.map(d => d.iso3)).range([0, innerH]).padding(0.3)

    d3.select(root).select('svg').remove()
    tooltip.style.display = 'none'
    const height = innerH + M.top + M.bottom
    const svg = d3.select(root).append('svg')
      .attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%')
      .style('display', 'block').attr('role', 'img')
      .attr('aria-label', rows.map(d =>
        `${countryName(null, d.iso3, lang)} ${formatValue(d.now, measure, lang)} ${formatChange(d.now, d.before, lang)}`).join('; '))
    const g = svg.append('g').attr('transform', `translate(${M.left},${M.top})`)

    g.append('g').attr('transform', `translate(0,${innerH})`)
      .call(d3.axisBottom(x).ticks(innerW < 300 ? 2 : 5).tickFormat(v => (v ? formatValue(v, measure, lang) : '0')))
      .call(s => s.selectAll('text').attr('fill', AXIS_TEXT).attr('font-size', 12))
      .call(s => s.selectAll('line, path').attr('stroke', AXIS_LINE))

    const row = g.selectAll('g.row').data(rows).join('g').attr('class', 'row')
      .attr('transform', d => `translate(0,${y(d.iso3)})`)
    const mid = y.bandwidth() / 2

    row.append('text').attr('x', -8).attr('y', mid).attr('text-anchor', 'end')
      .attr('dominant-baseline', 'central').attr('font-size', 12.5)
      .attr('font-weight', d => (d.iso3 === highlight ? 700 : 400))
      .attr('fill', d => (d.iso3 === highlight ? CHERRY : INK))
      .text(d => countryName(null, d.iso3, lang))
    row.each(function (d) {
      let from = 0
      for (const k of shown) {
        const v = d.cells[k][col]
        d3.select(this).append('rect').attr('x', x(from)).attr('width', x(v))
          .attr('height', y.bandwidth()).attr('fill', COLORS[k])
        from += v
      }
    })
    row.filter(d => d.before > 0).append('line')
      .attr('x1', d => x(d.before)).attr('x2', d => x(d.before))
      .attr('y1', -3).attr('y2', y.bandwidth() + 3)
      .attr('stroke', INK).attr('stroke-width', 2.5)
    const label = row.append('text').attr('y', mid).attr('dominant-baseline', 'central')
      .attr('x', d => x(Math.max(d.now, d.before)) + 8).attr('font-size', 12.5).attr('fill', INK)
    label.append('tspan').attr('font-weight', 650).text(d => formatValue(d.now, measure, lang))
    label.append('tspan').attr('dx', 6).attr('fill', AXIS_TEXT)
      .text(d => formatChange(d.now, d.before, lang))

    row.append('rect').attr('x', -M.left).attr('y', -y.step() * 0.15)
      .attr('width', width).attr('height', y.step()).attr('fill', 'transparent')
      .on('pointermove', (e, d) => showTip(e, d, shown, col, t, lang))
      .on('pointerleave', () => { tooltip.style.display = 'none' })
  }

  function showTip(e, d, shown, col, t, lang) {
    const unit = measure === 'bags' ? ` ${t.bags}` : ''
    const line = (name, now, before) =>
      `<div>${name}: ${formatValue(now, measure, lang)}${unit} (${data.year - 1}: ${formatValue(before, measure, lang)})</div>`
    tooltip.innerHTML = `<div class="font-semibold">${countryName(null, d.iso3, lang)}</div>` +
      shown.filter(k => d.cells[k][col] || d.cells[k][col + 2])
        .map(k => line(t[k], d.cells[k][col], d.cells[k][col + 2])).join('') +
      (shown.length > 1 ? line(t.total, d.now, d.before) : '')
    tooltip.style.display = 'block'
    const [px, py] = d3.pointer(e, root)
    tooltip.style.left = `${Math.max(0, Math.min(px + 12, width - tooltip.offsetWidth))}px`
    tooltip.style.top = `${Math.max(0, py - tooltip.offsetHeight - 10)}px`
  }
}
