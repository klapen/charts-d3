import { getState, setState, subscribe } from './state.js'
import { REGION_COLOR } from './scales.js'
import { applyLang } from './i18n.js'

const REGIONS = [
  { region: 'South America', en: 'South America', es: 'Suramérica' },
  { region: 'Africa',        en: 'Africa',        es: 'África' },
  { region: 'Asia',          en: 'Asia',          es: 'Asia' },
  { region: 'Europe',        en: 'Europe',        es: 'Europa' },
  { region: 'North America', en: 'North America', es: 'Norteamérica' },
]

export function renderLegend() {
  const ul = document.getElementById('legend')
  ul.replaceChildren()

  for (const it of REGIONS) {
    const li = document.createElement('li')
    li.tabIndex = 0
    li.dataset.region = it.region
    li.setAttribute('role', 'button')
    li.setAttribute('aria-pressed', 'false')
    li.innerHTML = `
      <span class="legend-dot" style="background:${REGION_COLOR[it.region]}"></span>
      <span data-en="${it.en}" data-es="${it.es}">${it.en}</span>
    `
    li.addEventListener('click', () => {
      const cur = getState().regionFilter
      setState({ regionFilter: cur === it.region ? null : it.region })
    })
    li.addEventListener('keydown', e => {
      if (e.code !== 'Enter' && e.code !== 'Space') return
      e.preventDefault()
      e.stopPropagation()  // Space is also the global play shortcut
      li.click()
    })
    ul.appendChild(li)
  }

  const belt = document.createElement('li')
  belt.className = 'legend-belt'
  belt.innerHTML = '<span></span><span data-en="Coffee belt, where it grows" data-es="Cinturón del café, donde se cultiva"></span>'
  ul.appendChild(belt)

  applyLang(getState().lang)  // translate the freshly added children

  // Reflect the current selection in the legend's own visual state.
  function reflect() {
    const active = getState().regionFilter
    for (const li of ul.querySelectorAll('li[data-region]')) {
      const on = li.dataset.region === active
      li.setAttribute('aria-pressed', String(on))
    }
  }
  reflect()

  subscribe((next, prev) => {
    if (next.regionFilter !== prev.regionFilter) reflect()
    if (next.lang !== prev.lang) applyLang(next.lang)
  })
}
