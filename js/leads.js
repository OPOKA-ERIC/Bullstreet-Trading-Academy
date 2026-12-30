import { supabase } from './supabase-client.js'
import { requireTutor } from './app-utils.js'
import { buildDirectWhatsAppUrl } from './prospect-config.js'

const STATUS_VALUES = ['new', 'contacted', 'enrolled', 'archived']

const READINESS_META = {
  now: { label: 'Hot · Now', color: '#22c55e', bg: 'rgba(34,197,94,.14)' },
  week: { label: 'Warm · 2 weeks', color: '#d4af37', bg: 'rgba(212,175,55,.14)' },
  month: { label: 'This month', color: '#38bdf8', bg: 'rgba(56,189,248,.12)' },
  indecisive: { label: 'Exploring', color: '#94a3b8', bg: 'rgba(148,163,184,.12)' }
}

const EXP_LABELS = {
  beginner: 'New to trading',
  intermediate: 'Some live experience',
  advanced: 'Experienced trader'
}

let allLeads = []

function el(tag, css, text) {
  const node = document.createElement(tag)
  if (css) node.style.cssText = css
  if (text !== undefined && text !== null) node.textContent = String(text)
  return node
}

function pill(text, color, bg) {
  const p = el('span', `padding:4px 10px;border-radius:99px;font-size:12px;font-weight:700;color:${color};background:${bg};white-space:nowrap`, text)
  return p
}

function showAlert(message) {
  const box = document.getElementById('leads-alert')
  box.textContent = message
  box.style.display = message ? 'block' : 'none'
}

function isMissingTableError(err) {
  const code = String(err?.code || '')
  const msg = String(err?.message || '')
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache') || err?.status === 404
}

function buildGreeting(lead) {
  const firstName = String(lead.name || 'there').trim().split(/\s+/)[0] || 'there'
  const pref = lead.contact_pref === 'call'
    ? 'Would you like a quick WhatsApp call to walk through your results?'
    : 'Here is how our 4-week Retail track fixes the exact traps you hit — what questions do you have?'
  return `Hi ${firstName}, this is the Bullstreet Academy team. Thanks for taking our Live Chart Challenge! You scored ${lead.score}/${lead.max_score || 8}. ${pref} Packages start at $170, and our 4 Weeks Package with live coaching is $249.`
}

