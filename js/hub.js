import { supabase } from './supabase-client.js'

const TABS = {
  site: { panelId: 'hub-panel-site', frameId: 'hub-frame-site' },
  challenge: { panelId: 'hub-panel-challenge', frameId: 'hub-frame-challenge' },
  leads: { panelId: 'hub-panel-leads', frameId: 'hub-frame-leads' }
}

const TAB_ORDER = ['site', 'challenge', 'leads']
const SECTION_IDS = ['about', 'syllabus', 'pricing', 'faq']
const GATE_PANEL_ID = 'hub-panel-leads-gate'
const LOGIN_FOR_LEADS = 'login.html?next=hub.html%23leads'
const EMBED_STYLE_ID = 'bsa-hub-embed-style'
const EMBED_CSS = [
  'header.nav { display: none !important; }',
  'body.p-body .p-hero { padding-top: 104px !important; }',
  'body.p-body .p-progress { top: 0 !important; }'
].join('\n')

const boundEmbedDocs = new WeakSet()
let activeTab = 'site'
let knownRole = null
let leadsCheckToken = 0
let pendingSiteSection = null

const $ = (id) => document.getElementById(id)

export function resolveTabFromHash(hash) {
  const clean = String(hash || '').replace(/^#/, '').trim().toLowerCase()
  if (SECTION_IDS.includes(clean)) return 'site'
  if (clean === 'home' || clean === 'website' || clean === 'index') return 'site'
  if (clean === 'charts' || clean === 'prospect' || clean === 'funnel') return 'challenge'
  return Object.prototype.hasOwnProperty.call(TABS, clean) ? clean : 'site'
}

function sectionFromHash(hash) {
  const clean = String(hash || '').replace(/^#/, '').trim().toLowerCase()
  return SECTION_IDS.includes(clean) ? clean : null
}

function isTutorRole(role) {
  return role === 'tutor' || role === 'admin'
}

function setElVisible(el, visible) {
  if (!el) return
  el.hidden = !visible
  el.style.display = visible ? '' : 'none'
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

function updateChromeForRole(role) {
  const isGuest = role === 'guest'
  setElVisible($('hub-login-link'), isGuest)
  setElVisible($('hub-mobile-login-link'), isGuest)
  setElVisible($('logout-btn'), !isGuest)
  setElVisible($('hub-mobile-logout-btn'), !isGuest)
}

function updateGateUI(role) {
  const title = $('hub-gate-title')
  const body = $('hub-gate-body')
  const loginBtn = $('hub-gate-login')
  const studentLink = $('hub-gate-student')
  setElVisible(loginBtn, true)

  if (role === 'student') {
    title.textContent = 'Tutor access required'
    body.textContent = 'You are currently signed in with a student account. Prospect Leads are only visible to tutors and admins.'
    loginBtn.textContent = 'Switch to tutor login'
    loginBtn.setAttribute('href', 'login.html?switch=1&next=hub.html%23leads')
    setElVisible(studentLink, true)
  } else {
    title.textContent = 'Tutor login required'
    body.textContent = 'The Main Website and Chart Challenge are open to everyone. Sign in with a tutor or admin account to view Prospect Leads.'
    loginBtn.textContent = 'Tutor login'
    loginBtn.setAttribute('href', LOGIN_FOR_LEADS)
    setElVisible(studentLink, false)
  }
}

function mountFrameIfNeeded(key) {
  const frame = $(TABS[key].frameId)
  if (!frame.getAttribute('src')) {
    frame.setAttribute('src', frame.dataset.src || frame.getAttribute('data-src'))
  }
  return frame
}

function refreshLeadsFrame() {
  const frame = $(TABS.leads.frameId)
  if (!frame.getAttribute('src')) return
  try {
    const fn = frame.contentWindow && frame.contentWindow.BSALeadsRefresh
    if (typeof fn === 'function') fn()
  } catch {}
}

function closeMobileMenu() {
  const menu = $('mobile-menu')
  if (menu) menu.classList.remove('open')
}

function paintSelection(visiblePanelId) {
  for (const tabKey of TAB_ORDER) {
    $(TABS[tabKey].panelId).hidden = TABS[tabKey].panelId !== visiblePanelId
  }
  $(GATE_PANEL_ID).hidden = GATE_PANEL_ID !== visiblePanelId

  const onLeads = activeTab === 'leads'
  for (const id of ['hub-nav-leads', 'hub-mobile-leads']) {
    const link = $(id)
    if (link) link.classList.toggle('is-current', onLeads)
  }
}

function unlockLeads() {
  const frame = $(TABS.leads.frameId)
  const wasMounted = Boolean(frame.getAttribute('src'))
  activeTab = 'leads'
  paintSelection(TABS.leads.panelId)
  mountFrameIfNeeded('leads')
  if (wasMounted) refreshLeadsFrame()
}

function scrollSiteTo(sectionId) {
  const frame = $('hub-frame-site')
  if (!frame) return
  try {
    if (!sectionId) {
      if (frame.contentWindow && frame.contentWindow.scrollTo) {
        frame.contentWindow.scrollTo({ top: 0, behavior: 'smooth' })
      }
      return
    }
    const doc = frame.contentDocument
    const target = doc && doc.getElementById(sectionId)
    if (target && typeof target.scrollIntoView === 'function') {
      pendingSiteSection = null
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else {
      pendingSiteSection = sectionId
    }
  } catch {
    if (sectionId) pendingSiteSection = sectionId
  }
}

export function activateTab(key, updateHash = true) {
  const resolved = Object.prototype.hasOwnProperty.call(TABS, key) ? key : 'site'
  leadsCheckToken++
  activeTab = resolved
  closeMobileMenu()

  if (resolved !== 'leads') {
    paintSelection(TABS[resolved].panelId)
    mountFrameIfNeeded(resolved)
  } else if (isTutorRole(knownRole)) {
    unlockLeads()
  } else {
    paintSelection(GATE_PANEL_ID)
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

function handleEmbedLinkClick(event) {
  let el = event.target
  while (el && el.tagName !== 'A') el = el.parentElement
  if (!el || el.getAttribute('target') === '_blank') return

  const href = el.getAttribute('href')
  if (!href || href.startsWith('#') || href.startsWith('javascript:')) return

  let url
  try {
    url = new URL(href, el.baseURI || window.location.href)
  } catch {
    return
  }

  if (url.origin !== window.location.origin) {
    el.setAttribute('target', '_blank')
    el.setAttribute('rel', 'noopener')
    return
  }

  const p = url.pathname
  if (p.endsWith('/prospect.html')) {
    event.preventDefault()
    activateTab('challenge')
  } else if (p.endsWith('/leads.html')) {
    event.preventDefault()
    activateTab('leads')
  } else if (p.endsWith('/index.html') || p.endsWith('/')) {
    event.preventDefault()
    activateTab('site')
    scrollSiteTo(url.hash ? url.hash.slice(1) : null)
  } else {
    el.setAttribute('target', '_blank')
    el.setAttribute('rel', 'noopener')
  }
}

function cleanEmbedFrame(key) {
  const frame = $(TABS[key].frameId)
  if (!frame) return
  let doc = null
  try {
    doc = frame.contentDocument
  } catch {
    return
  }
  if (!doc) return

  try {
    if (doc.head && !doc.getElementById(EMBED_STYLE_ID)) {
      const style = doc.createElement('style')
      style.id = EMBED_STYLE_ID
      style.textContent = EMBED_CSS
      doc.head.appendChild(style)
    }
    if (!boundEmbedDocs.has(doc) && doc.addEventListener) {
      boundEmbedDocs.add(doc)
      doc.addEventListener('click', handleEmbedLinkClick, true)
    }
  } catch {}
}

function syncRestartButtons() {
  let showRestart = false
  if (activeTab === 'challenge') {
    try {
      const frame = $('hub-frame-challenge')
      const doc = frame && frame.contentDocument
      const inner = doc && doc.getElementById('restart-btn')
      showRestart = Boolean(inner && inner.style.display !== 'none')
    } catch {
      showRestart = false
    }
  }
  const desktopBtn = $('hub-restart-btn')
  const mobileBtn = $('hub-mobile-restart-btn')
  if (desktopBtn) desktopBtn.style.display = showRestart ? '' : 'none'
  if (mobileBtn) mobileBtn.style.display = showRestart ? '' : 'none'
}

function clickInnerRestart() {
  try {
    const frame = $('hub-frame-challenge')
    const doc = frame && frame.contentDocument
    const inner = doc && doc.getElementById('restart-btn')
    if (inner) inner.click()
  } catch {}
  setTimeout(syncRestartButtons, 50)
}

async function handleLogout() {
  leadsCheckToken++
  try {
    await supabase.auth.signOut()
  } catch {}
  knownRole = 'guest'
  updateChromeForRole('guest')
  activateTab('site')
  scrollSiteTo(null)
}

function wireEvents() {
  $('nav-toggle').addEventListener('click', () => {
    const menu = $('mobile-menu')
    menu.classList.toggle('open')
  })

  $('mobile-menu').addEventListener('click', (event) => {
    const tag = event.target && event.target.tagName
    if (tag === 'A' || tag === 'BUTTON') closeMobileMenu()
  })

  $('hub-brand-link').addEventListener('click', (event) => {
    event.preventDefault()
    activateTab('site')
    scrollSiteTo(null)
  })

  for (const link of document.querySelectorAll('[data-hub-section]')) {
    link.addEventListener('click', (event) => {
      event.preventDefault()
      const section = link.getAttribute('data-hub-section')
      activateTab('site')
      scrollSiteTo(section)
    })
  }

  for (const id of ['hub-nav-challenge-btn', 'hub-mobile-challenge-btn']) {
    $(id).addEventListener('click', (event) => {
      event.preventDefault()
      activateTab('challenge')
    })
  }

  for (const id of ['hub-nav-leads', 'hub-mobile-leads']) {
    $(id).addEventListener('click', (event) => {
      event.preventDefault()
      activateTab('leads')
    })
  }

  $('hub-gate-back').addEventListener('click', (event) => {
    event.preventDefault()
    activateTab('site')
    scrollSiteTo(null)
  })

  $('hub-restart-btn').addEventListener('click', clickInnerRestart)
  $('hub-mobile-restart-btn').addEventListener('click', clickInnerRestart)
  $('logout-btn').addEventListener('click', handleLogout)
  $('hub-mobile-logout-btn').addEventListener('click', handleLogout)

  for (const key of TAB_ORDER) {
    const frame = $(TABS[key].frameId)
    frame.addEventListener('load', () => {
      cleanEmbedFrame(key)
      if (key === 'site' && pendingSiteSection) {
        const section = pendingSiteSection
        pendingSiteSection = null
        scrollSiteTo(section)
      }
      if (key === 'challenge') syncRestartButtons()
    })
  }

  window.addEventListener('hashchange', () => {
    const section = sectionFromHash(window.location.hash)
    activateTab(resolveTabFromHash(window.location.hash), false)
    if (section) scrollSiteTo(section)
  })

  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return
    if (!event.data || event.data.type !== 'bsa:lead-saved') return
    const challengeFrame = $('hub-frame-challenge')
    if (challengeFrame && challengeFrame.contentWindow && event.source !== challengeFrame.contentWindow) return
    if (activeTab === 'leads' && isTutorRole(knownRole)) refreshLeadsFrame()
  })

  if (typeof setInterval === 'function') {
    const timer = setInterval(syncRestartButtons, 250)
    if (timer && typeof timer.unref === 'function') timer.unref()
  }
}

document.addEventListener('DOMContentLoaded', () => {
  wireEvents()
  updateChromeForRole('guest')
  cleanEmbedFrame('site')

  const initialHash = window.location.hash
  const initialSection = sectionFromHash(initialHash)
  activateTab(resolveTabFromHash(initialHash), false)
  if (initialSection) {
    if (activeTab !== 'site') activateTab('site', false)
    scrollSiteTo(initialSection)
  }

  fetchRole().then((role) => {
    knownRole = role
    updateChromeForRole(role)
    if (activeTab === 'leads') {
      if (isTutorRole(role)) unlockLeads()
      else updateGateUI(role)
    }
  })
})
