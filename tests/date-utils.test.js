import assert from 'node:assert/strict'
import test from 'node:test'

import { formatDate } from '../js/date-utils.js'

test('formatDate returns an empty string for missing or invalid values', () => {
  assert.equal(formatDate(null), '')
  assert.equal(formatDate(''), '')
  assert.equal(formatDate('not a date'), '')
})

test('formatDate formats a valid date', () => {
  const formatted = formatDate('2026-11-09T12:00:00Z')

  assert.notEqual(formatted, '')
  assert.notEqual(formatted, 'Invalid Date')
})
