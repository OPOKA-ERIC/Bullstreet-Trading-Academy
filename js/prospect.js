import { ChartPlayer } from './chart-canvas.js'
import {
  getRoundById,
  pickRoundIds,
  simulateRoundTrade,
  formatRoundFeedback,
  gradeAnswer
} from './prospect-scenarios.js'
import {
  COUNTRIES,
  EXPERIENCE_OPTIONS,
  READINESS_OPTIONS,
  CONTACT_PREF_OPTIONS,
  BEST_TIME_OPTIONS,
  normalizePhone,
  buildTeamWhatsAppUrl
} from './prospect-config.js'

const SESSION_KEY = 'bsa_prospect_session_v1'
const SEEN_KEY = 'bsa_prospect_seen_v1'
const MAX_AGE_MS = 24 * 60 * 60 * 1000
const RING_CIRC = 2 * Math.PI * 78

const $ = (id) => document.getElementById(id)

const SCREENS = ['hook', 'chart', 'score', 'stakes', 'qualifier', 'contact', 'done']

const state = {
  screen: 'hook',
  roundIds: [],
  roundIndex: 0,
  tradesAlone: null,
  qStage: 'trend',
  trendPick: null,
  picks: [],
  qualStep: 0,
  experience: null,
  readiness: null,
  contactPref: 'text',
  bestTime: 'Any time works',
  contactShownAt: 0,
  leadSaved: false
}

let player = null
let lastPayload = null
let submitting = false

