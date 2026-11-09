import { supabase } from './supabase-client.js'
import { requireAuth } from './app-utils.js'

const RULES = [
  'Moved my stop',
  'Overtraded past my cap',
  'Revenge trade',
  'FOMO entry',
  'Broke position sizing',
  'No pre-trade routine',
  'Traded without a setup',
  'Other'
]

let myVotes = new Set()

function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return s + 's ago'
  if (s < 3600) return Math.floor(s / 60) + 'm ago'
  if (s < 86400) return Math.floor(s / 3600) + 'h ago'
  return Math.floor(s / 86400) + 'd ago'
}

async function loadVotes(logIds) {
  const { data } = await supabase
    .from('relapse_votes')
    .select('log_id,user_id')
    .in('log_id', logIds)
  const counts = {}
  myVotes = new Set()
  ;(data || []).forEach(v => {
    counts[v.log_id] = (counts[v.log_id] || 0) + 1
  })
  return counts
}

async function loadFeed() {
  const feed = document.getElementById('feed')
  const empty = document.getElementById('feed-empty')
  if (!feed) return

  const { data: logs, error } = await supabase
    .from('relapse_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) {
    if (empty) {
      empty.style.display = ''
      empty.textContent = 'Could not load the Relapse Log: ' + error.message
    }
    return
  }

  feed.innerHTML = ''
  if (!logs?.length) {
    if (empty) {
      empty.style.display = ''
      empty.textContent = 'No relapses logged yet. Be the first to be honest.'
    }
    return
  }
  if (empty) empty.style.display = 'none'

  const counts = await loadVotes(logs.map(l => l.id))
  const { data: { user } } = await supabase.auth.getUser()

  for (const log of logs) {
    const card = document.createElement('div')
    card.style.cssText = 'padding:16px;background:#0f1720;border:1px solid rgba(255,255,255,.08);border-radius:12px'

    const head = document.createElement('div')
    head.style.cssText = 'display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center'
    const who = document.createElement('div')
    who.style.color = '#e2e8f0'
    who.style.fontWeight = '700'
    who.textContent = log.author_name
    const when = document.createElement('div')
    when.style.color = '#64748b'
    when.style.fontSize = '13px'
    when.textContent = timeAgo(log.created_at)
    head.appendChild(who)
    head.appendChild(when)
    card.appendChild(head)

    const rule = document.createElement('div')
    rule.style.cssText = 'margin-top:6px;color:#f87171;font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase'
    rule.textContent = 'Broke rule: ' + log.rule_broken
    card.appendChild(rule)

    const note = document.createElement('div')
    note.style.cssText = 'color:#cbd5e1;margin-top:8px;line-height:1.6;white-space:pre-wrap'
    note.textContent = log.note
    card.appendChild(note)

    const row = document.createElement('div')
    row.style.cssText = 'margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap'

    const voteBtn = document.createElement('button')
    const voted = myVotes.has(log.id)
    const isOwn = user && log.user_id === user.id
    voteBtn.className = voted ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'
    voteBtn.textContent = (voted ? 'Honest ✓ ' : 'Honest ') + (counts[log.id] || 0)
    if (isOwn) {
      voteBtn.disabled = true
      voteBtn.title = 'You cannot upvote your own relapse'
    } else {
      voteBtn.addEventListener('click', async () => {
        voteBtn.disabled = true
        if (voted) {
          await supabase.from('relapse_votes')
            .delete()
            .eq('log_id', log.id)
            .eq('user_id', user.id)
        } else {
          const { error: vErr } = await supabase.from('relapse_votes')
            .insert({ log_id: log.id, user_id: user.id })
          if (vErr) console.error(vErr)
        }
        loadFeed()
      })
    }
    row.appendChild(voteBtn)

    if (isOwn) {
      const delBtn = document.createElement('button')
      delBtn.className = 'btn btn-ghost btn-sm'
      delBtn.textContent = 'Delete'
      delBtn.addEventListener('click', async () => {
        if (!confirm('Delete this relapse report?')) return
        await supabase.from('relapse_logs').delete().eq('id', log.id)
        loadFeed()
      })
      row.appendChild(delBtn)
    }

    card.appendChild(row)
    feed.appendChild(card)
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const session = await requireAuth()
  if (!session) return

  const ruleSel = document.getElementById('rule-select')
  if (ruleSel) {
    RULES.forEach(r => {
      const opt = document.createElement('option')
      opt.value = r
      opt.textContent = r
      ruleSel.appendChild(opt)
    })
  }

  const form = document.getElementById('relapse-form')
  const msg = document.getElementById('relapse-msg')
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const note = document.getElementById('relapse-note').value.trim()
      const rule = ruleSel?.value || 'Other'
      if (!note) return
      const btn = form.querySelector('button[type="submit"]')
      if (btn) { btn.disabled = true; btn.textContent = 'Posting...' }
      const { error } = await supabase.from('relapse_logs').insert({
        user_id: session.user.id,
        rule_broken: rule,
        note
      })
      if (error) {
        if (msg) msg.textContent = error.message
        if (btn) { btn.disabled = false; btn.textContent = 'Log Relapse' }
        return
      }
      if (msg) msg.textContent = 'Logged. Respect the honesty.'
      document.getElementById('relapse-note').value = ''
      if (btn) { btn.disabled = false; btn.textContent = 'Log Relapse' }
      loadFeed()
    })
  }

  loadFeed()
})
