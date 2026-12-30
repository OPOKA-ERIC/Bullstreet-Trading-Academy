import { supabase } from './supabase-client.js'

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

const GATE_PANEL_ID = 'hub-panel-leads-gate'
const TAB_ORDER = ['site', 'challenge', 'leads']
const LOGIN_FOR_LEADS = 'login.html?next=hub.html%23leads'

let activeTab = 'site'
let knownRole = null
let unreadLeads = 0
let leadsCheckToken = 0

const $ = (id) => document.getElementById(id)

export function resolveTabFromHash(hash) {
  const clean = String(hash || '').replace(/^#/, '').trim().toLowerCase()
  if (clean === 'home' || clean === 'website' || clean === 'index') return 'site'
  if (clean === 'charts' || clean === 'prospect' || clean === 'funnel') return 'challenge'
  return Object.prototype.hasOwnProperty.call(TABS, clean) ? clean : 'site'
}

function isTutorRole(role) {
  return role === 'tutor' || role === 'admin'
}

async function fetchRole() {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return 'guest'
    const { data: { user }, error } = await supabase.auth.getUser()
    if (error || !user) return 'guest'
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', session.user.id)
      .single()
    if (profileError || !profile) return 'guest'
    return profile.role || 'student'
  } catch {
    return 'guest'
  }
}

function setBadge(count) {
  unreadLeads = Math.max(0, count)
  const badge = $('hub-leads-badge')
  badge.textContent = String(unreadLeads)
  badge.hidden = unreadLeads === 0
}

function updateChromeForRole(role) {
  const authLink = $('hub-auth-link')
  const logoutBtn = $('logout-btn')
  if (role === 'guest') {
    authLink.hidden = false
    authLink.textContent = 'Tutor login'
    authLink.setAttribute('href', 'login.html?next=hub.html')
    logoutBtn.hidden = true
  } else {
    authLink.hidden = true
    logoutBtn.hidden = false
  }
}

function updateGateUI(role) {
  const title = $('hub-gate-title')
  const body = $('hub-gate-body')
  const loginBtn = $('hub-gate-login')
  const studentLink = $('hub-gate-student')
  loginBtn.hidden = false

  if (role === 'student') {
    title.textContent = 'Tutor access required'
    body.textContent = 'You are currently signed in with a student account. Prospect Leads are only visible to tutors and admins.'
    loginBtn.textContent = 'Switch to tutor login'
    loginBtn.setAttribute('href', 'login.html?switch=1&next=hub.html%23leads')
    studentLink.hidden = false
  } else {
    title.textContent = 'Tutor login required'
    body.textContent = 'The Main Website and Chart Challenge are open to everyone. Sign in with a tutor or admin account to view Prospect Leads.'
    loginBtn.textContent = 'Tutor login'
    loginBtn.setAttribute('href', LOGIN_FOR_LEADS)
    studentLink.hidden = true
  }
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

function paintSelection(key, visiblePanelId) {
  for (const tabKey of TAB_ORDER) {
    const meta = TABS[tabKey]
    const isActive = tabKey === key
    const btn = $(meta.buttonId)
    const panel = $(meta.panelId)
    btn.classList.toggle('active', isActive)
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false')
    btn.tabIndex = isActive ? 0 : -1
    panel.hidden = meta.panelId !== visiblePanelId
  }
  $(GATE_PANEL_ID).hidden = GATE_PANEL_ID !== visiblePanelId
  $('hub-open-link').setAttribute('href', TABS[key].standaloneHref)
}

function unlockLeads() {
  const frame = $(TABS.leads.frameId)
  const wasMounted = Boolean(frame.getAttribute('src'))
  paintSelection('leads', TABS.leads.panelId)
  mountFrameIfNeeded('leads')
  setBadge(0)
  if (wasMounted) refreshLeadsFrame()
}

export function activateTab(key, updateHash = true) {
  const resolved = Object.prototype.hasOwnProperty.call(TABS, key) ? key : 'site'
  leadsCheckToken++
  activeTab = resolved

  if (resolved !== 'leads') {
    paintSelection(resolved, TABS[resolved].panelId)
    mountFrameIfNeeded(resolved)
  } else if (isTutorRole(knownRole)) {
    unlockLeads()
  } else {
    paintSelection('leads', GATE_PANEL_ID)
    updateGateUI(knownRole || 'guest')
  }

  if (updateHash) {
    try {
      window.history.replaceState(null, '', '#' + resolved)
    } catch {
      window.location.hash = resolved
    }
  }

  if (resolved === 'leads' && !isTutorRole(knownRole)) {
    const token = leadsCheckToken
    fetchRole().then((role) => {
      if (token !== leadsCheckToken || activeTab !== 'leads') return
      knownRole = role
      updateChromeForRole(role)
      if (isTutorRole(role)) unlockLeads()
      else updateGateUI(role)
    })
  }
}

function wireEvents() {
  for (const key of TAB_ORDER) {
    $(TABS[key].buttonId).addEventListener('click', () => activateTab(key))
  }

  $('hub-gate-back').addEventListener('click', (event) => {
    event.preventDefault()
    activateTab('site')
  })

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
    if (activeTab === 'leads' && !isTutorRole(knownRole)) return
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
    if (activeTab === 'leads' && isTutorRole(knownRole)) {
      refreshLeadsFrame()
    } else {
      setBadge(unreadLeads + 1)
    }
  })
}

document.addEventListener('DOMContentLoaded', () => {
  wireEvents()
  activateTab(resolveTabFromHash(window.location.hash), false)

  fetchRole().then((role) => {
    knownRole = role
    updateChromeForRole(role)
    if (activeTab === 'leads') {
      if (isTutorRole(role)) unlockLeads()
      else updateGateUI(role)
    }
  })
})
