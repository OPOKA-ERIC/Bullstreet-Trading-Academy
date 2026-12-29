// Prospect funnel configuration.
// Set TEAM_WHATSAPP to the academy's WhatsApp number in international digits only
// (no "+" and no leading zero), e.g. '256700000000'.
// While empty, WhatsApp buttons fall back to wa.me/?text=... so the sender's
// WhatsApp opens and lets them choose the Bullstreet chat/contact.

export const TEAM_WHATSAPP = ''

export const COUNTRIES = [
  { code: 'UG', name: 'Uganda', dial: '256' },
  { code: 'KE', name: 'Kenya', dial: '254' },
  { code: 'TZ', name: 'Tanzania', dial: '255' },
  { code: 'RW', name: 'Rwanda', dial: '250' },
  { code: 'BI', name: 'Burundi', dial: '257' },
  { code: 'GH', name: 'Ghana', dial: '233' },
  { code: 'NG', name: 'Nigeria', dial: '234' },
  { code: 'ZA', name: 'South Africa', dial: '27' },
  { code: 'GB', name: 'United Kingdom', dial: '44' },
  { code: 'US', name: 'United States / Canada', dial: '1' },
  { code: 'AE', name: 'United Arab Emirates', dial: '971' },
  { code: 'IN', name: 'India', dial: '91' }
]

export const EXPERIENCE_OPTIONS = [
  { value: 'beginner', label: 'New to trading', sub: 'Less than 1 year — still learning the foundations' },
  { value: 'intermediate', label: 'Some live experience', sub: '1–3 years — I trade, but results are inconsistent' },
  { value: 'advanced', label: 'Experienced trader', sub: '3+ years — I want institutional structure and precision' }
]

export const READINESS_OPTIONS = [
  { value: 'now', label: 'Ready to start now', sub: 'I want to enrol and begin this week' },
  { value: 'week', label: 'Within the next 2 weeks', sub: 'Ready soon — confirming schedule and payment' },
  { value: 'month', label: 'Within the next month', sub: 'Interested — planning my budget and timing' },
  { value: 'indecisive', label: 'Just exploring for now', sub: 'Not sure yet — I want details and guidance first' }
]

export const CONTACT_PREF_OPTIONS = [
  { value: 'text', label: 'WhatsApp text message', sub: 'Send me the details, packages and fees on WhatsApp' },
  { value: 'call', label: 'WhatsApp call', sub: 'Call me on WhatsApp so we can walk through it live' }
]

export const BEST_TIME_OPTIONS = [
  { value: 'any', label: 'Any time works' },
  { value: 'morning', label: 'Morning (9am-12pm)' },
  { value: 'afternoon', label: 'Afternoon (12pm-5pm)' },
  { value: 'evening', label: 'Evening (6pm-9pm)' }
]

export function normalizePhone(raw, countryCode) {
  const country = COUNTRIES.find((c) => c.code === countryCode) || COUNTRIES[0]
  const trimmed = String(raw || '').trim()
  let d = trimmed.replace(/\D/g, '')

  if (d.startsWith('00')) d = d.slice(2)

  if (trimmed.startsWith('+') && d.length >= 8) {
    // Explicit international format: keep as given
  } else if (d.startsWith(country.dial) && d.length >= country.dial.length + 7) {
    // Already includes the country dial code
  } else {
    d = d.replace(/^0+/, '')
    d = country.dial + d
  }

  const valid = d.length >= 9 && d.length <= 15
  return { phone: d, phoneCountry: country.code, valid }
}

export function buildTeamWhatsAppUrl(message) {
  const digits = String(TEAM_WHATSAPP || '').replace(/\D/g, '')
  const base = digits.length >= 7 ? `https://wa.me/${digits}` : 'https://wa.me/'
  return `${base}?text=${encodeURIComponent(message)}`
}

export function buildDirectWhatsAppUrl(digitsOnly, message) {
  const digits = String(digitsOnly || '').replace(/\D/g, '')
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}
