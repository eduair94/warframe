import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import {
  flatStarMap, nameLines, parseStarSystem, sortByOrbit, starSystemOf, starWorld, STAR_WORLDS, worldPicture,
} from '../app/utils/starSystems.ts'

// The worlds of the live drop tables on 2026-12-30.
const WORLDS = [
  'Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Ceres', 'Eris Mortem',
  'Sedna', 'Europa', 'Void', 'Phobos', 'Deimos', 'Lua', 'Kuva Fortress', 'Sanctuary', 'Veil Proxima', 'Zariman',
  'Duviri', 'Höllvania', 'Dark Refractory, Deimos', 'Fornax', 'Perita',
]

test('Fornax and Perita are in the Tau System and everything else in the Origin System', () => {
  assert.deepEqual(WORLDS.filter((w) => starSystemOf(w) === 'tau'), ['Fornax', 'Perita'])
  assert.equal(starSystemOf('A world of next year'), 'origin')
  assert.equal(starSystemOf('constructor'), 'origin')
})

test('the drop tables call Eris another name and it keeps its orbit', () => {
  assert.equal(starWorld('Eris Mortem'), STAR_WORLDS.Eris)
})

test('only ?system=tau opens the Tau System', () => {
  assert.equal(parseStarSystem('tau'), 'tau')
  for (const value of [undefined, '', 'origin', 'TAU', ['tau'], null]) assert.equal(parseStarSystem(value), 'origin')
})

test('long names take two lines', () => {
  assert.deepEqual(nameLines('Mars'), ['Mars'])
  assert.deepEqual(nameLines('Kuva Fortress'), ['Kuva', 'Fortress'])
  assert.deepEqual(nameLines('Dark Refractory, Deimos'), ['Dark Refractory', 'Deimos'])
  assert.deepEqual(nameLines('Unbreakablename'), ['Unbreakablename'])
})

test('worlds are stepped through from the star outwards, a moon after its planet', () => {
  const order = sortByOrbit(WORLDS)
  assert.deepEqual(order.slice(0, 7), ['Mercury', 'Venus', 'Earth', 'Lua', 'Mars', 'Phobos', 'Deimos'])
  assert.equal(sortByOrbit(['New zone', 'Mars'])[1], 'New zone')
})

test('every known world has its pictures', () => {
  for (const name of WORLDS) {
    const { art, shape } = starWorld(name)
    assert.ok(existsSync(new URL('../public' + worldPicture(name), import.meta.url)), name)
    if (shape === 'sphere') {
      for (const size of ['512', '2048']) {
        assert.ok(existsSync(new URL(`../public/img/worlds/map/${art}-${size}.webp`, import.meta.url)), `${name} ${size}`)
      }
    }
  }
})

for (const narrow of [false, true]) {
  for (const [title, names] of [['live', WORLDS], ['with worlds the site does not know', [...WORLDS, 'Natahgasa', 'New zone', 'Other zone']]]) {
    for (const system of ['origin', 'tau']) {
      test(`${system}, ${narrow ? 'phone' : 'desktop'}, ${title}: no world or name covers another`, () => {
        const map = flatStarMap(system, names, narrow)
        assert.equal(map.worlds.length, names.filter((n) => starSystemOf(n) === system).length)
        // What each one takes: its disc, and under it its name and (on a desktop) its value.
        const boxes = map.worlds.map((w) => {
          const half = Math.max(...w.lines.map((l) => l.length)) * map.font * 0.25
          return { name: w.name, disc: w, text: { l: w.x - half, r: w.x + half, t: w.y + w.r + 4, b: w.y + w.r + 4 + map.font * 1.05 * (w.lines.length + (narrow ? 0 : 1)) } }
        })
        const clash = []
        for (const a of boxes) {
          if (a.text.l < 0 || a.text.r > map.width || a.disc.y - a.disc.r < 0 || a.text.b > map.height) clash.push(`${a.name} leaves the map`)
          for (const b of boxes) {
            if (a === b) continue
            if (a.name < b.name) {
              if (Math.hypot(a.disc.x - b.disc.x, a.disc.y - b.disc.y) < a.disc.r + b.disc.r + 3) clash.push(`${a.name} on ${b.name}`)
              if (a.text.l < b.text.r && b.text.l < a.text.r && a.text.t < b.text.b && b.text.t < a.text.b) clash.push(`names of ${a.name} and ${b.name}`)
            }
            const dx = Math.max(a.text.l - b.disc.x, 0, b.disc.x - a.text.r)
            const dy = Math.max(a.text.t - b.disc.y, 0, b.disc.y - a.text.b)
            if (Math.hypot(dx, dy) < b.disc.r) clash.push(`name of ${a.name} on ${b.name}`)
          }
          if (Math.hypot(a.disc.x - map.star.x, a.disc.y - map.star.y) < a.disc.r + map.star.r + 2) clash.push(`${a.name} on the star`)
        }
        assert.deepEqual(clash, [])
      })
    }
  }
}
