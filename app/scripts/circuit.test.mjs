import assert from 'node:assert/strict'
import { test } from 'node:test'
import messages from '../i18n/messages/circuit.ts'
import { circuitDay, circuitPriceLink, circuitState, currentGroup, INCARNON_ROTATION, nextWeekStart } from '../app/data/circuit.ts'
import { calendarFile, googleCalendarUrl } from '../app/utils/calendar-reminder.ts'

const WEEK = 7 * 86_400_000

test('the next date of every group is the first later week that offers it', () => {
  const { hardIdx, weekStartMs } = circuitState(Date.UTC(2026, 11, 29, 15))
  INCARNON_ROTATION.forEach((names, i) => {
    let week = weekStartMs + WEEK
    while (circuitState(week).incarnons !== names) week += WEEK
    assert.equal(nextWeekStart(i, hardIdx, INCARNON_ROTATION.length, weekStartMs), week, names.join())
  })
  assert.equal(new Date(nextWeekStart(0, hardIdx, 9, weekStartMs)).toISOString(), '2027-01-04T00:00:00.000Z')
  assert.equal(circuitDay(Date.UTC(2027, 0, 4), 'en'), 'Jan 4')
})

test('the clock wins over an API that has not caught up with the reset, not over a changed schedule', () => {
  const HOUR = 3_600_000
  assert.equal(currentGroup(0, 0, 9, HOUR), 0)
  assert.equal(currentGroup(-1, 4, 9, 50 * HOUR), 4, 'no answer')
  assert.equal(currentGroup(8, 0, 9, HOUR), 0, 'last week, just after the reset')
  assert.equal(currentGroup(3, 4, 9, HOUR), 4)
  assert.equal(currentGroup(3, 4, 9, 7 * HOUR), 3, 'the game added a group, so the clock runs a week ahead')
  assert.equal(currentGroup(6, 4, 9, HOUR), 6, 'the game moved a group')
})

test('prices link to pages that exist', () => {
  assert.equal(circuitPriceLink('incarnon', 'Ack & Brunt'), '/riven-value?weapon=ack_and_brunt')
  assert.equal(circuitPriceLink('incarnon', 'Dual Toxocyst'), '/riven-value?weapon=dual_toxocyst')
  assert.equal(circuitPriceLink('warframe', 'Nova'), '/set/nova_prime_set')
  assert.equal(circuitPriceLink('warframe', 'Excalibur'), null)
})

const reminder = {
  topic: 'circuit',
  title: 'Торид; снова, в Цепи', details: 'Доступно на этой неделе в Цепи Дувири, начиная со сброса в понедельник.',
  startMs: Date.UTC(2027, 1, 1), url: 'https://site.test/ru/circuit',
}

test('the calendar file is valid RFC 5545 with an alarm', () => {
  const file = calendarFile(reminder, Date.UTC(2026, 11, 29))
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line)
  assert.doesNotMatch(file.replaceAll('\r\n', ''), /[\r\n]/)
  const unfolded = file.replace(/\r\n /g, '')
  assert.match(unfolded, /DTSTART:20270201T000000Z\r\nDTEND:20270201T010000Z/)
  assert.match(unfolded, /SUMMARY:Торид\\; снова\\, в Цепи\r\n/)
  assert.match(unfolded, /BEGIN:VALARM[\s\S]*TRIGGER:PT0M[\s\S]*END:VALARM/)
})

test('Google Calendar gets the same event', () => {
  const url = new URL(googleCalendarUrl(reminder))
  assert.equal(url.searchParams.get('dates'), '20270201T000000Z/20270201T010000Z')
  assert.equal(url.searchParams.get('text'), reminder.title)
  assert.match(url.searchParams.get('details'), /\nhttps:\/\/site\.test\/ru\/circuit$/)
})

test('an event with its own end keeps it', () => {
  const visit = { ...reminder, topic: 'baro', startMs: Date.UTC(2027, 0, 8, 14), endMs: Date.UTC(2027, 0, 10, 14) }
  assert.match(calendarFile(visit), /UID:baro-[\s\S]*DTSTART:20270108T140000Z\r\nDTEND:20270110T140000Z/)
  assert.equal(new URL(googleCalendarUrl(visit)).searchParams.get('dates'), '20270108T140000Z/20270110T140000Z')
})

test('every language has the reminder texts with their placeholders', () => {
  const english = messages.en.circuit.item
  const holes = text => (text.match(/\{\w+\}/g) ?? []).join()
  for (const [code, { circuit }] of Object.entries(messages)) {
    assert.deepEqual(Object.keys(circuit.item), Object.keys(english), code)
    for (const key of Object.keys(english)) assert.equal(holes(circuit.item[key]), holes(english[key]), `${code}.${key}`)
  }
})