function readStorage(kind, key) {
  try {
    return kind === 'local' ? window.localStorage.getItem(key) : window.sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(kind, key, value) {
  try {
    if (kind === 'local') window.localStorage.setItem(key, value)
    else window.sessionStorage.setItem(key, value)
  } catch {
    // Storage unavailable (private browsing / quota): continue in-memory.
  }
}

function removeStorage(kind, key) {
  try {
    if (kind === 'local') window.localStorage.removeItem(key)
    else window.sessionStorage.removeItem(key)
  } catch {
    // ignore
  }
}

function getSeenIds() {
  try {
    const raw = readStorage('local', SEEN_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

function recordSeen(ids) {
  const merged = [...ids, ...getSeenIds()]
  const unique = [...new Set(merged)].slice(0, 36)
  writeStorage('local', SEEN_KEY, JSON.stringify(unique))
}

function saveSession() {
  if (state.screen === 'done') {
    removeStorage('session', SESSION_KEY)
    return
  }
  const safeStage = state.qStage === 'replaying' ? 'move' : state.qStage
  const data = {
    screen: state.screen,
    roundIds: state.roundIds,
    roundIndex: state.roundIndex,
    tradesAlone: state.tradesAlone,
    qStage: safeStage,
    trendPick: state.trendPick,
    picks: state.picks,
    qualStep: state.qualStep,
    experience: state.experience,
    readiness: state.readiness,
    contactPref: state.contactPref,
    bestTime: state.bestTime,
    savedAt: Date.now()
  }
  writeStorage('session', SESSION_KEY, JSON.stringify(data))
}

function loadSession() {
  try {
    const raw = readStorage('session', SESSION_KEY)
    if (!raw) return false
    const d = JSON.parse(raw)
    if (!d || typeof d !== 'object') return false
    if (Date.now() - Number(d.savedAt || 0) > MAX_AGE_MS) return false
    if (!SCREENS.includes(d.screen) || d.screen === 'hook' || d.screen === 'done') return false

    const ids = Array.isArray(d.roundIds) ? d.roundIds : []
    if (ids.length !== 4 || !ids.every((id) => getRoundById(id))) return false

    state.roundIds = ids
    state.roundIndex = Math.min(3, Math.max(0, Number(d.roundIndex) || 0))
    state.tradesAlone = typeof d.tradesAlone === 'boolean' ? d.tradesAlone : null
    state.trendPick = ['up', 'down', 'none'].includes(d.trendPick) ? d.trendPick : null
    state.picks = Array.isArray(d.picks) ? d.picks.slice(0, 4) : []
    state.qStage = ['trend', 'move', 'feedback'].includes(d.qStage) ? d.qStage : 'trend'

    if (state.qStage !== 'trend' && !state.trendPick) state.qStage = 'trend'
    if (state.qStage === 'feedback') {
      const p = state.picks[state.roundIndex]
      const cur = getRoundById(state.roundIds[state.roundIndex])
      if (!p || p.round !== cur.id) state.qStage = state.trendPick ? 'move' : 'trend'
    }

    state.qualStep = [0, 1, 2].includes(d.qualStep) ? d.qualStep : 0
    state.experience = EXPERIENCE_OPTIONS.some((o) => o.value === d.experience) ? d.experience : null
    state.readiness = READINESS_OPTIONS.some((o) => o.value === d.readiness) ? d.readiness : null
    state.contactPref = CONTACT_PREF_OPTIONS.some((o) => o.value === d.contactPref) ? d.contactPref : 'text'
    state.bestTime = typeof d.bestTime === 'string' && d.bestTime.length <= 40 ? d.bestTime : 'Any time works'
    state.screen = d.screen

    if (state.screen === 'chart' && !state.roundIds[state.roundIndex]) state.screen = 'hook'
    return state.screen !== 'hook'
  } catch {
    return false
  }
}

function computeScore() {
  return state.picks.reduce((sum, p) => sum + (p && p.trendOk ? 1 : 0) + (p && p.moveOk ? 1 : 0), 0)
}

function computeStopsHit() {
  return state.picks.reduce((sum, p) => sum + (p && p.stopped ? 1 : 0), 0)
}

function destroyPlayer() {
  if (player) {
    player.destroy()
    player = null
  }
}

function progressForState() {
  switch (state.screen) {
    case 'hook': return { label: '', pct: 0, visible: false }
    case 'chart': {
      const base = (state.roundIndex / 4) * 68
      const bonus = state.qStage === 'feedback' ? 17 : state.qStage === 'trend' ? 4 : 10
      return { label: `Chart ${state.roundIndex + 1} of 4`, pct: Math.round(base + bonus), visible: true }
    }
    case 'score': return { label: 'Your score', pct: 76, visible: true }
    case 'stakes': return { label: 'Your next step', pct: 84, visible: true }
    case 'qualifier': return { label: `Step ${state.qualStep + 1} of 4`, pct: 88 + state.qualStep * 2, visible: true }
    case 'contact': return { label: 'Final step', pct: 97, visible: true }
    case 'done': return { label: 'Complete', pct: 100, visible: true }
    default: return { label: '', pct: 0, visible: false }
  }
}

function updateChrome() {
  const p = progressForState()
  $('progress-wrap').style.display = p.visible ? '' : 'none'
  $('progress-label').textContent = p.label
  $('progress-fill').style.width = `${p.pct}%`
  const showRestart = state.screen !== 'hook'
  $('restart-btn').style.display = showRestart ? '' : 'none'
  $('mobile-restart-btn').style.display = showRestart ? '' : 'none'
}

function render() {
  for (const name of SCREENS) {
    $(`screen-${name}`).hidden = name !== state.screen
  }
  if (state.screen !== 'chart') destroyPlayer()
  if (state.screen === 'done') saveSession()
  updateChrome()

  switch (state.screen) {
    case 'chart': renderChartScreen(); break
    case 'score': renderScoreScreen(); break
    case 'stakes': renderStakesScreen(); break
    case 'qualifier': renderQualifierScreen(); break
    case 'contact': renderContactScreen(); break
    case 'done': renderDoneScreen(); break
    default: break
  }
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function setPlayerPnlFinal(round, pick) {
  const pill = $('live-pnl')
  pill.hidden = false
  pill.classList.remove('is-loss', 'is-flat')
  if (pick.move === 'wait') {
    pill.textContent = 'Stayed flat · 0 pips'
    pill.classList.add('is-flat')
  } else if (pick.stopped) {
    pill.textContent = `${pick.pips} pips · stopped out`
    pill.classList.add('is-loss')
  } else {
    pill.textContent = `${pick.pips >= 0 ? '+' : ''}${pick.pips} pips`
    if (pick.pips < 0) pill.classList.add('is-loss')
  }
}

function renderChartScreen() {
  const round = getRoundById(state.roundIds[state.roundIndex])
  if (!round) {
    state.screen = 'hook'
    render()
    return
  }

  $('chart-count').textContent = `Chart ${state.roundIndex + 1} of 4`
  $('chart-pair').textContent = round.pairLabel

  if (!player || player.round.id !== round.id) {
    destroyPlayer()
    player = new ChartPlayer($('chart-canvas'), round)
  }

  const q1Wrap = $('q1-block')
  const q2Wrap = $('q2-block')
  const fbWrap = $('feedback-block')
  const q1Btns = $('q1-buttons')
  const q2Btns = $('q2-buttons')
  const statusEl = $('chart-status')

  q1Wrap.hidden = false
  fbWrap.hidden = true

  if (state.qStage === 'trend') {
    q2Wrap.hidden = true
    q1Btns.querySelectorAll('button').forEach((b) => {
      b.disabled = false
      b.classList.remove('is-selected')
    })
    player.cancelAnimation()
    player.setTrade(null)
    player.setRevealAnnotations(false)
    player.viewHead = round.decide + 1
    player.draw()
    $('live-pnl').hidden = true
    statusEl.classList.remove('is-live')
    statusEl.textContent = 'Study the trend and structure up to the highlighted candle.'
    return
  }

  q1Btns.querySelectorAll('button').forEach((b) => {
    b.disabled = true
    b.classList.toggle('is-selected', b.dataset.trend === state.trendPick)
  })

  if (state.qStage === 'move') {
    q2Wrap.hidden = false
    q2Btns.querySelectorAll('button').forEach((b) => {
      b.disabled = false
      b.classList.remove('is-selected')
    })
    player.cancelAnimation()
    player.setTrade(null)
    player.setRevealAnnotations(false)
    player.viewHead = round.decide + 1
    player.draw()
    $('live-pnl').hidden = true
    statusEl.classList.remove('is-live')
    statusEl.textContent = 'Decision candle closed. Choose Buy, Sell, or Wait.'
    return
  }

  // qStage === 'feedback'
  const pick = state.picks[state.roundIndex]
  if (!pick) {
    state.qStage = state.trendPick ? 'move' : 'trend'
    renderChartScreen()
    return
  }

  q2Wrap.hidden = false
  q2Btns.querySelectorAll('button').forEach((b) => {
    b.disabled = true
    b.classList.toggle('is-selected', b.dataset.move === pick.move)
  })

  const sim = simulateRoundTrade(round, pick.move)
  player.cancelAnimation()
  player.setTrade(sim.trade)
  player.stoppedMarked = sim.stopped
  player.setRevealAnnotations(true)
  player.viewHead = round.end + 1
  player.draw()

  setPlayerPnlFinal(round, pick)
  statusEl.classList.remove('is-live')
  if (pick.move === 'wait') {
    statusEl.textContent = 'Replay complete — you stayed flat while price played out above.'
  } else if (sim.stopped) {
    statusEl.textContent = `Replay complete — your 150-pip stop was hit after ${sim.bars} bars.`
  } else {
    statusEl.textContent = 'Replay complete — your position stayed open through the move.'
  }

  renderFeedback(round, pick)
}

function renderFeedback(round, pick) {
  const fb = formatRoundFeedback(round, pick.move)

  const chipTrend = $('chip-trend')
  chipTrend.textContent = pick.trendOk ? 'Trend: Correct' : 'Trend: Missed'
  chipTrend.className = `p-chip ${pick.trendOk ? 'is-good' : 'is-bad'}`

  const chipMove = $('chip-move')
  chipMove.textContent = pick.moveOk
    ? 'Move: Best call'
    : round.best === 'wait'
      ? 'Move: Better to wait'
      : 'Move: Not the best move'
  chipMove.className = `p-chip ${pick.moveOk ? 'is-good' : 'is-bad'}`

  const chipPnl = $('chip-pnl')
  if (pick.move === 'wait') {
    chipPnl.textContent = 'You stayed flat (0 pips)'
    chipPnl.className = 'p-chip is-neutral'
  } else if (fb.userSim.stopped) {
    chipPnl.textContent = `Stopped out: ${fb.userSim.pips} pips in ${fb.userSim.bars} bars`
    chipPnl.className = 'p-chip is-bad'
  } else {
    chipPnl.textContent = `Result: ${fb.userSim.pips >= 0 ? '+' : ''}${fb.userSim.pips} pips`
    chipPnl.className = `p-chip ${fb.userSim.pips >= 0 ? 'is-good' : 'is-bad'}`
  }

  $('fb-kicker').textContent = round.title
  $('fb-title').textContent = fb.title
  $('fb-body').textContent = fb.body

  const list = $('clue-list')
  list.textContent = ''
  round.clues.forEach((clue, idx) => {
    const li = document.createElement('li')
    const num = document.createElement('span')
    num.className = 'p-clue-num'
    num.textContent = String(idx + 1)
    const txt = document.createElement('span')
    txt.textContent = clue.text
    li.appendChild(num)
    li.appendChild(txt)
    list.appendChild(li)
  })

  $('fb-lesson').textContent = round.lesson
  $('next-round-btn').textContent = state.roundIndex < 3 ? 'Next chart →' : 'See my score →'
  $('feedback-block').hidden = false
}

function startTrade(move) {
  if (state.screen !== 'chart' || state.qStage !== 'move') return
  const round = getRoundById(state.roundIds[state.roundIndex])
  const pick = gradeAnswer(round, state.trendPick, move)
  state.picks = state.picks.slice(0, state.roundIndex)
  state.picks[state.roundIndex] = pick

  const q2Btns = $('q2-buttons')
  q2Btns.querySelectorAll('button').forEach((b) => {
    b.disabled = true
    b.classList.toggle('is-selected', b.dataset.move === move)
  })

  state.qStage = 'replaying'
  saveSession()

  const statusEl = $('chart-status')
  const pill = $('live-pnl')
  statusEl.classList.add('is-live')
  statusEl.textContent = "Let's see what happens…"
  pill.hidden = false
  pill.classList.remove('is-loss', 'is-flat')

  if (move === 'wait') {
    pill.textContent = 'Sitting out · no position'
    pill.classList.add('is-flat')
  } else {
    pill.textContent = '0 pips'
  }

  const sim = simulateRoundTrade(round, move)
  player.setTrade(sim.trade)
  player.viewHead = round.decide + 1

  const remaining = round.end - round.decide
  const duration = Math.max(2800, Math.min(4200, remaining * 200))

  player.animateHead(round.end + 1, duration, {
    onFrame: (pnl) => {
      if (move === 'wait' || !pnl) return
      pill.textContent = pnl.out
        ? `${pnl.pips} pips · stopped out`
        : `${pnl.pips >= 0 ? '+' : ''}${pnl.pips} pips`
      pill.classList.toggle('is-loss', pnl.pips < 0)
    },
    onDone: () => {
      state.qStage = 'feedback'
      saveSession()
      updateChrome()
      player.setRevealAnnotations(true)
      player.draw()
      setPlayerPnlFinal(round, pick)
      renderFeedback(round, pick)

      statusEl.classList.remove('is-live')
      if (move === 'wait') {
        statusEl.textContent = 'Replay complete — you stayed flat while price played out above.'
      } else if (pick.stopped) {
        statusEl.textContent = `Replay complete — your 150-pip stop was hit after ${sim.bars} bars.`
      } else {
        statusEl.textContent = 'Replay complete — your position stayed open through the move.'
      }

      $('feedback-block').scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  })
}

function renderScoreScreen() {
  const score = computeScore()
  const ring = $('score-ring-fg')
  const circumference = RING_CIRC
  ring.style.strokeDashoffset = String(circumference)
  ring.style.stroke = score >= 6 ? '#22c55e' : score >= 4 ? '#d4af37' : '#ef4444'
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      ring.style.strokeDashoffset = String(circumference * (1 - score / 8))
    })
  })
  $('score-value').textContent = String(score)

  let headline = ''
  let sub = ''
  if (score >= 7) {
    headline = 'You already read price like a technician.'
    sub = 'Strong calls on trend and execution. Structured training sharpens your risk model, execution speed and consistency so skill becomes reliable income.'
  } else if (score >= 4) {
    headline = 'You see parts of the picture — structure is missing.'
    sub = 'Some calls were spot on, others fell for traps that have clear visual tells. Learning market structure and level validation connects the dots.'
  } else {
    headline = 'Right now, traps are doing the trading for you.'
    sub = 'The good news: every mistake on these 4 charts comes from patterns taught step-by-step in our first three weeks.'
  }
  if (state.tradesAlone === false && score >= 5) {
    sub += ` Not bad for someone who said they usually rely on signals or are new — you clearly have raw chart instinct to build on.`
  }
  $('score-headline').textContent = headline
  $('score-sub').textContent = sub

  const wrap = $('skill-breakdown')
  wrap.textContent = ''
  state.picks.forEach((p) => {
    if (!p) return
    const row = document.createElement('div')
    row.className = 'p-bk-row'
    const left = document.createElement('div')
    const skill = document.createElement('div')
    skill.className = 'p-bk-skill'
    skill.textContent = p.skill
    const lesson = document.createElement('div')
    lesson.className = 'p-bk-lesson'
    lesson.textContent = p.lesson
    left.appendChild(skill)
    left.appendChild(lesson)

    const badges = document.createElement('div')
    badges.className = 'p-bk-badges'
    const b1 = document.createElement('span')
    b1.className = `p-mini-badge ${p.trendOk ? 'ok' : 'no'}`
    b1.textContent = p.trendOk ? 'Trend right' : 'Trend missed'
    const b2 = document.createElement('span')
    b2.className = `p-mini-badge ${p.moveOk ? 'ok' : 'no'}`
    b2.textContent = p.moveOk ? 'Move right' : 'Move missed'
    badges.appendChild(b1)
    badges.appendChild(b2)

    row.appendChild(left)
    row.appendChild(badges)
    wrap.appendChild(row)
  })
}

function renderStakesScreen() {
  const stopsHit = computeStopsHit()
  const lossUsd = stopsHit * 150

  let missedPips = 0
  state.picks.forEach((p) => {
    if (!p || p.moveOk || p.move === 'wait') return
    const r = getRoundById(p.round)
    if (!r || r.best === 'wait') return
    const bestSim = simulateRoundTrade(r, r.best)
    if (bestSim.pips > 0) missedPips += bestSim.pips
  })

  const card = document.querySelector('.p-loss-card')
  if (stopsHit > 0) {
    card.classList.remove('is-clean')
    $('stakes-title').textContent = stopsHit === 1
      ? '1 of your trades hit its 150-pip stop.'
      : `${stopsHit} of your trades hit their 150-pip stop.`
    $('stakes-intro').textContent = 'In this challenge, a stop-out only cost you a point. On a live account, it comes straight out of your trading balance.'
    $('stakes-loss-num').textContent = `-$${lossUsd.toLocaleString()}`
    $('stakes-loss-desc').textContent = `${stopsHit} stop${stopsHit > 1 ? 's' : ''} × $150 each at 0.10 lots — and that is before spreads or larger lot sizes. At 0.50 lots, multiply that loss by five.`
    $('stakes-compare').textContent = lossUsd >= 249
      ? `Your simulated stop losses ($${lossUsd}) already exceed the cost of our $249 4-Week Package — where you learn to read these traps before putting real money behind them.`
      : 'Just two stopped-out trades ($300 at 0.10 lots) cost more than our $249 4-Week Package. Learning structure early is cheaper than paying the market tuition.'
  } else {
    card.classList.add('is-clean')
    $('stakes-title').textContent = 'Zero stops hit — strong capital protection.'
    $('stakes-intro').textContent = 'You kept your hypothetical 150-pip stops untouched across all 4 scenarios.'
    $('stakes-loss-num').textContent = '$0'
    $('stakes-loss-desc').textContent = 'Avoiding unnecessary losses is the foundation of every consistently profitable trader.'
    $('stakes-compare').textContent = missedPips > 0
      ? `You protected capital — and left around ${missedPips} pips of clean trend moves on the table. Professional training pairs your patience with precise entries and position sizing.`
      : 'Protecting capital is half the battle. Structured training turns that discipline into a repeatable system, position sizing and a verified edge.'
  }
}

const QUAL_STEPS = [
  {
    key: 'experience',
    label: 'Question 1 of 3',
    question: 'How much trading experience do you have?',
    sub: 'We match you to the right track and starting point.',
    options: EXPERIENCE_OPTIONS
  },
  {
    key: 'readiness',
    label: 'Question 2 of 3',
    question: 'When would you like to start training?',
    sub: 'Your tutor follows up at your pace — no pressure.',
    options: READINESS_OPTIONS
  },
  {
    key: 'contactPref',
    label: 'Question 3 of 3',
    question: 'How should your tutor reach you on WhatsApp?',
    sub: 'Choose message or call, and let us know the best time.',
    options: CONTACT_PREF_OPTIONS
  }
]

let qualContinueBtn = null

function renderQualifierScreen() {
  const step = QUAL_STEPS[state.qualStep] || QUAL_STEPS[0]
  $('qual-step-label').textContent = step.label
  $('qual-question').textContent = step.question
  $('qual-sub').textContent = step.sub

  const wrap = $('qual-options')
  wrap.textContent = ''
  const currentVal = state[step.key]

  step.options.forEach((opt) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `p-choice${opt.value === currentVal && step.key === 'contactPref' ? ' is-selected' : ''}`
    const title = document.createElement('span')
    title.className = 'p-choice-title'
    title.textContent = opt.label
    const sub = document.createElement('span')
    sub.className = 'p-choice-sub'
    sub.textContent = opt.sub
    btn.appendChild(title)
    btn.appendChild(sub)

    btn.addEventListener('click', () => {
      state[step.key] = opt.value
      if (step.key === 'contactPref') {
        wrap.querySelectorAll('.p-choice').forEach((el) => el.classList.remove('is-selected'))
        btn.classList.add('is-selected')
        saveSession()
      } else {
        saveSession()
        state.qualStep += 1
        saveSession()
        render()
      }
    })
    wrap.appendChild(btn)
  })

  const timeWrap = $('best-time-wrap')
  const isContactPrefStep = step.key === 'contactPref'
  timeWrap.hidden = !isContactPrefStep

  if (isContactPrefStep) {
    const pills = $('best-time-pills')
    pills.textContent = ''
    BEST_TIME_OPTIONS.forEach((opt) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = `p-time-pill${state.bestTime === opt.label ? ' is-selected' : ''}`
      b.textContent = opt.label
      b.addEventListener('click', () => {
        state.bestTime = opt.label
        pills.querySelectorAll('.p-time-pill').forEach((el) => el.classList.remove('is-selected'))
        b.classList.add('is-selected')
        saveSession()
      })
      pills.appendChild(b)
    })

    if (!qualContinueBtn) {
      qualContinueBtn = document.createElement('button')
      qualContinueBtn.type = 'button'
      qualContinueBtn.className = 'btn btn-primary btn-lg'
      qualContinueBtn.style.marginTop = '24px'
      qualContinueBtn.textContent = 'Continue to my report →'
      qualContinueBtn.addEventListener('click', () => {
        state.screen = 'contact'
        saveSession()
        render()
        scrollToTop()
      })
      timeWrap.appendChild(qualContinueBtn)
    }
  }
}

function renderContactScreen() {
  state.contactShownAt = Date.now()
  const prefText = state.contactPref === 'call' ? 'a WhatsApp call' : 'a WhatsApp text'
  const readinessObj = READINESS_OPTIONS.find((o) => o.value === state.readiness)
  $('contact-summary').textContent = `Score: ${computeScore()}/8 · Ready: ${readinessObj ? readinessObj.label.toLowerCase() : 'when it fits'} · We'll reach out via ${prefText} (${state.bestTime.toLowerCase()}).`
  $('lead-error').hidden = true
}

function buildMessageSummary(payload) {
  const expLabel = (EXPERIENCE_OPTIONS.find((o) => o.value === payload.experience) || {}).label || 'Not answered'
  const readyLabel = (READINESS_OPTIONS.find((o) => o.value === payload.readiness) || {}).label || 'Not answered'
  const moveWord = (m) => (m === 'buy' ? 'Buy' : m === 'sell' ? 'Sell' : 'Wait')
  const trendWord = (t) => (t === 'up' ? 'Uptrend' : t === 'down' ? 'Downtrend' : 'No trend')

  const lines = [
    'Hello Bullstreet Academy! I completed your Live Chart Challenge on the website.',
    `Name: ${payload.name}`,
    `Score: ${payload.score}/${payload.max_score} (stops hit: ${payload.stops_hit})`,
    `Trades on my own analysis now: ${payload.trades_alone === true ? 'Yes' : payload.trades_alone === false ? 'No' : 'Not answered'}`,
    `Experience: ${expLabel}`,
    `Ready to start: ${readyLabel}`,
    `Preferred follow-up: ${payload.contact_pref === 'call' ? 'WhatsApp call' : 'WhatsApp text'} (${payload.best_time || 'Any time works'})`,
    'Chart calls:',
    ...payload.picks.map((p, i) => {
      const r = getRoundById(p.round)
      const bestLabel = r ? moveWord(r.best) : ''
      return `${i + 1}. ${p.skill} — Trend: ${trendWord(p.trend)}${p.trendOk ? ' (ok)' : ' (miss)'} | Move: ${moveWord(p.move)}${p.moveOk ? ' (best)' : ` (best: ${bestLabel})`}`
    }),
    `WhatsApp: +${payload.phone}`,
    `Email: ${payload.email}`
  ]
  return lines.join('\n')
}

function showLeadError(msg) {
  const el = $('lead-error')
  el.textContent = msg
  el.hidden = false
}

function validateLeadForm() {
  const nameInput = $('lead-name')
  const emailInput = $('lead-email')
  const phoneInput = $('lead-phone')

  nameInput.classList.remove('is-invalid')
  emailInput.classList.remove('is-invalid')
  phoneInput.classList.remove('is-invalid')

  const name = nameInput.value.trim()
  const email = emailInput.value.trim().toLowerCase()
  const country = $('lead-country').value
  const norm = normalizePhone(phoneInput.value, country)

  let firstBad = null
  if (name.length < 1 || name.length > 80) {
    nameInput.classList.add('is-invalid')
    firstBad = firstBad || 'Please enter your name (up to 80 characters).'
  }
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    emailInput.classList.add('is-invalid')
    firstBad = firstBad || 'Please enter a valid email address (e.g. you@example.com).'
  }
  if (!norm.valid) {
    phoneInput.classList.add('is-invalid')
    firstBad = firstBad || 'Please enter a valid WhatsApp number with country code.'
  }

  return { error: firstBad, name, email, norm }
}

