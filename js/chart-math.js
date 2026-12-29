// Pure candle generation and trade simulation math (no DOM dependencies).

export const STOP_OFFSET = 15 // 15.00 gold move = 150 pips
export const PIP_SIZE = 0.1

export function mulberry32(seed) {
  let t = seed >>> 0
  return function () {
    t = (t + 0x6d2b79f5) >>> 0
    let e = t
    e = Math.imul(e ^ (e >>> 15), 1 | e)
    e ^= e + Math.imul(e ^ (e >>> 7), 61 | e)
    return ((e ^ (e >>> 14)) >>> 0) / 4294967296
  }
}

const round2 = (n) => Math.round(n * 100) / 100
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export function fmtTokens(text, isBull) {
  return String(text).replace(/\[([^\]|]*)\|([^\]]*)\]/g, (_, a, b) => (isBull ? a : b))
}

export function buildMarketData(spec) {
  const randA = mulberry32(spec.seed)
  const randB = mulberry32((0x9e3779b9 ^ spec.seed) >>> 0)
  const noise = () => (randB() + randB() + randB() + randB() - 2) * 1.15
  const vary = spec.vary ?? 0.9
  const size = spec.size ?? 2.4
  const mirror = !!spec.mirror
  const dir = mirror ? -1 : 1
  const exact = spec.exact || {}
  const clamps = spec.clamp || []

  const pts = [...spec.path].sort((a, b) => a[0] - b[0]).map(([x, y]) => {
    const pinned = exact[x] && exact[x].c !== undefined
    return [x, pinned ? exact[x].c : y + (randA() * 2 - 1) * vary]
  })

  const minX = pts[0][0]
  const maxX = pts[pts.length - 1][0]
  const closeAt = new Map()

  let r = 0
  let dyn = 1
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, y0] = pts[k]
    const [x1, y1] = pts[k + 1]
    for (let x = x0; x < x1; x++) {
      const t = (x - x0) / (x1 - x0)
      dyn = clamp(0.86 * dyn + 0.14 + 0.12 * noise(), 0.55, 1.7)
      r = 0.48 * r + noise() * size * 0.5 * dyn
      const wave = Math.pow(Math.sin(Math.PI * t), 0.6)
      closeAt.set(x, y0 + (y1 - y0) * t + r * wave)
    }
  }
  closeAt.set(maxX, pts[pts.length - 1][1])
  for (const [k, v] of Object.entries(exact)) {
    if (v && v.c !== undefined) closeAt.set(Number(k), v.c)
  }

  const emaOff = new Map()
  const alpha = 2 / (50 + 1)
  let prevEma = closeAt.get(minX)
  let prevClose = prevEma

  const allCandles = []
  for (let x = minX; x <= maxX; x++) {
    const ex = exact[x] || {}
    const rawClose = closeAt.get(x)
    prevEma = alpha * rawClose + (1 - alpha) * prevEma
    emaOff.set(x, prevEma)

    let o = ex.o !== undefined ? ex.o : prevClose
    let c = ex.c !== undefined ? ex.c : rawClose
    const seg = clamps.find((s) => x >= s.from && x <= s.to)

    if (seg) {
      if (ex.o === undefined && seg.low !== undefined && seg.high !== undefined) o = clamp(o, seg.low, seg.high)
      if (ex.c === undefined && seg.low !== undefined && seg.high !== undefined) c = clamp(c, seg.low, seg.high)
    }

    const wickUp = size * (0.1 + Math.pow(randA(), 1.65) * 0.72)
    const wickDn = size * (0.1 + Math.pow(randA(), 1.65) * 0.72)
    let h = Math.max(o, c) + wickUp
    let l = Math.min(o, c) - wickDn

    if (seg) {
      if (seg.high !== undefined) h = Math.min(h, seg.high)
      if (seg.low !== undefined) l = Math.max(l, seg.low)
    }
    if (ex.h !== undefined) h = ex.h
    if (ex.l !== undefined) l = ex.l

    if (ex.l !== undefined && ex.o === undefined) o = Math.max(o, ex.l + 0.2)
    if (ex.l !== undefined && ex.c === undefined) c = Math.max(c, ex.l + 0.2)
    if (ex.h !== undefined && ex.o === undefined) o = Math.min(o, ex.h - 0.2)
    if (ex.h !== undefined && ex.c === undefined) c = Math.min(c, ex.h - 0.2)

    h = Math.max(h, o, c)
    l = Math.min(l, o, c)

    allCandles.push({
      i: x,
      t: (((x * (spec.tf || 15)) % 1440) + 1440) % 1440,
      o: round2(spec.base + dir * o),
      h: round2(spec.base + (mirror ? -l : h)),
      l: round2(spec.base + (mirror ? -h : l)),
      c: round2(spec.base + dir * c)
    })
    prevClose = c
  }

  const candles = allCandles.filter((k) => k.i >= 0)
  const ema = allCandles.filter((k) => k.i >= 0).map((k) => round2(spec.base + dir * emaOff.get(k.i)))

  const rf = spec.rangeFrom ?? 0
  const rt = spec.rangeTo ?? 20
  const boxCandles = candles.filter((k) => k.i >= rf && k.i <= rt)
  let rangeBox = null
  if (boxCandles.length) {
    rangeBox = {
      from: boxCandles[0].i,
      to: boxCandles[boxCandles.length - 1].i,
      low: round2(Math.min(...boxCandles.map((k) => k.l)) - 0.3),
      high: round2(Math.max(...boxCandles.map((k) => k.h)) + 0.3)
    }
  }

  return { candles, ema, rangeBox }
}

