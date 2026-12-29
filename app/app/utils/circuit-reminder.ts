/** Calendar reminders for the day an item comes back to the Circuit. */

export interface CircuitReminder {
  title: string
  details: string
  /** Monday 00:00 UTC of the week the item is back. */
  startMs: number
  url: string
}

const HOUR_MS = 3_600_000
/** 2027-02-01T00:00:00.000Z -> 20270201T000000Z, the form calendars read. */
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '')

export function googleCalendarUrl({ title, details, startMs, url }: CircuitReminder): string {
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    details: `${details}\n${url}`,
    dates: `${stamp(startMs)}/${stamp(startMs + HOUR_MS)}`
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

export function calendarFile({ title, details, startMs, url }: CircuitReminder, nowMs = Date.now()): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Warframe Market Analytics//Circuit//EN',
    'BEGIN:VEVENT',
    `UID:circuit-${startMs}-${encodeURIComponent(title)}@warframe-market-analytics`,
    `DTSTAMP:${stamp(nowMs)}`,
    `DTSTART:${stamp(startMs)}`,
    `DTEND:${stamp(startMs + HOUR_MS)}`,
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
