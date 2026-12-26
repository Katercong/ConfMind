import test from 'node:test'
import assert from 'node:assert/strict'
import {
  filterSessionsByTrack,
  formatAttendeeStatus,
  normalizeCheckinCode,
} from '../src/utils/logic.js'

test('normalizeCheckinCode trims, uppercases and removes spaces', () => {
  assert.equal(normalizeCheckinCode('  cf-100 002 '), 'CF-100002')
  assert.equal(normalizeCheckinCode(''), '')
})

test('filterSessionsByTrack returns all or matching track sessions', () => {
  const sessions = [
    { id: 1, track: '主会场', title: '开幕式' },
    { id: 2, track: '软件架构', title: '双端实践' },
    { id: 3, track: '主会场', title: '主旨报告' },
  ]
  assert.equal(filterSessionsByTrack(sessions, '全部').length, 3)
  assert.equal(filterSessionsByTrack(sessions, '').length, 3)
  assert.equal(filterSessionsByTrack(sessions, '主会场').length, 2)
  assert.deepEqual(
    filterSessionsByTrack(sessions, '软件架构').map((s) => s.id),
    [2]
  )
})

test('formatAttendeeStatus maps conference registration states', () => {
  assert.equal(formatAttendeeStatus('checked_in'), '已签到')
  assert.equal(formatAttendeeStatus('registered'), '待签到')
  assert.equal(formatAttendeeStatus('cancelled'), '已取消')
  assert.equal(formatAttendeeStatus('other'), '未知状态')
})
