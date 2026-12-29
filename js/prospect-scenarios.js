import { buildMarketData, simulateTrade, fmtTokens, STOP_OFFSET, PIP_SIZE } from './chart-math.js'

const flipSide = (s) => (s === 'buy' ? 'sell' : s === 'sell' ? 'buy' : 'wait')
const flipTrend = (t) => (t === 'up' ? 'down' : t === 'down' ? 'up' : 'none')
const flipSideName = (side) => (side === 'low' ? 'high' : side === 'high' ? 'low' : 'price')

// Scenarios are authored in their natural direction. mirror=true inverts price around base
// and swaps buy<->sell, up<->down, low<->high, and [first|second] text tokens.
const SCENARIOS = [
  {
    id: 'liquidity-sweep',
    title: 'Liquidity Sweep & Reclaim',
    skill: 'Liquidity & Reversals',
    lesson: 'Week 3 · 6.1 Reversal Strategy & Week 4 · 7.1 Global Sessions',
    trend: 'up',
    best: 'buy',
    decide: 52,
    end: 68,
    size: 2.1,
    base: 4120,
    path: [[-120, -2], [-60, 1], [-25, 0], [0, 2], [10, -2], [20, 1.5], [26, -4], [29, -10], [33, -2], [38, 7], [44, 15], [48, 11.5], [52, 14], [58, 26], [64, 36], [68, 43]],
    clamp: [{ from: 0, to: 20, low: -5.5, high: 5.5 }, { from: 51, to: 68, low: 4 }],
    exact: { 13: { l: -4.8 }, 27: { l: -2.8 }, 29: { l: -11.5, c: -9.5 }, 40: { l: 4.5 } },
    structureLines: [
      [{ bar: 13, side: 'low' }, { bar: 27, side: 'low' }, { bar: 40, side: 'low' }]
    ],
    clues: [
      { bar: 16, at: 'low', text: 'The shaded Session Range defined clear early boundaries where breakout stop-losses gather.' },
      { bar: 29, at: 'low', text: 'Price spiked [below the range floor|above the range ceiling], triggered those stops, then closed back inside — a classic liquidity sweep.' },
      { bar: 40, at: 'low', text: '[Higher lows|Lower highs] formed after the sweep and price held above the 50 EMA, confirming [buyers|sellers] took control.' }
    ],
    feedback: {
      buy: {
        title: 'You bought the sweep and reclaim.',
        body: 'The dip under the Session Range hunted stops rather than starting a real downtrend. Once price reclaimed structure, trapped [sellers|buyers] fuelled the move — your trade made {pips} pips without coming close to your 150-pip stop.'
      },
      sell: {
        title: 'You sold straight into the trap.',
        body: 'That spike below the Session Range was engineered to trigger sell stops. Selling into it put you on the wrong side of the reversal — price hit your stop after {bars} bars ({pips} pips).'
      },
      wait: {
        title: 'The setup was real — patience cost you here.',
        body: 'Waiting for confirmation is a great habit, and here the reclaim plus rising structure was the confirmation. The [buy|sell] from this candle ran {bestPips} pips in your favour.'
      }
    }
  },

  {
    id: 'bos-continuation',
    title: 'Break of Structure Continuation',
    skill: 'Market Structure (BOS)',
    lesson: 'Week 3 · 5.4 Market Structure & 6.2 Continuation Strategy',
    trend: 'up',
    best: 'buy',
    decide: 48,
    end: 66,
    size: 2.2,
    base: 4185,
    path: [[-120, -24], [-70, -12], [-25, -2], [0, 0], [8, 6], [14, 2], [20, 11], [27, 6], [34, 17], [40, 12], [44, 15], [48, 14], [54, 24], [60, 33], [66, 42]],
    clamp: [{ from: 0, to: 20, low: -6, high: 7 }, { from: 49, to: 66, low: 2 }],
    exact: { 8: { l: -2.5 }, 20: { l: 2.0 }, 34: { l: 9.5 }, 44: { h: 18.0, c: 16.0 } },
    structureLines: [
      [{ bar: 8, side: 'low' }, { bar: 20, side: 'low' }, { bar: 34, side: 'low' }]
    ],
    levels: [
      { bar: 44, side: 'high', label: 'BOS level' }
    ],
    clues: [
      { bar: 20, at: 'low', text: 'Three higher swing lows in a row — [uptrend|downtrend] structure is intact.' },
      { bar: 44, at: 'high', text: 'That last swing high is the line in the sand: breaking it confirms a Break of Structure (BOS).' },
      { bar: 48, at: 'low', text: 'The pullback held well above the 50 EMA and above the prior structure low — momentum is with the trend.' }
    ],
    feedback: {
      buy: {
        title: 'Trend alignment pays.',
        body: 'Higher lows plus a pullback above a rising 50 EMA put the odds on your side. Structure broke higher right after your entry — {pips} pips gained, stop untouched.'
      },
      sell: {
        title: 'You shorted a healthy uptrend.',
        body: 'A small pullback inside an uptrend is not a reversal. Price respected its higher lows, reclaimed momentum and stopped you out after {bars} bars ({pips} pips).'
      },
      wait: {
        title: 'Good discipline, missed momentum.',
        body: 'Waiting has its place, but nothing here warned against the trend. Higher lows and a held pullback gave a clean entry that went on to make {bestPips} pips.'
      }
    }
  },

  {
    id: 'ema-pullback',
    title: 'Pullback to the 50 EMA',
    skill: '50 EMA Dynamics',
    lesson: 'Week 3 · 5.1 Moving Averages (50 & 200 EMA)',
    trend: 'up',
    best: 'buy',
    decide: 50,
    end: 68,
    size: 1.9,
    base: 4098,
    path: [[-120, -16], [-60, -8], [-20, -2], [0, 0], [10, 3], [20, 10], [28, 24], [34, 30], [40, 25], [45, 21], [50, 22.5], [58, 35], [64, 45], [68, 54]],
    clamp: [{ from: 0, to: 20, low: -6, high: 11 }, { from: 46, to: 68, low: 17 }],
    exact: { 10: { l: -1.5 }, 20: { l: 8.5 }, 34: { h: 33.5 }, 45: { l: 19.2, c: 21.0 }, 50: { l: 20.2, c: 22.4 } },
    structureLines: [
      [{ bar: 10, side: 'low' }, { bar: 20, side: 'low' }, { bar: 45, side: 'low' }]
    ],
    clues: [
      { bar: 28, at: 'high', text: 'An impulsive push off the Session Range pulled price and the 50 EMA clearly upward.' },
      { bar: 45, at: 'low', text: 'The pullback slowed down right into the rising 50 EMA instead of crashing through it.' },
      { bar: 50, at: 'low', text: 'Candle closes are holding above the average — trend [support|resistance] is doing its job.' }
    ],
    feedback: {
      buy: {
        title: 'You bought value in an uptrend.',
        body: 'Buying a pullback to a rising 50 EMA gives you a logical place for your stop and the whole trend behind you. This bounce delivered {pips} pips cleanly.'
      },
      sell: {
        title: 'You fought the 50 EMA.',
        body: 'The 50 EMA acted as dynamic [support|resistance] exactly as it has all session. Shorting into it meant betting against the prevailing trend — your stop went after {bars} bars ({pips} pips).'
      },
      wait: {
        title: 'You watched a textbook bounce leave.',
        body: 'Price tapped the rising 50 EMA and held. Waiting for an even deeper discount never came — the continuation move gained {bestPips} pips.'
      }
    }
  },

  {
    id: 'choch-reversal',
    title: 'Change of Character Reversal',
    skill: 'CHOCH Reversal',
    lesson: 'Week 3 · 5.4 Market Structure (CHOCH)',
    trend: 'up',
    best: 'buy',
    decide: 50,
    end: 68,
    size: 2.0,
    base: 4210,
    path: [[-120, 38], [-70, 32], [-20, 22], [0, 20], [7, 13], [12, 4], [17, -8], [23, 8.5], [30, 2.5], [37, 17], [43, 11], [50, 15], [58, 28], [64, 37], [68, 45]],
    clamp: [{ from: 51, to: 68, low: 2 }],
    exact: { 13: { h: 6.2 }, 17: { l: -10.5, c: -8.0 }, 30: { l: 1.8, c: 3.2 }, 43: { l: 9.2, c: 11.5 }, 50: { l: 12.8, c: 15.0 } },
    structureLines: [
      [{ bar: 17, side: 'low' }, { bar: 30, side: 'low' }, { bar: 43, side: 'low' }]
    ],
    levels: [
      { bar: 13, side: 'high', label: 'CHOCH level' }
    ],
    clues: [
      { bar: 17, at: 'low', text: 'Price made a final low here before a Change of Character (CHOCH) broke the prior swing structure.' },
      { bar: 30, at: 'low', text: 'The pullback held above the old low — the first Higher Low of a brand-new [uptrend|downtrend].' },
      { bar: 50, at: 'low', text: 'Price broke the old swing high (dashed level), reclaimed the 50 EMA and built three ascending lows.' }
    ],
    feedback: {
      buy: {
        title: 'You caught the new trend early.',
        body: 'Once CHOCH broke the old pattern and higher lows held, the old [downtrend|uptrend] was history. Your [buy|sell] rode the fresh leg for {pips} pips.'
      },
      sell: {
        title: 'You traded the old trend that already broke.',
        body: 'Yes, the chart started with a drop — but CHOCH at bar 23 and three higher lows since then flipped control. Selling the new [uptrend|downtrend] cost you {pips} pips in {bars} bars.'
      },
      wait: {
        title: 'Confirmation was already on the screen.',
        body: 'CHOCH plus three rising swing lows and price above the 50 EMA is strong early confirmation. The [buy|sell] here made {bestPips} pips.'
      }
    }
  },

  {
    id: 'range-avoid',
    title: 'Sideways Range — No Edge',
    skill: 'Range Recognition',
    lesson: 'Week 2 · 4.1 Market Trends (Ranging Environments)',
    trend: 'none',
    best: 'wait',
    decide: 50,
    end: 70,
    size: 1.9,
    base: 4065,
    path: [[-120, 0], [-60, 1], [-20, -1], [0, 1], [6, -3], [12, 3], [20, -1], [26, 3.5], [32, -3.5], [38, 2.5], [44, -2.5], [50, 2], [55, -8], [58, -20], [62, 3], [66, 19], [70, 14]],
    clamp: [{ from: 0, to: 53, low: -5.8, high: 5.8 }, { from: 55, to: 60, low: -25, high: -12 }, { from: 64, to: 70, low: 19, high: 26 }],
    exact: { 50: { o: 1.2, h: 3.2, l: 0.4, c: 2.0 }, 57: { o: -12, h: -10, l: -24, c: -20 }, 66: { o: 15, h: 25, l: 13, c: 22 } },
    structureLines: [],
    levels: [
      { bar: 12, side: 'high', label: 'Range top' },
      { bar: 32, side: 'low', label: 'Range floor' }
    ],
    clues: [
      { bar: 12, at: 'high', text: 'Every push toward the top of the Session Range was sold back down — no breakout has held.' },
      { bar: 38, at: 'low', text: 'The 50 EMA is flat and price keeps crossing above and below it. Flat average = no trend.' },
      { bar: 50, at: 'low', text: 'Your entry sits near the middle of the box, where both [buy and sell stops|sell and buy stops] are within normal noise.' }
    ],
    feedback: {
      buy: {
        title: 'You bought chop in the middle of a box.',
        body: 'There was no trend direction to trade. Price whipsawed through the flat 50 EMA and took your 150-pip stop after {bars} bars ({pips} pips). Sitting out was the winning position.'
      },
      sell: {
        title: 'You sold chop in the middle of a box.',
        body: 'A ranging market punishes breakout guesses in both directions. Price snapped back and hit your stop after {bars} bars ({pips} pips). Waiting kept your capital safe.'
      },
      wait: {
        title: 'Sitting out was the correct trade.',
        body: 'We checked both directions from this exact candle: a [buy and a sell|sell and a buy] would BOTH have been stopped out as the range whipsawed. No trade is sometimes the best trade.'
      }
    }
  },

  {
    id: 'unclosed-breakout',
    title: 'Unconfirmed Spike at Resistance',
    skill: 'Level Validation',
    lesson: 'Week 1 · 2.2 Level Validation',
    trend: 'up',
    best: 'wait',
    decide: 50,
    end: 68,
    size: 1.8,
    base: 4142,
    path: [[-120, -14], [-60, -8], [-20, -1], [0, 0], [10, 4], [20, 9], [28, 15], [34, 12], [40, 19], [44, 16], [48, 19], [50, 23.6], [55, 14], [57, 9], [62, 23], [64, 39], [68, 43]],
    clamp: [{ from: 0, to: 49, low: -6, high: 21.2 }, { from: 53, to: 59, low: 5, high: 16 }, { from: 62, to: 68, low: 24, high: 46 }],
    exact: {
      10: { l: -1.2 },
      26: { l: 8.2 },
      40: { l: 16.2 },
      44: { h: 20.8 },
      50: { o: 18.0, h: 25.2, l: 16.8, c: 23.6 },
      56: { o: 11.0, h: 13.0, l: 6.0, c: 8.0 },
      63: { o: 27.0, h: 42.0, l: 25.0, c: 39.0 }
    },
    structureLines: [
      [{ bar: 10, side: 'low' }, { bar: 26, side: 'low' }, { bar: 40, side: 'low' }]
    ],
    levels: [
      { bar: 44, side: 'high', label: 'Resistance' }
    ],
    clues: [
      { bar: 44, at: 'high', text: 'Prior highs created a clear resistance shelf. Real breakouts need a convincing close and follow-through, not just a wick.' },
      { bar: 50, at: 'high', text: 'Price stretched into a long upper wick right at that level — chasing here puts your entry far above real structure.' },
      { bar: 50, at: 'low', text: 'With a 150-pip stop, normal volatility around an unproven breakout can knock you out before direction is decided.' }
    ],
    feedback: {
      buy: {
        title: 'You chased an unproven breakout.',
        body: 'That spike above resistance had no confirmation close or retest behind it. Price snapped back through your entry and hit your stop after {bars} bars ({pips} pips).'
      },
      sell: {
        title: 'Counter-trading a spike is just as blind.',
        body: 'Shorting purely because price looked high is still guessing without confirmation — the retest squeeze tagged your stop after {bars} bars ({pips} pips). Patience beat both sides here.'
      },
      wait: {
        title: 'Waiting saved you from a fake-out.',
        body: 'Chasing [buys|sells] at this candle got stopped out first, and the blind opposite trade got caught on the whipsaw too. Waiting for a real close and retest kept you out of both traps.'
      }
    }
  },

  {
    id: 'counter-trend-trap',
    title: 'Counter-Trend Bounce Into the 50 EMA',
    skill: 'Trend vs Pullback',
    lesson: 'Week 3 · 5.1 Moving Averages & 6.3 Risk Rules',
    trend: 'down',
    best: 'sell',
    decide: 50,
    end: 68,
    size: 1.9,
    base: 4235,
    path: [[-120, 30], [-60, 24], [-20, 12], [0, 6], [10, -6], [20, -22], [26, -27], [32, -18], [38, -12], [44, -15], [50, -13.5], [56, -26], [62, -38], [68, -48]],
    clamp: [{ from: 0, to: 20, low: -10, high: 8 }, { from: 51, to: 68, low: -55, high: -8 }],
    exact: { 10: { h: -4.0 }, 26: { l: -30.0, c: -26.0 }, 38: { h: -11.5 }, 50: { o: -14.2, h: -11.8, l: -15.5, c: -13.5 } },
    structureLines: [
      [{ bar: 10, side: 'high' }, { bar: 38, side: 'high' }]
    ],
    levels: [],
    clues: [
      { bar: 10, at: 'high', text: 'Lower swing highs and a steep drop — this chart is in a clear [downtrend|uptrend] overall.' },
      { bar: 38, at: 'high', text: 'Bounces keep dying below or right at the falling 50 EMA.' },
      { bar: 50, at: 'high', text: 'This bounce is a pullback inside the [downtrend|uptrend], not a reversal. Trade with the trend, not against it.' }
    ],
    feedback: {
      sell: {
        title: 'You sold the bounce with the trend.',
        body: 'Strong [downtrends|uptrends] lure people into buying every bounce. Selling into 50 EMA resistance kept you aligned with structure — {pips} pips gained.'
      },
      buy: {
        title: 'You bought a counter-trend bounce.',
        body: 'A bounce inside a [downtrend|uptrend] feels exciting, but lower highs were still firmly in control. Price rejected the 50 EMA and hit your stop after {bars} bars ({pips} pips).'
      },
      wait: {
        title: 'You let trend confirmation pass by.',
        body: 'Lower highs plus a clean rejection at the falling 50 EMA favoured [sellers|buyers]. The [sell|buy] from this candle delivered {bestPips} pips.'
      }
    }
  },

  {
    id: 'climax-exhaustion',
    title: 'Overextended Climax — Right Trend, Wrong Price',
    skill: 'Risk & Entry Location',
    lesson: 'Week 3 · 6.3 Risk Rules & Week 4 · 8.1 Discipline Mastery',
    trend: 'up',
    best: 'wait',
    decide: 50,
    end: 70,
    size: 1.8,
    base: 4176,
    path: [[-120, -28], [-60, -14], [-20, -2], [0, 0], [10, 5], [20, 12], [30, 21], [38, 30], [44, 39], [50, 49], [54, 32], [56, 18], [60, 34], [64, 58], [70, 74]],
    clamp: [{ from: 0, to: 48, low: -4, high: 46 }, { from: 53, to: 58, low: 14, high: 34 }, { from: 62, to: 70, low: 45, high: 80 }],
    exact: {
      10: { l: 2.0 },
      24: { l: 12.5 },
      38: { l: 27.5 },
      50: { o: 42.0, h: 51.0, l: 40.5, c: 49.0 },
      56: { o: 22.0, h: 25.0, l: 14.0, c: 19.0 },
      65: { o: 60.0, h: 70.0, l: 57.0, c: 67.0 }
    },
    structureLines: [
      [{ bar: 10, side: 'low' }, { bar: 24, side: 'low' }, { bar: 38, side: 'low' }]
    ],
    clues: [
      { bar: 24, at: 'low', text: 'The overall trend really is [up|down] — higher lows and price well above the 50 EMA.' },
      { bar: 44, at: 'high', text: 'But look how far price has stretched away from the 50 EMA in just a few candles — that is a vertical climax, not a calm entry.' },
      { bar: 50, at: 'low', text: 'A normal pullback back toward the average is larger than a 150-pip stop. Right trend, terrible entry price.' }
    ],
    feedback: {
      buy: {
        title: 'You chased an overextended candle.',
        body: 'The trend is [up|down], but you bought 250+ pips above the 50 EMA. A routine pullback to mean-revert ran straight through your stop after {bars} bars ({pips} pips). Direction alone is not enough — entry price matters.'
      },
      sell: {
        title: 'You faded strength that still had legs.',
        body: 'Shorting a vertical move without reversal structure is dangerous too — after shaking out the [buyers|sellers], price squeezed to new highs and stopped you out ({pips} pips in {bars} bars).'
      },
      wait: {
        title: 'Right call — location beats direction.',
        body: 'Trend was [up|down], yet BOTH a chase-[buy|sell] and a fade-[sell|buy] from this exact candle hit their 150-pip stops. Waiting for a pullback to structure was the professional move.'
      }
    }
  }
]