function renderLeads() {
  const list = document.getElementById('leads-list')
  const empty = document.getElementById('leads-empty')
  const count = document.getElementById('leads-count')
  list.textContent = ''

  const q = document.getElementById('lead-search').value.trim().toLowerCase()
  const statusFilter = document.getElementById('lead-status-filter').value

  const filtered = allLeads.filter((lead) => {
    if (statusFilter !== 'all' && lead.status !== statusFilter) return false
    if (!q) return true
    return (
      String(lead.name || '').toLowerCase().includes(q) ||
      String(lead.email || '').toLowerCase().includes(q) ||
      String(lead.phone || '').toLowerCase().includes(q)
    )
  })

  count.textContent = `Showing ${filtered.length} of ${allLeads.length} leads`
  empty.style.display = filtered.length ? 'none' : 'block'

  for (const lead of filtered) {
    const card = el('div', 'padding:18px;background:#0f1720;border:1px solid rgba(255,255,255,.08);border-radius:12px')

    // Header row
    const top = el('div', 'display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap')
    const left = el('div')
    const nameRow = el('div', 'display:flex;align-items:center;gap:8px;flex-wrap:wrap')
    nameRow.appendChild(el('span', 'color:#e2e8f0;font-size:17px;font-weight:700', lead.name || 'Unnamed'))
    nameRow.appendChild(pill(`Score ${lead.score}/${lead.max_score || 8}`, lead.score >= 6 ? '#22c55e' : lead.score >= 4 ? '#d4af37' : '#f87171', 'rgba(255,255,255,.06)'))

    const rm = READINESS_META[lead.readiness] || READINESS_META.indecisive
    nameRow.appendChild(pill(rm.label, rm.color, rm.bg))

    const statusColor = lead.status === 'enrolled' ? '#22c55e' : lead.status === 'contacted' ? '#38bdf8' : lead.status === 'archived' ? '#64748b' : '#d4af37'
    nameRow.appendChild(pill(String(lead.status || 'new').toUpperCase(), statusColor, 'rgba(255,255,255,.05)'))

    left.appendChild(nameRow)
    left.appendChild(el('div', 'color:#94a3b8;font-size:13px;margin-top:4px', `${lead.email || ''}  •  ${lead.created_at ? new Date(lead.created_at).toLocaleString() : ''}`))
    top.appendChild(left)

    // Status changer
    const statusWrap = el('div', 'display:flex;align-items:center;gap:8px')
    statusWrap.appendChild(el('span', 'color:#94a3b8;font-size:12px', 'Status'))
    const sel = document.createElement('select')
    sel.style.cssText = 'padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:#0b131a;color:#e2e8f0;font-size:13px'
    STATUS_VALUES.forEach((s) => {
      const o = document.createElement('option')
      o.value = s
      o.textContent = s.charAt(0).toUpperCase() + s.slice(1)
      sel.appendChild(o)
    })
    sel.value = STATUS_VALUES.includes(lead.status) ? lead.status : 'new'
    sel.addEventListener('change', async () => {
      const nextStatus = sel.value
      sel.disabled = true
      const { error } = await supabase
        .from('prospect_leads')
        .update({ status: nextStatus })
        .eq('id', lead.id)
      sel.disabled = false
      if (error) {
        sel.value = lead.status || 'new'
        showAlert(`Could not update status: ${error.message}`)
        return
      }
      lead.status = nextStatus
      showAlert('')
      renderLeads()
    })
    statusWrap.appendChild(sel)
    top.appendChild(statusWrap)
    card.appendChild(top)

    // Details grid
    const meta = el('div', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px 16px;margin-top:14px;font-size:13px;color:#cbd5e1')
    const items = [
      ['WhatsApp', `+${String(lead.phone || '')}`],
      ['Experience', EXP_LABELS[lead.experience] || 'Not answered'],
      ['Preferred contact', `${lead.contact_pref === 'call' ? 'WhatsApp call' : 'WhatsApp text'} (${lead.best_time || 'Any time'})`],
      ['Trades on own analysis', lead.trades_alone === true ? 'Yes' : lead.trades_alone === false ? 'No' : '—'],
      ['Stops hit', `${lead.stops_hit ?? 0} of 4`]
    ]
    items.forEach(([k, v]) => {
      const cell = el('div')
      cell.appendChild(el('span', 'color:#7f8ba3', `${k}: `))
      cell.appendChild(el('span', 'color:#e2e8f0;font-weight:600', v))
      meta.appendChild(cell)
    })
    card.appendChild(meta)

    // Expandable chart answers
    if (Array.isArray(lead.picks) && lead.picks.length) {
      const det = document.createElement('details')
      det.style.cssText = 'margin-top:12px;background:#0b131a;border-radius:8px;padding:9px 12px'
      const sum = document.createElement('summary')
      sum.style.cssText = 'cursor:pointer;color:#38bdf8;font-size:13px;font-weight:600'
      sum.textContent = `View ${lead.picks.length}-chart answers`
      det.appendChild(sum)

      lead.picks.forEach((p, idx) => {
        const line = el('div', 'margin-top:8px;font-size:13px;color:#cbd5e1')
        const moveTxt = p.move === 'buy' ? 'Buy' : p.move === 'sell' ? 'Sell' : 'Wait'
        const trendTxt = p.trend === 'up' ? 'Uptrend' : p.trend === 'down' ? 'Downtrend' : 'No trend'
        line.textContent = `${idx + 1}. ${p.skill || 'Chart'} — Trend: ${trendTxt} ${p.trendOk ? '(correct)' : '(missed)'} | Move: ${moveTxt} ${p.moveOk ? '(best call)' : '(not best)'}${p.stopped ? ' [STOPPED OUT]' : ''}`
        det.appendChild(line)
      })
      card.appendChild(det)
    }

    // Action buttons
    const actions = el('div', 'display:flex;flex-wrap:wrap;gap:10px;margin-top:14px')

    const digits = String(lead.phone || '').replace(/\D/g, '')
    if (digits.length >= 7) {
      const wa = document.createElement('a')
      wa.className = 'btn btn-primary btn-sm'
      wa.href = buildDirectWhatsAppUrl(digits, buildGreeting(lead))
      wa.target = '_blank'
      wa.rel = 'noopener'
      wa.textContent = 'WhatsApp Lead'
      actions.appendChild(wa)
    }

    const cleanEmail = String(lead.email || '').replace(/[^a-zA-Z0-9@._+-]/g, '')
    if (cleanEmail.includes('@')) {
      const em = document.createElement('a')
      em.className = 'btn btn-ghost btn-sm'
      em.href = `mailto:${cleanEmail}?subject=${encodeURIComponent('Your Bullstreet Chart Challenge Results')}`
      em.textContent = 'Email Lead'
      actions.appendChild(em)
    }

    card.appendChild(actions)
    list.appendChild(card)
  }
}

async function loadLeads() {
  const loading = document.getElementById('leads-loading')
  loading.style.display = 'block'
  loading.textContent = 'Loading leads...'
  showAlert('')

  const { data, error } = await supabase
    .from('prospect_leads')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500)

  loading.style.display = 'none'

  if (error) {
    allLeads = []
    renderLeads()
    if (isMissingTableError(error)) {
      showAlert('The prospect_leads table is not live in Supabase yet.\nOpen Supabase Dashboard -> SQL Editor and paste the contents of supabase/migrations/0005_prospect_leads.sql, then click Refresh.')
    } else {
      showAlert(`Could not load leads: ${error.message || 'Unknown error'}. Check your connection and that you are logged in as a tutor or admin.`)
    }
    return
  }

  allLeads = Array.isArray(data) ? data : []
  renderLeads()
}

document.addEventListener('DOMContentLoaded', async () => {
  const session = await requireTutor()
  if (!session) return

  window.BSALeadsRefresh = loadLeads

  document.getElementById('lead-search').addEventListener('input', renderLeads)
  document.getElementById('lead-status-filter').addEventListener('change', renderLeads)
  document.getElementById('leads-refresh').addEventListener('click', loadLeads)

  await loadLeads()
})
