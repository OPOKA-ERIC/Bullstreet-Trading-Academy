import { requireTutor } from './app-utils.js'

const TABS = {
  site: {
    buttonId: 'hub-tab-site',
    panelId: 'hub-panel-site',
    frameId: 'hub-frame-site',
    standaloneHref: '../index.html'
  },
  challenge: {
    buttonId: 'hub-tab-challenge',
    panelId: 'hub-panel-challenge',
    frameId: 'hub-frame-challenge',
    standaloneHref: '../prospect.html'
  },
  leads: {
    buttonId: 'hub-tab-leads',
    panelId: 'hub-panel-leads',
    frameId: 'hub-frame-leads',
    standaloneHref: './leads.html'
  }
}

const TAB_ORDER = ['site', 'challenge', 'leads']

let activeTab = 'site'
let unreadLeads = 0

const $ = (id) => document.getElementById(id)

export function resolveTabFromHash(hash) {
  const clean = String(hash || '').replace(/^#/, '').trim().toLowerCase()
  if (clean === 'home' || clean === 'website' || clean === 'index') return 'site'
  if (clean === 'charts' || clean === 'prospect' || clean === 'funnel') return 'challenge'
  return Object.prototype.hasOwnProperty.call(TABS, clean) ? clean : 'site'
}

function setBadge(count) {
  unreadLeads = Math.max(0, count)
  const badge = $('hub-leads-badge')
  badge.textContent = String(unreadLeads)
  badge.hidden = unreadLeads === 0
}

function mountFrameIfNeeded(key) {
  const frame = $(TABS[key].frameId)
  if (!frame.getAttribute('src')) {
    frame.setAttribute('src', frame.dataset.src)
  }
  return frame
}

function refreshLeadsFrame() {
  const frame = $(TABS.leads.frameId)
  if (!frame.getAttribute('src')) return
  try {
    const fn = frame.contentWindow && frame.contentWindow.BSALeadsRefresh
    if (typeof fn === 'function') fn()
  } catch {
    // Embedded window may still be initializing; it loads fresh leads on boot anyway.
  }
}

export function activateTab(key, updateHash = true) {
  const resolved = Object.prototype.hasOwnProperty.call(TABS, key) ? key : 'site'

  for (const tabKey of TAB_ORDER) {
    const meta = TABS[tabKey]
    const isActive = tabKey === resolved
    const btn = $(meta.buttonId)
    const panel = $(meta.panelId)
    btn.classList.toggle('active', isActive)
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false')
    btn.tabIndex = isActive ? 0 : -1
    panel.hidden = !isActive
  }

  mountFrameIfNeeded(resolved)
  activeTab = resolved
  $('hub-open-link').setAttribute('href', TABS[resolved].standaloneHref)

  if (resolved === 'leads') {
    setBadge(0)
    refreshLeadsFrame()
  }

  if (updateHash) {
    try {
      window.history.replaceState(null, '', '#' + resolved)
    } catch {
      window.location.hash = resolved
    }
  }
}

function wireEvents() {
  for (const key of TAB_ORDER) {
    $(TABS[key].buttonId).addEventListener('click', () => activateTab(key))
  }

  $('hub-tablist').addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const nextIdx = (TAB_ORDER.indexOf(activeTab) + delta + TAB_ORDER.length) % TAB_ORDER.length
    const next = TAB_ORDER[nextIdx]
    activateTab(next)
    $(TABS[next].buttonId).focus()
  })

  window.addEventListener('hashchange', () => {
    activateTab(resolveTabFromHash(window.location.hash), false)
  })

  $('hub-reload-btn').addEventListener('click', () => {
    const frame = mountFrameIfNeeded(activeTab)
    if (activeTab === 'leads') setBadge(0)
    try {
      frame.contentWindow.location.reload()
    } catch {
      frame.setAttribute('src', frame.dataset.src)
    }
  })

  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return
    if (!event.data || event.data.type !== 'bsa:lead-saved') return
    const challengeFrame = $('hub-frame-challenge')
    if (challengeFrame && challengeFrame.contentWindow && event.source !== challengeFrame.contentWindow) {
      return
    }
    if (activeTab === 'leads') {
      refreshLeadsFrame()
    } else {
      setBadge(unreadLeads + 1)
    }
  })
}

document.addEventListener('DOMContentLoaded', async () => {
  const session = await requireTutor('dashboard.html')
  if (!session) return

  $('hub-status').hidden = true
  $('hub-main').hidden = false

  wireEvents()
  activateTab(resolveTabFromHash(window.location.hash))
})