function buildPayloadFromValidated(v) {
  return {
    name: v.name,
    email: v.email,
    phone: v.norm.phone,
    phone_country: v.norm.phoneCountry,
    trades_alone: typeof state.tradesAlone === 'boolean' ? state.tradesAlone : null,
    score: computeScore(),
    max_score: 8,
    stops_hit: computeStopsHit(),
    picks: state.picks.slice(0, 4).map((p) => ({
      round: p.round,
      skill: String(p.skill || '').slice(0, 80),
      trend: p.trend,
      move: p.move,
      trendOk: Boolean(p.trendOk),
      moveOk: Boolean(p.moveOk),
      stopped: Boolean(p.stopped),
      pips: Number(p.pips) || 0
    })),
    experience: state.experience || null,
    readiness: state.readiness || 'indecisive',
    contact_pref: state.contactPref || 'text',
    best_time: String(state.bestTime || 'Any time works').slice(0, 40)
  }
}

async function insertLead(payload) {
  let timerId = null
  try {
    const { supabase } = await import('./supabase-client.js')
    const timeout = new Promise((_, reject) => {
      timerId = setTimeout(() => reject(new Error('Lead save timed out')), 10000)
    })
    const result = await Promise.race([
      supabase.from('prospect_leads').insert(payload),
      timeout
    ])
    if (result && result.error) {
      return { ok: false, error: result.error }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err }
  } finally {
    if (timerId) clearTimeout(timerId)
  }
}