// 3 unmirrored seeds + 3 mirrored seeds per template -> 48 deterministic round variants.
const VARIANT_OFFSETS = [
  { seed: 101, baseShift: 0 },
  { seed: 733, baseShift: -6 },
  { seed: 1591, baseShift: 7 },
  { seed: 2087, baseShift: 3 },
  { seed: 3301, baseShift: -4 },
  { seed: 4423, baseShift: 5 }
]

function buildVariant(template, variantIndex) {
  const v = VARIANT_OFFSETS[variantIndex % VARIANT_OFFSETS.length]
  const mirror = variantIndex >= 3
  const seed = v.seed + template.id.length * 97 + (mirror ? 5003 : 0)
  const base = template.base + v.baseShift
  const { candles, ema, rangeBox } = buildMarketData({
    seed,
    base,
    tf: 15,
    size: template.size,
    mirror,
    path: template.path,
    clamp: template.clamp,
    exact: template.exact
  })

  const structureLines = template.structureLines.map((line) =>
    line.map((p) => ({
      bar: p.bar,
      side: mirror ? flipSideName(p.side) : p.side
    }))
  )

  const clues = template.clues.map((c) => ({
    bar: c.bar,
    at: mirror ? (c.at === 'low' ? 'high' : 'low') : c.at,
    text: fmtTokens(c.text, !mirror)
  }))

  const levels = (template.levels || []).map((l) => ({
    bar: l.bar,
    side: mirror ? flipSideName(l.side) : l.side,
    label: l.label
  }))

  const feedback = {}
  for (const move of ['buy', 'sell', 'wait']) {
    const origMove = mirror ? flipSide(move) : move
    const raw = template.feedback[origMove]
    feedback[move] = {
      title: fmtTokens(raw.title, !mirror),
      body: fmtTokens(raw.body, !mirror)
    }
  }

  return {
    id: `${template.id}-${mirror ? 'm' : 'n'}${(variantIndex % 3) + 1}`,
    templateId: template.id,
    title: template.title,
    skill: template.skill,
    lesson: template.lesson,
    pairLabel: 'XAU/USD · M15',
    trend: mirror ? flipTrend(template.trend) : template.trend,
    best: mirror ? flipSide(template.best) : template.best,
    decide: template.decide,
    end: template.end,
    stopOffset: STOP_OFFSET,
    pipSize: PIP_SIZE,
    lotSize: 0.1,
    lossPerStopUsd: 150,
    structureLines,
    levels,
    clues,
    feedback,
    seed,
    basePrice: base,
    market: { candles, ema, rangeBox }
  }
}

