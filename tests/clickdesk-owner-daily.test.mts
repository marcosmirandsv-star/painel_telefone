import assert from 'node:assert/strict'
import test from 'node:test'
import { reconciledDaily, reconciledOwnerDaily } from '../src/lib/clickdesk-official-daily.ts'

test('one incomplete analyst does not hide another analyst whose daily totals reconcile', () => {
  const period = [
    { occurred_date: '2026-11-02', assignee_name: 'João', attendances: 3, positive_reviews: 1, negative_reviews: 1 },
    { occurred_date: '2026-11-02', assignee_name: 'Maria', attendances: 4, positive_reviews: 2, negative_reviews: 0 },
  ]
  const daily = [
    { occurred_date: '2026-11-01', assignee_name: 'João', attendances: 2, positive_reviews: 1, negative_reviews: 0 },
    { occurred_date: '2026-11-02', assignee_name: 'João', attendances: 1, positive_reviews: 0, negative_reviews: 1 },
    { occurred_date: '2026-11-01', assignee_name: 'Maria', attendances: 3, positive_reviews: 2, negative_reviews: 0 },
    { occurred_date: '2026-11-02', assignee_name: 'Maria', attendances: 0, positive_reviews: 0, negative_reviews: 0 },
  ]
  assert.equal(reconciledDaily(period, daily, '2026-11-01', '2026-11-02'), null)
  assert.deepEqual(reconciledOwnerDaily(period, daily, '2026-11-01', '2026-11-02'), daily.slice(0, 2))
  assert.deepEqual(reconciledOwnerDaily(period, daily.slice(0, 3), '2026-11-01', '2026-11-02'), daily.slice(0, 2))
  assert.deepEqual(reconciledOwnerDaily(period, daily.slice(0, 1), '2026-11-01', '2026-11-02'), [])
})
