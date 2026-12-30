// Translation backend on the Claude CLI of the machine that runs the script. It uses the plan login
// (never an API key), so a one-off translation costs nothing. Used by translate-guides.mjs and tr-file.mjs
// with `--engine claude`.
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'

const MODEL = process.env.CLAUDE_MODEL || 'sonnet'
const TIMEOUT_MS = 15 * 60_000

/** One completion. The prompt goes by stdin: a guide is too long for a command line on Windows. */
function askClaude(prompt) {
  const env = { ...process.env }
  delete env.ANTHROPIC_API_KEY
  // No tools, no user settings and an empty folder: the answer depends on the prompt alone.
  const args = ['-p', '--model', MODEL, '--output-format', 'text', '--tools', '""', '--setting-sources', 'project']
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd: tmpdir(), env, shell: process.platform === 'win32', windowsHide: true, timeout: TIMEOUT_MS })
    let out = ''
    let err = ''
    child.stdout.setEncoding('utf8').on('data', (part) => { out += part })
    child.stderr.setEncoding('utf8').on('data', (part) => { err += part })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`claude ended with ${code}: ${(err || out).slice(0, 300)}`))))
    child.stdin.end(prompt)
  })
}

/** Read the JSON object of an answer that may carry a markdown fence or a sentence around it. */
export function objectOf(text) {
  const from = String(text || '').indexOf('{')
  const to = String(text || '').lastIndexOf('}')
  if (from < 0 || to < from) throw new Error('the answer has no JSON object')
  return JSON.parse(text.slice(from, to + 1))
}

/**
 * Translate a list under the given rules, in the same order. Every text travels with its number: in a long plain
 * array the model joins or drops one and every later text lands in the wrong place. What does not come back, or
 * `accept(source, translated)` refuses, is asked for again on its own.
 */
export async function translateNumbered(rules, strings, { accept = () => true, ask = askClaude, rounds = 3 } = {}) {
  const done = new Array(strings.length)
  let pending = strings.map((_, index) => index)
  for (let round = 0; round < rounds && pending.length; round++) {
    const input = Object.fromEntries(pending.map((index) => [index + 1, strings[index]]))
    const answer = objectOf(await ask([
      ...rules,
      'The input is a JSON object: number -> text. Return ONLY a JSON object with the SAME numbers, each with the translation of its own text. No commentary, no markdown fence.',
      '',
      'Input:',
      JSON.stringify(input, null, 1),
    ].join('\n')))
    pending = pending.filter((index) => {
      const text = answer[index + 1]
      if (typeof text !== 'string' || !text.trim() || !accept(strings[index], text)) return true
      done[index] = text
      return false
    })
  }
  if (pending.length) throw new Error(`${pending.length} of ${strings.length} texts came back missing or refused, the first one: ${strings[pending[0]].slice(0, 80)}`)
  return done
}