async function handleLeadSubmit(ev) {
  ev.preventDefault()
  if (submitting) return

  const honeypot = $('lead-website').value
  if (honeypot) {
    state.leadSaved = true
    lastPayload = buildPayloadFromValidated({
      name: 'Guest', email: 'hidden@example.com', norm: { phone: '256000000000', phoneCountry: 'UG' }
    })
    state.screen = 'done'
    render()
    return
  }

  const v = validateLeadForm()
  if (v.error) {
    showLeadError(v.error)
    return
  }
  if (Date.now() - state.contactShownAt < 1600) {
    showLeadError('Please review your details for a second, then tap submit again.')
    return
  }

  submitting = true
  const btn = $('lead-submit')
  const originalText = btn.textContent
  btn.disabled = true
  btn.textContent = 'Saving your report…'
  $('lead-error').hidden = true

  const payload = buildPayloadFromValidated(v)
  lastPayload = payload
  const res = await insertLead(payload)

  submitting = false
  btn.disabled = false
  btn.textContent = originalText

  state.leadSaved = Boolean(res.ok)
  if (state.leadSaved) notifyParentLeadSaved()
  state.screen = 'done'
  render()
  scrollToTop()
}

function notifyParentLeadSaved() {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'bsa:lead-saved' }, window.location.origin)
    }
  } catch {
    // Standalone mode or restricted embedding: nothing to notify.
  }
}