const ALL_ROUNDS = SCENARIOS.flatMap((s) => [0, 1, 2, 3, 4, 5].map((i) => buildVariant(s, i)))
export const ROUNDS_BY_ID = new Map(ALL_ROUNDS.map((r) => [r.id, r]))
export const ALL_ROUND_IDS = ALL_ROUNDS.map((r) => r.id)

export function getRoundById(id) {
  return ROUNDS_BY_ID.get(id) || null
}

export function simulateRoundTrade(round, move) {
  return simulateTrade(round.market.candles, round.decide, round.end, move, round.stopOffset, round.pipSize)
}

export function formatRoundFeedback(round, move) {
  const userSim = simulateRoundTrade(round, move)
  const bestSim = simulateRoundTrade(round, round.best)
  const tpl = round.feedback[move] || round.feedback.wait
  const fill = (s) => String(s)
    .replaceAll('{pips}', String(userSim.pips))
    .replaceAll('{bars}', String(userSim.bars))
    .replaceAll('{bestPips}', String(bestSim.pips))

  return {
    title: fill(tpl.title),
    body: fill(tpl.body),
    userSim,
    bestSim,
    trendOk: null
  }
}

export function gradeAnswer(round, trendPick, movePick) {
  const sim = simulateRoundTrade(round, movePick)
  return {
    round: round.id,
    templateId: round.templateId,
    skill: round.skill,
    lesson: round.lesson,
    trend: trendPick,
    move: movePick,
    trendOk: trendPick === round.trend,
    moveOk: movePick === round.best,
    stopped: sim.stopped,
    pips: sim.pips
  }
}

