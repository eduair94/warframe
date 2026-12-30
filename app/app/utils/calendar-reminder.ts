/** Calendar events for something that comes back to the game: a Circuit week, a visit of Baro Ki'Teer. */

export interface CalendarReminder {
  /** Tells the events of one page from those of another. */
  topic: 'circuit' | 'baro'
  title: string
  details: string
  startMs: number
  /** One hour after the start when it is not given. */
  endMs?: number
  url: string
}

const HOUR_MS = 3_600_000
/** 2027-02-01T00:00:00.000Z -> 20270201T000000Z, the form calendars read. */
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '')

export function googleCalendarUrl({ title, details, startMs, endMs = startMs + HOUR_MS, url }: CalendarReminder): string {
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    details: `${details}\n${url}`,
    dates: `${stamp(startMs)}/${stamp(endMs)}`
  })
  return `https://calendar.google.com/calendar/render?${query}`
}

const icsText = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')

/** RFC 5545: lines of 75 bytes at most; the rest continues after a space. */
function fold(line: string): string {
  const encoder = new TextEncoder()
  let out = ''
  let bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    if (bytes + size > 74) {
      out += '\r\n '
      bytes = 1
    }
    out += char
    bytes += size
  }
  return out
}

export function calendarFile({ topic, title, details, startMs, endMs = startMs + HOUR_MS, url }: CalendarReminder, nowMs = Date.now()): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tenno Ledger//Reminders//EN',
    'BEGIN:VEVENT',
    `UID:${topic}-${startMs}-${encodeURIComponent(title)}@warframe-market-analytics`,
    `DTSTAMP:${stamp(nowMs)}`,
    `DTSTART:${stamp(startMs)}`,
    `DTEND:${stamp(endMs)}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(`${details}\n${url}`)}`,
    `URL:${url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(title)}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    ''
  ].map(fold).join('\r\n')
}

export function downloadCalendarFile(reminder: CalendarReminder, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([calendarFile(reminder)], { type: 'text/calendar;charset=utf-8' }))
  link.download = `${reminder.topic}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ics`
  link.click()
  // Safari still reads the address after the click returns.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}