function renderDoneScreen() {
  const payload = lastPayload || {
    name: 'there',
    score: computeScore(),
    max_score: 8,
    stops_hit: computeStopsHit(),
    readiness: state.readiness || 'indecisive',
    experience: state.experience,
    contact_pref: state.contactPref,
    best_time: state.bestTime,
    phone: ''
  }
  const firstName = String(payload.name || 'there').trim().split(/\s+/)[0]
  const msg = buildMessageSummary({ ...payload, email: payload.email || 'Provided on form' })
  $('done-wa-btn').href = buildTeamWhatsAppUrl(msg)

  const icon = $('done-icon')
  icon.textContent = state.leadSaved ? '✓' : '!'
  icon.classList.toggle('is-warn', !state.leadSaved)
  $('done-retry-btn').hidden = state.leadSaved

  const prefText = payload.contact_pref === 'call' ? 'a WhatsApp call' : 'a WhatsApp text message'
  if (state.leadSaved) {
    $('done-title').textContent = `Got it, ${firstName}! Your report is saved.`
    $('done-body').textContent = `A Bullstreet tutor is reviewing your ${payload.score}/8 result and will reach out with ${prefText} (${String(payload.best_time || 'any time').toLowerCase()}). Want answers right now? Tap below to start the WhatsApp chat yourself — your answers are already filled in.`
  } else {
    $('done-title').textContent = `Almost there, ${firstName} — send your report on WhatsApp.`
    $('done-body').textContent = 'We could not reach our online database from your connection just now. Your results are ready below — tap the WhatsApp button to send your pre-filled score and answers directly to our team so nothing gets lost.'
  }

  const summary = $('done-summary')
  summary.textContent = ''
  const readyLabel = (READINESS_OPTIONS.find((o) => o.value === payload.readiness) || {}).label || 'Flexible'
  const rows = [
    ['Challenge score', `${payload.score} / ${payload.max_score}`],
    ['Stops hit in challenge', `${payload.stops_hit} of 4`],
    ['Readiness', readyLabel],
    ['Follow-up channel', `${payload.contact_pref === 'call' ? 'WhatsApp call' : 'WhatsApp text'} · ${payload.best_time || 'Any time'}`],
    ['Report status', state.leadSaved ? 'Saved — tutor assigned' : 'Awaiting WhatsApp send (tap button above)']
  ]
  rows.forEach(([k, v]) => {
    const row = document.createElement('div')
    row.className = 'p-done-row'
    const ks = document.createElement('span')
    ks.textContent = k
    const vs = document.createElement('span')
    vs.textContent = v
    row.appendChild(ks)
    row.appendChild(vs)
    summary.appendChild(row)
  })
}