export function sliceToHead(candles, head) {
  const full = Math.min(candles.length, Math.max(0, Math.floor(head)))
  const out = candles.slice(0, full)
  const frac = head - full
  if (frac > 0.001 && full < candles.length) {
    const t = candles[full]
    const legs = t.c >= t.o ? [t.o, t.l, t.h, t.c] : [t.o, t.h, t.l, t.c]
    const lens = [0, 1, 2].map((i) => Math.abs(legs[i + 1] - legs[i]))
    const total = lens[0] + lens[1] + lens[2]
    let dist = frac * total
    let cur = t.o
    let hi = t.o
    let lo = t.o
    for (let i = 0; i < 3 && dist > 0; i++) {
      const step = Math.min(lens[i], dist)
      if (lens[i] > 0) {
        cur = legs[i] + Math.sign(legs[i + 1] - legs[i]) * step
        hi = Math.max(hi, cur)
        lo = Math.min(lo, cur)
      }
      dist -= step
    }
    out.push({ ...t, h: round2(hi), l: round2(lo), c: round2(cur) })
  }
  return out
}

export function simulateTrade(candles, decide, end, move, stopOffset = STOP_OFFSET, pipSize = PIP_SIZE) {
  if (move !== 'buy' && move !== 'sell') {
    return { move: 'wait', pips: 0, bars: 0, stopped: false, trade: null }
  }
  const d = candles[decide]
  const entry = d.c
  const s = move === 'buy' ? 1 : -1
  const stopPrice = round2(entry - s * stopOffset)
  const lastIdx = Math.min(end, candles.length - 1)
  const lossPips = -Math.round(stopOffset / pipSize)

  for (let b = decide + 1; b <= lastIdx; b++) {
    const k = candles[b]
    const hit = move === 'buy' ? k.l <= stopPrice : k.h >= stopPrice
    if (hit) {
      return {
        move,
        pips: lossPips,
        bars: b - decide,
        stopped: true,
        trade: { side: move, bar: decide, entry, stopPrice, outAt: b, outPips: lossPips }
      }
    }
  }
  const last = candles[lastIdx]
  const pips = Math.round((s * (last.c - entry)) / pipSize)
  return {
    move,
    pips,
    bars: 0,
    stopped: false,
    trade: { side: move, bar: decide, entry, stopPrice, outAt: null, outPips: null }
  }
}

export function livePips(trade, shownCandles, pipSize = PIP_SIZE) {
  if (!trade || !shownCandles.length) return null
  const cur = shownCandles[shownCandles.length - 1]
  if (cur.i < trade.bar) return null
  if (trade.outAt !== null) {
    const hit = trade.side === 'buy' ? cur.l <= trade.stopPrice : cur.h >= trade.stopPrice
    if (cur.i > trade.outAt || (cur.i === trade.outAt && hit)) {
      return { pips: trade.outPips, out: true }
    }
  }
  const s = trade.side === 'buy' ? 1 : -1
  return { pips: Math.round((s * (cur.c - trade.entry)) / pipSize), out: false }
}
