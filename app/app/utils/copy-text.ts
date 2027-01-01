/**
 * Puts `text` in the clipboard. False when the browser refuses, so the caller can show the text instead.
 * Some browsers deny the clipboard API and still copy a selection, so that is the second try.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyBySelection(text)
  }
}

function copyBySelection(text: string): boolean {
  const before = document.activeElement as HTMLElement | null
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.style.position = 'fixed'
  field.style.opacity = '0'
  // An open dialog takes the focus back from anything outside it.
  const parent = before?.closest('.v-overlay__content') ?? document.body
  parent.appendChild(field)
  try {
    field.focus({ preventScroll: true })
    field.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
    before?.focus({ preventScroll: true })
  }
}

/** The press ended a text selection, so it was not meant for the row under it. */
export function isSelectingText(): boolean {
  return window.getSelection()?.type === 'Range'
}