function startNewChallenge(tradesAlone) {
  destroyPlayer()
  const ids = pickRoundIds(Math.random, getSeenIds())
  recordSeen(ids)

  state.screen = 'chart'
  state.roundIds = ids
  state.roundIndex = 0
  state.tradesAlone = tradesAlone
  state.qStage = 'trend'
  state.trendPick = null
  state.picks = []
  state.qualStep = 0
  state.experience = null
  state.readiness = null
  state.contactPref = 'text'
  state.bestTime = 'Any time works'
  state.leadSaved = false
  lastPayload = null

  saveSession()
  render()
  scrollToTop()
}

function resetToHook() {
  destroyPlayer()
  removeStorage('session', SESSION_KEY)
  state.screen = 'hook'
  state.roundIds = []
  state.roundIndex = 0
  state.tradesAlone = null
  state.qStage = 'trend'
  state.trendPick = null
  state.picks = []
  state.qualStep = 0
  state.leadSaved = false
  lastPayload = null
  $('mobile-menu').classList.remove('open')
  render()
  scrollToTop()
}

function init() {
  // Mobile menu
  $('nav-toggle').addEventListener('click', () => {
    $('mobile-menu').classList.toggle('open')
  })
  $('mobile-menu').querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => $('mobile-menu').classList.remove('open'))
  })

  // Countries
  const countrySel = $('lead-country')
  COUNTRIES.forEach((c) => {
    const opt = document.createElement('option')
    opt.value = c.code
    opt.textContent = `${c.code} (+${c.dial})`
    countrySel.appendChild(opt)
  })
  countrySel.value = 'UG'

  // Hook
  document.querySelectorAll('[data-hook]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const yes = btn.dataset.hook === 'yes'
      startNewChallenge(yes)
    })
  })

  // Restart
  $('restart-btn').addEventListener('click', resetToHook)
  $('mobile-restart-btn').addEventListener('click', resetToHook)

  // Q1 / Q2 delegation
  $('q1-buttons').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-trend]')
    if (!btn || btn.disabled || state.qStage !== 'trend') return
    state.trendPick = btn.dataset.trend
    state.qStage = 'move'
    saveSession()
    render()
    $('q2-block').scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  })

  $('q2-buttons').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-move]')
    if (!btn || btn.disabled || state.qStage !== 'move') return
    startTrade(btn.dataset.move)
  })

  $('next-round-btn').addEventListener('click', () => {
    if (state.roundIndex < 3) {
      state.roundIndex += 1
      state.qStage = 'trend'
      state.trendPick = null
      saveSession()
      render()
      scrollToTop()
    } else {
      state.screen = 'score'
      saveSession()
      render()
      scrollToTop()
    }
  })

  $('to-stakes-btn').addEventListener('click', () => {
    state.screen = 'stakes'
    saveSession()
    render()
    scrollToTop()
  })

  $('to-qual-btn').addEventListener('click', () => {
    state.screen = 'qualifier'
    saveSession()
    render()
    scrollToTop()
  })

  $('qual-back').addEventListener('click', () => {
    if (state.qualStep > 0) {
      state.qualStep -= 1
      saveSession()
      render()
    } else {
      state.screen = 'stakes'
      saveSession()
      render()
    }
  })

  $('contact-back').addEventListener('click', () => {
    state.screen = 'qualifier'
    state.qualStep = 2
    saveSession()
    render()
  })

  $('lead-form').addEventListener('submit', handleLeadSubmit)

  $('done-retry-btn').addEventListener('click', async () => {
    if (!lastPayload || submitting) return
    submitting = true
    const btn = $('done-retry-btn')
    btn.disabled = true
    btn.textContent = 'Retrying…'
    const res = await insertLead(lastPayload)
    submitting = false
    btn.disabled = false
    btn.textContent = 'Retry saving my report'
    state.leadSaved = Boolean(res.ok)
    if (state.leadSaved) notifyParentLeadSaved()
    renderDoneScreen()
  })

  $('done-retake-btn').addEventListener('click', () => {
    const prevAlone = state.tradesAlone
    removeStorage('session', SESSION_KEY)
    const ids = pickRoundIds(Math.random, getSeenIds())
    recordSeen(ids)
    state.screen = 'chart'
    state.roundIds = ids
    state.roundIndex = 0
    state.tradesAlone = prevAlone
    state.qStage = 'trend'
    state.trendPick = null
    state.picks = []
    state.qualStep = 0
    state.leadSaved = false
    lastPayload = null
    saveSession()
    render()
    scrollToTop()
  })

  loadSession()
  render()
}

init()
