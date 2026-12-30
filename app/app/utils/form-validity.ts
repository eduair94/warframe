/** The most units and platinum one row may hold. Past it is a typing slip that would ruin every total. */
export const MAX_UNITS = 999_999
export const MAX_PLATINUM = 9_999_999

/** Are all the boxes of the form row around this button fine? The browser itself points at the first that is not. */
export function rowIsValid(event: Event, row: string): boolean {
  const inputs = (event.currentTarget as HTMLElement).closest(row)?.querySelectorAll('input') ?? []
  return Array.from(inputs).every(input => input.reportValidity())
}

/** What was typed as a whole number from 0 to `max`; null when it cannot be one, so the saved number stays. */
export function countUpTo(typed: unknown, max: number): number | null {
  const value = Math.round(Number(typed))
  return value >= 0 && value <= max ? value : null
}
