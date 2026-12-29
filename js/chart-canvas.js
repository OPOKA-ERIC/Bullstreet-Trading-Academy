import { sliceToHead, livePips } from './chart-math.js'

const COLORS = {
  bgTop: '#0b1220',
  bgBottom: '#0e1729',
  grid: 'rgba(148, 163, 184, 0.07)',
  axisText: '#7f8ba3',
  bull: '#22c55e',
  bear: '#ef4444',
  ema: '#38bdf8',
  gold: '#d4af37',
  rangeFill: 'rgba(129, 140, 248, 0.10)',
  rangeBorder: 'rgba(129, 140, 248, 0.42)',
  rangeText: '#a5b4fc'
}

function niceStep(raw) {
  if (!Number.isFinite(raw) || raw <= 0) return 1
  const pow = Math.pow(10, Math.floor(Math.log10(raw)))
  const n = raw / pow
  if (n < 1.5) return 1 * pow
  if (n < 3) return 2 * pow
  if (n < 7) return 5 * pow
  return 10 * pow
}

function fmtTime(mins) {
  const m = ((mins % 1440) + 1440) % 1440
  const h = Math.floor(m / 60)
  const mm = m % 60
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

export class ChartPlayer {
  constructor(canvas, round) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.round = round
    this.candles = round.market.candles.slice(0, round.end + 1)
    this.ema = round.market.ema.slice(0, round.end + 1)
    this.rangeBox = round.market.rangeBox
    this.viewHead = round.decide + 1
    this.trade = null
    this.showClues = false
    this.showAnnotations = false
    this.clueReveal = 1
    this.stoppedMarked = false
    this.raf = null
    this.width = 0
    this.height = 0

    this.computeDomain()

    this.reducedMotion = false
    if (typeof window !== 'undefined' && window.matchMedia) {
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      this.resizeObserver = new ResizeObserver(() => {
        this.resize()
        this.draw()
      })
      this.resizeObserver.observe(canvas.parentElement || canvas)
    }

    this.resize()
  }

  computeDomain() {
    const vals = [...this.candles.map((c) => [c.l, c.h]), ...this.ema.map((e) => [e, e])].flat()
    if (this.trade) vals.push(this.trade.entry, this.trade.stopPrice)
    if (this.rangeBox) vals.push(this.rangeBox.low, this.rangeBox.high)
    let lo = Math.min(...vals)
    let hi = Math.max(...vals)
    const span = Math.max(hi - lo, 10)
    this.minP = lo - span * 0.12
    this.maxP = hi + span * 0.14
    if (this.showAnnotations) {
      const pinSpan = (this.maxP - this.minP) * 0.06
      this.minP -= pinSpan * 0.4
      this.maxP += pinSpan * 0.4
    }
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect()
    const cssW = Math.max(260, rect.width || (this.canvas.parentElement && this.canvas.parentElement.clientWidth) || 720)
    const cssH = Math.max(240, Math.round(cssW * (cssW < 560 ? 0.72 : 0.52)))
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
    this.width = cssW
    this.height = cssH
    this.canvas.style.height = `${cssH}px`
    if (this.canvas.width !== Math.round(cssW * dpr) || this.canvas.height !== Math.round(cssH * dpr)) {
      this.canvas.width = Math.round(cssW * dpr)
      this.canvas.height = Math.round(cssH * dpr)
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  cancelAnimation() {
    if (this.raf !== null) {
      cancelAnimationFrame(this.raf)
      this.raf = null
    }
  }

  setTrade(trade) {
    this.trade = trade
    this.stoppedMarked = false
    this.computeDomain()
  }

  setRevealAnnotations(show) {
    this.showAnnotations = show
    this.showClues = show
    this.clueReveal = 1
    this.computeDomain()
  }

  playReveal(targetHead = this.round.decide + 1, durationMs = 1400, callbacks = {}) {
    return this.animateHead(targetHead, durationMs, callbacks)
  }

  animateHead(targetHead, durationMs, { onFrame, onDone } = {}) {
    this.cancelAnimation()
    if (this.reducedMotion || durationMs <= 0) {
      this.viewHead = targetHead
      this.draw()
      if (onFrame) onFrame(this.getLivePnl(), this.shownCandles())
      if (onDone) onDone()
      return Promise.resolve()
    }

    const startHead = this.viewHead
    const delta = targetHead - startHead
    return new Promise((resolve) => {
      const t0 = performance.now()
      const tick = (now) => {
        const t = Math.min(1, (now - t0) / durationMs)
        const eased = delta > 0 ? 1 - Math.pow(1 - t, 1.5) : t
        this.viewHead = startHead + delta * (t === 1 ? 1 : eased)
        this.draw()
        const shown = this.shownCandles()
        const pnl = this.getLivePnl(shown)
        if (onFrame) onFrame(pnl, shown)
        if (t < 1) {
          this.raf = requestAnimationFrame(tick)
        } else {
          this.raf = null
          if (onDone) onDone()
          resolve()
        }
      }
      this.raf = requestAnimationFrame(tick)
    })
  }

  shownCandles() {
    return sliceToHead(this.candles, this.viewHead)
  }

  getLivePnl(shown = this.shownCandles()) {
    if (!this.trade) return null
    const res = livePips(this.trade, shown, this.round.pipSize)
    if (res && res.out) this.stoppedMarked = true
    return res
  }

  draw() {
    const ctx = this.ctx
    const W = this.width
    const H = this.height
    if (!W || !H) return

    const padR = 68
    const padL = 10
    const padT = 26
    const padB = 26
    const plotW = W - padL - padR
    const plotH = H - padT - padB

    const grad = ctx.createLinearGradient(0, 0, 0, H)
    grad.addColorStop(0, COLORS.bgTop)
    grad.addColorStop(1, COLORS.bgBottom)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, W, H)

    const totalBars = this.round.end + 2
    const step = plotW / totalBars
    const bodyW = Math.max(2, Math.min(13, step * 0.64))
    const xForBar = (i) => padL + (i + 0.5) * step
    const yForPrice = (p) => padT + ((this.maxP - p) / (this.maxP - this.minP)) * plotH

    this._geom = { padL, padR, padT, padB, plotW, plotH, xForBar, yForPrice, bodyW, step }

    // Grid + right price labels
    ctx.font = '10.5px Inter, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 1
    const priceStep = niceStep((this.maxP - this.minP) / 5)
    const firstTick = Math.ceil(this.minP / priceStep) * priceStep
    for (let p = firstTick; p <= this.maxP; p += priceStep) {
      const y = Math.round(yForPrice(p)) + 0.5
      ctx.strokeStyle = COLORS.grid
      ctx.beginPath()
      ctx.moveTo(padL, y)
      ctx.lineTo(W - padR, y)
      ctx.stroke()
      ctx.fillStyle = COLORS.axisText
      ctx.textAlign = 'left'
      ctx.fillText(p.toFixed(1), W - padR + 7, y)
    }

    // Bottom time labels
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    const labelEvery = W < 480 ? 14 : 10
    for (let i = 0; i <= this.round.end; i += labelEvery) {
      const x = xForBar(i)
      ctx.fillStyle = COLORS.axisText
      ctx.fillText(fmtTime(this.candles[i].t), x, H - padB + 8)
    }

    // Future zone hint (up to right edge while future not fully revealed)
    const fx = xForBar(this.round.decide) + step * 0.5
    const rightEdge = W - padR
    if (this.viewHead < this.round.end + 0.5 && fx < rightEdge) {
      ctx.fillStyle = 'rgba(212, 175, 55, 0.035)'
      ctx.fillRect(fx, padT, rightEdge - fx, plotH)
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.25)'
      ctx.setLineDash([3, 4])
      ctx.beginPath()
      ctx.moveTo(fx, padT)
      ctx.lineTo(fx, padT + plotH)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.font = 'bold 42px Sora, Inter, sans-serif'
      ctx.fillStyle = 'rgba(212, 175, 55, 0.14)'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const midFuture = Math.max(fx + 34, (fx + rightEdge) / 2)
      ctx.fillText('?', midFuture, padT + plotH * 0.45)
    }

    // Session Range box (bars 0..rangeTo)
    if (this.rangeBox) {
      const rb = this.rangeBox
      const bx = xForBar(rb.from) - bodyW
      const bw = (rb.to - rb.from + 1) * step + bodyW * 0.5
      const yTop = yForPrice(rb.high)
      const yBot = yForPrice(rb.low)
      ctx.fillStyle = COLORS.rangeFill
      ctx.fillRect(bx, yTop, bw, yBot - yTop)
      ctx.strokeStyle = COLORS.rangeBorder
      ctx.setLineDash([4, 4])
      ctx.strokeRect(bx, yTop, bw, yBot - yTop)
      ctx.setLineDash([])
      ctx.font = '600 9.5px Inter, system-ui, sans-serif'
      ctx.fillStyle = COLORS.rangeText
      ctx.textAlign = 'left'
      ctx.textBaseline = 'bottom'
      ctx.fillText('SESSION RANGE', bx + 5, yTop - 4)
    }

    // 50 EMA line for revealed bars
    ctx.strokeStyle = COLORS.ema
    ctx.lineWidth = 1.8
    ctx.lineJoin = 'round'
    ctx.beginPath()
    const shownCount = Math.min(this.candles.length, Math.ceil(this.viewHead - 0.001))
    for (let i = 0; i < shownCount; i++) {
      const x = xForBar(i)
      const y = yForPrice(this.ema[i])
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
    ctx.lineWidth = 1

    // Horizontal coach levels (on reveal)
    if (this.showAnnotations && Array.isArray(this.round.levels)) {
      for (const lv of this.round.levels) {
        const src = this.candles[lv.bar]
        const price = lv.side === 'high' ? src.h : src.l
        const y = yForPrice(price)
        const x0 = xForBar(lv.bar)
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)'
        ctx.setLineDash([5, 4])
        ctx.beginPath()
        ctx.moveTo(x0, y)
        ctx.lineTo(xForBar(this.round.decide) + step * 0.4, y)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.font = '600 9.5px Inter, system-ui, sans-serif'
        ctx.fillStyle = 'rgba(212, 175, 55, 0.92)'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'bottom'
        ctx.fillText(lv.label || '', x0 + 3, y - 3)
      }
    }

    // Structure swing lines (on reveal)
    if (this.showAnnotations && Array.isArray(this.round.structureLines)) {
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.65)'
      ctx.lineWidth = 1.5
      ctx.setLineDash([3, 4])
      for (const line of this.round.structureLines) {
        ctx.beginPath()
        line.forEach((p, idx) => {
          const k = this.candles[p.bar]
          const y = yForPrice(p.side === 'low' ? k.l : p.side === 'high' ? k.h : k.c)
          const x = xForBar(p.bar)
          if (idx === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        })
        ctx.stroke()
      }
      ctx.setLineDash([])
      ctx.lineWidth = 1
    }

    // Candles up to viewHead
    const shown = this.shownCandles()
    for (const k of shown) {
      const up = k.c >= k.o
      const col = up ? COLORS.bull : COLORS.bear
      const x = xForBar(k.i)
      ctx.strokeStyle = col
      ctx.fillStyle = col
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(Math.round(x) + 0.5, yForPrice(k.h))
      ctx.lineTo(Math.round(x) + 0.5, yForPrice(k.l))
      ctx.stroke()

      const yO = yForPrice(k.o)
      const yC = yForPrice(k.c)
      const top = Math.min(yO, yC)
      const hgt = Math.max(1.3, Math.abs(yC - yO))
      ctx.fillRect(x - bodyW / 2, top, bodyW, hgt)
    }
    ctx.lineWidth = 1

    // Highlight decision candle ring before trade
    if (!this.trade && this.viewHead >= this.round.decide + 0.98) {
      const d = this.candles[this.round.decide]
      const x = xForBar(d.i)
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)'
      ctx.setLineDash([2, 3])
      ctx.strokeRect(x - bodyW / 2 - 4, yForPrice(d.h) - 5, bodyW + 8, yForPrice(d.l) - yForPrice(d.h) + 10)
      ctx.setLineDash([])
      ctx.font = '600 9.5px Inter, system-ui, sans-serif'
      ctx.fillStyle = COLORS.gold
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
      ctx.fillText('DECISION CANDLE', x, yForPrice(d.h) - 10)
    }

    // Trade entry + stop lines
    if (this.trade) {
      const t = this.trade
      const xStart = xForBar(t.bar)
      const xEnd = Math.min(rightEdge, xForBar(Math.min(this.viewHead, this.round.end + 0.5)))
      if (xEnd > xStart + 2) {
        ctx.setLineDash([5, 4])
        ctx.lineWidth = 1.3
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)'
        ctx.beginPath()
        ctx.moveTo(xStart, yForPrice(t.entry))
        ctx.lineTo(xEnd, yForPrice(t.entry))
        ctx.stroke()

        ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)'
        ctx.beginPath()
        ctx.moveTo(xStart, yForPrice(t.stopPrice))
        ctx.lineTo(xEnd, yForPrice(t.stopPrice))
        ctx.stroke()
        ctx.setLineDash([])
        ctx.lineWidth = 1

        if (xEnd - xStart > 95) {
          ctx.font = '600 9.5px Inter, system-ui, sans-serif'
          ctx.textAlign = 'right'
          ctx.textBaseline = 'bottom'
          ctx.fillStyle = '#7dd3fc'
          ctx.fillText(`ENTRY ${t.entry.toFixed(2)}`, xEnd - 3, yForPrice(t.entry) - 3)
          ctx.textBaseline = 'top'
          ctx.fillStyle = '#fca5a5'
          ctx.fillText('STOP -150', xEnd - 3, yForPrice(t.stopPrice) + 3)
        }
      }

      // Stop-out X marker
      if (t.outAt !== null && this.stoppedMarked) {
        const sx = xForBar(t.outAt)
        const sy = yForPrice(t.stopPrice)
        ctx.fillStyle = '#ef4444'
        ctx.beginPath()
        ctx.arc(sx, sy, 9, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(sx - 3.5, sy - 3.5)
        ctx.lineTo(sx + 3.5, sy + 3.5)
        ctx.moveTo(sx + 3.5, sy - 3.5)
        ctx.lineTo(sx - 3.5, sy + 3.5)
        ctx.stroke()
        ctx.lineWidth = 1
      }
    }

    // Last price tag on right axis
    if (shown.length) {
      const last = shown[shown.length - 1]
      const ly = yForPrice(last.c)
      ctx.fillStyle = last.c >= last.o ? COLORS.bull : COLORS.bear
      ctx.fillRect(W - padR + 2, ly - 8, padR - 3, 16)
      ctx.fillStyle = '#0a0e17'
      ctx.font = '700 10px Inter, system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(last.c.toFixed(2), W - padR / 2 + 1, ly)
    }

    // Numbered clue pins
    if (this.showClues && this.clueReveal > 0) {
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 11px Inter, system-ui, sans-serif'
      this.round.clues.forEach((c, idx) => {
        const k = this.candles[c.bar]
        if (!k || c.bar >= this.viewHead) return
        const x = xForBar(c.bar)
        const y = c.at === 'high' ? yForPrice(k.h) - 17 : yForPrice(k.l) + 17
        ctx.beginPath()
        ctx.arc(x, y, 10, 0, Math.PI * 2)
        ctx.fillStyle = COLORS.gold
        ctx.fill()
        ctx.strokeStyle = '#0a0e17'
        ctx.lineWidth = 1.5
        ctx.stroke()
        ctx.fillStyle = '#0a0e17'
        ctx.fillText(String(idx + 1), x, y + 0.5)
      })
    }

    // Top-left legend
    ctx.font = '600 10.5px Inter, system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = COLORS.ema
    ctx.fillRect(padL + 4, 10, 14, 2)
    ctx.fillStyle = '#cbd5e1'
    ctx.fillText('50 EMA', padL + 22, 11)
  }

  destroy() {
    this.cancelAnimation()
    if (this.resizeObserver) this.resizeObserver.disconnect()
  }
}
