#!/usr/bin/env node
/**
 * Paints the worlds of the star chart with the OpenAI image tool of this machine.
 *
 *   node generate.mjs --refs <dir> --raw <dir> [--only earth,mars] [--quality medium] [--max 40]
 *
 * Each picture is paid once: a raw file that exists is skipped, and every
 * answer is on disk before the next one starts. `build.py` turns the raw files
 * into what the site serves.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name)
  return i > 0 ? process.argv[i + 1] : fallback
}
const refs = arg('refs')
const raw = arg('raw')
if (!refs || !raw) throw new Error('--refs and --raw are required')
const only = (arg('only', '') || '').split(',').filter(Boolean)
const quality = arg('quality', 'medium')
const max = Number(arg('max', '40'))
const tool = join(homedir(), '.claude/skills/openai-image/scripts/openai-image.mjs')
const spec = JSON.parse(readFileSync(new URL('./worlds.json', import.meta.url), 'utf8'))

const jobs = [
  ...Object.entries(spec.maps).map(([id, w]) => ({ id, w, prompt: spec.mapPrompt, size: '2048x1024' })),
  ...Object.entries(spec.cutouts).map(([id, w]) => ({ id, w, prompt: spec.cutoutPrompt, size: w.size || '1024x1024', clear: true })),
  ...Object.entries(spec.clouds).map(([id, w]) => ({ id, w, prompt: spec.cloudPrompt, size: '1536x1536' })),
].filter((j) => !only.length || only.includes(j.id))

let made = 0
let failed = 0
for (const { id, w, prompt, size, clear } of jobs) {
  const out = join(raw, id + '.png')
  if (existsSync(out)) {
    console.log('have', id)
    continue
  }
  if (made >= max) break
  const refFiles = [].concat(w.ref || []).flatMap((r) => ['--image', join(refs, r + '.png.jpg')])
  const run = spawnSync(
    process.execPath,
    [tool, refFiles.length ? 'edit' : 'generate', ...refFiles, '--prompt', prompt + w.look, '--out', out,
      '--size', size, '--quality', w.quality || quality, ...(clear ? ['--background', 'transparent'] : [])],
    { encoding: 'utf8', timeout: 600_000 },
  )
  made++
  const ok = run.status === 0 && existsSync(out)
  if (!ok) failed++
  console.log(ok ? 'made' : 'FAILED', id, ok ? '' : (run.stderr || run.stdout || String(run.error)).slice(0, 400))
}
console.log(`${made} asked, ${failed} failed`)
process.exit(failed ? 1 : 0)