export function pickRoundIds(random = Math.random, seenIds = []) {
  const seen = new Set(seenIds)
  const templates = SCENARIOS
  const waitTemplates = templates.filter((t) => t.best === 'wait')
  const tradeTemplates = templates.filter((t) => t.best !== 'wait')

  const shuffle = (arr) => {
    const a = [...arr]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }

  const waitCount = 1 + Math.floor(random() * 2) // 1 or 2 "wait" setups out of 4
  const chosenTemplates = [
    ...shuffle(waitTemplates).slice(0, waitCount),
    ...shuffle(tradeTemplates).slice(0, 4 - waitCount)
  ]

  let chosen = chosenTemplates.map((t) => {
    const variants = ALL_ROUNDS.filter((r) => r.templateId === t.id)
    const fresh = variants.filter((r) => !seen.has(r.id))
    const pool = fresh.length ? fresh : variants
    return pool[Math.floor(random() * pool.length)].id
  })

  // Ensure the set is never all one market direction (mix up/down or include range).
  const trends = chosen.map((id) => getRoundById(id).trend)
  if (trends.every((t) => t === 'up') || trends.every((t) => t === 'down')) {
    const swapIdx = chosen.findIndex((id) => getRoundById(id).trend !== 'none')
    if (swapIdx !== -1) {
      const r = getRoundById(chosen[swapIdx])
      const siblings = ALL_ROUNDS.filter((s) => s.templateId === r.templateId && s.trend !== r.trend)
      chosen[swapIdx] = siblings[Math.floor(random() * siblings.length)].id
    }
  }

  return shuffle(chosen)
}
