/**
 * The two star systems of the game and where each world goes on their maps.
 *
 * `/star-chart` (flat) and `/star-chart-3d` read the same orbits and angles, so
 * the flat map is the 3D one seen from above. The pictures are made by
 * `scripts/star-chart-art` (repo root).
 */

export type StarSystem = 'origin' | 'tau'

export const STAR_SYSTEMS: readonly StarSystem[] = ['origin', 'tau']

export interface StarWorld {
  system: StarSystem
  /** File name of its pictures; none = the map draws a diamond. */
  art?: string
  /** `sphere` has a surface map for the 3D globe, `object` only a cut-out picture. */
  shape: 'sphere' | 'object'
  /** Radius in the 3D scene; the flat map derives its own from it. */
  size: number
  /** Degrees around its star, or around its parent world when it has one. Chosen so that no name covers a world. */
  angle: number
  /** Place on the ladder of orbits, 0 = next to the star. */
  orbit?: number
  parent?: string
  /** Half the side of its picture, in radii: more than 1 where a ring or a horn sticks out. */
  reach?: number
  /** Colour of the globe until its picture arrives. */
  color?: string
}

export const STAR_WORLDS: Readonly<Record<string, StarWorld>> = {
  Mercury: { system: 'origin', art: 'mercury', shape: 'sphere', orbit: 0, angle: 192, size: 1.6, color: '#a98a45' },
  Venus: { system: 'origin', art: 'venus', shape: 'sphere', orbit: 1, angle: 138, size: 2.3, color: '#c08a4a' },
  Earth: { system: 'origin', art: 'earth', shape: 'sphere', orbit: 2, angle: 98, size: 2.4, color: '#2f5a86' },
  Lua: { system: 'origin', art: 'lua', shape: 'sphere', parent: 'Earth', angle: 11, size: 1.1, color: '#a9a5a0' },
  Mars: { system: 'origin', art: 'mars', shape: 'sphere', orbit: 3, angle: 18, size: 2.1, color: '#a5492f' },
  Phobos: { system: 'origin', art: 'phobos', shape: 'sphere', parent: 'Mars', angle: 48, size: 0.95, color: '#4b4039' },
  Deimos: { system: 'origin', art: 'deimos', shape: 'sphere', parent: 'Mars', angle: 344, size: 0.95, color: '#8a4a1c' },
  Ceres: { system: 'origin', art: 'ceres', shape: 'sphere', orbit: 4, angle: 340, size: 1.5, color: '#4d4a33' },
  Jupiter: { system: 'origin', art: 'jupiter', shape: 'sphere', orbit: 5, angle: 276, size: 4.6, color: '#a06a3a' },
  Europa: { system: 'origin', art: 'europa', shape: 'sphere', parent: 'Jupiter', angle: 19, size: 1.3, color: '#5d7268' },
  Saturn: { system: 'origin', art: 'saturn', shape: 'sphere', orbit: 6, angle: 236, size: 3.9, reach: 1.7, color: '#d6b068' },
  Uranus: { system: 'origin', art: 'uranus', shape: 'sphere', orbit: 7, angle: 199, size: 3.1, reach: 1.5, color: '#b4dbe6' },
  Neptune: { system: 'origin', art: 'neptune', shape: 'sphere', orbit: 8, angle: 117, size: 3.1, color: '#3f66c0' },
  Pluto: { system: 'origin', art: 'pluto', shape: 'sphere', orbit: 9, angle: 89, size: 1.6, color: '#9aa5cf' },
  Eris: { system: 'origin', art: 'eris', shape: 'sphere', orbit: 10, angle: 9, size: 1.7, color: '#a0705f' },
  Sedna: { system: 'origin', art: 'sedna', shape: 'sphere', orbit: 11, angle: 312, size: 2, color: '#5e2e1c' },
  'Kuva Fortress': { system: 'origin', art: 'kuva-fortress', shape: 'object', parent: 'Sedna', angle: 27, size: 1.6, reach: 1.15 },
  Void: { system: 'origin', art: 'void', shape: 'object', angle: 0, size: 2.8, reach: 1.15 },
  Zariman: { system: 'origin', art: 'zariman', shape: 'object', angle: 0, size: 2.8, reach: 1.15 },
  Duviri: { system: 'origin', art: 'duviri', shape: 'object', angle: 0, size: 2.8, reach: 1.15 },
  Höllvania: { system: 'origin', art: 'hollvania', shape: 'object', angle: 0, size: 2.8, reach: 1.15 },
  Sanctuary: { system: 'origin', art: 'sanctuary', shape: 'object', angle: 0, size: 2.8, reach: 1.15 },
  'Veil Proxima': { system: 'origin', art: 'veil-proxima', shape: 'sphere', angle: 0, size: 2.6, color: '#5a1f1f' },
  'Dark Refractory, Deimos': { system: 'origin', art: 'dark-refractory', shape: 'object', angle: 0, size: 2.8, reach: 1.15 },
  // Tau: a ring city around a frozen planet, and the moon of that planet.
  Fornax: { system: 'tau', art: 'fornax', shape: 'sphere', orbit: 3, angle: 60, size: 9, reach: 1.55, color: '#5a7f9c' },
  Perita: { system: 'tau', art: 'perita', shape: 'sphere', parent: 'Fornax', angle: -70, size: 4, color: '#39536b' },
  // In the game, not in the drop tables yet.
  Natahgasa: { system: 'tau', shape: 'object', angle: 0, size: 2.8, reach: 1.15 },
}

/** Other names the drop tables give to a world. */
const SAME_WORLD: Readonly<Record<string, string>> = { 'Eris Mortem': 'Eris' }

/** A world of the drop tables; an unknown one is a zone of the Origin System. */
export function starWorld(name: string): StarWorld {
  const key = Object.hasOwn(SAME_WORLD, name) ? SAME_WORLD[name]! : name
  return Object.hasOwn(STAR_WORLDS, key) ? STAR_WORLDS[key]! : { system: 'origin', shape: 'object', angle: 0, size: 2.8, reach: 1.15 }
}

export function starSystemOf(name: string): StarSystem {
  return starWorld(name).system
}

/** Reads `?system=`; anything else is the Origin System, where every player starts. */
export function parseStarSystem(value: unknown): StarSystem {
  return value === 'tau' ? 'tau' : 'origin'
}

export function worldPicture(name: string): string | null {
  const { art } = starWorld(name)
  return art ? `/img/worlds/${art}.webp` : null
}

/** Junctions in the order the game opens them. */
const RAILS = [
  'Earth', 'Mercury', 'Venus', 'Mars', 'Phobos', 'Ceres', 'Jupiter',
  'Europa', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Sedna', 'Eris',
]

/** The worlds of one system from its star outwards, moons after their planet, zones last. */
export function sortByOrbit(names: string[]): string[] {
  const order = Object.keys(STAR_WORLDS).map((key) => STAR_WORLDS[key]!)
  const rank = (name: string) => {
    const at = order.indexOf(starWorld(name))
    return at === -1 ? order.length : at
  }
  return names.slice().sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

export interface FlatWorld {
  name: string
  x: number
  y: number
  r: number
  /** Half the side of its picture. */
  half: number
  /** The name in one or two lines, so that long ones do not reach the next world. */
  lines: string[]
}

export interface FlatMap {
  width: number
  height: number
  font: number
  star: { x: number; y: number; r: number }
  /** `cx` and `cy` only when the orbit is not around the star. */
  orbits: { cx: number; cy: number; rx: number; ry: number }[]
  rails: { x1: number; y1: number; x2: number; y2: number }[]
  worlds: FlatWorld[]
}

/** Two lines for a long name: after its comma, or at the space next to its middle. */
export function nameLines(name: string, longest = 11): string[] {
  if (name.length <= longest) return [name]
  const comma = name.indexOf(', ')
  if (comma > 0) return [name.slice(0, comma), name.slice(comma + 2)]
  const spaces = [...name.matchAll(/ /g)].map((m) => m.index)
  if (!spaces.length) return [name]
  const cut = spaces.reduce((best, at) => (Math.abs(at - name.length / 2) < Math.abs(best - name.length / 2) ? at : best))
  return [name.slice(0, cut), name.slice(cut + 1)]
}

/**
 * Where every world goes on the flat map. `narrow` is the upright map of a
 * phone: fewer units across, so that the names are read at 360 px.
 */
export function flatStarMap(system: StarSystem, all: string[], narrow: boolean): FlatMap {
  const names = sortByOrbit(all.filter((name) => starSystemOf(name) === system))
  const zones = names.filter((name) => !starWorld(name).parent && starWorld(name).orbit === undefined)
  const width = narrow ? 640 : 1000
  const font = narrow ? 21 : 17
  const perRow = narrow ? 4 : 7
  const rowHeight = narrow ? 138 : 124
  const mapHeight = system === 'tau' ? (narrow ? 700 : 640) : narrow ? 880 : 740
  const height = mapHeight + Math.ceil(zones.length / perRow) * rowHeight

  const tau = system === 'tau'
  const star = tau
    ? { x: width * (narrow ? 0.3 : 0.27), y: mapHeight * (narrow ? 0.2 : 0.36), r: narrow ? 58 : 66 }
    : { x: width / 2, y: mapHeight / 2 - 8, r: narrow ? 26 : 30 }
  const r0 = narrow ? 74 : 78
  const reachX = width / 2 - (narrow ? 44 : 62)
  const reachY = mapHeight / 2 - (narrow ? 52 : 58)
  const place = new Map<string, FlatWorld>()
  const orbits: FlatMap['orbits'] = []
  const radius = (w: StarWorld) => (narrow ? 11 : 9) + w.size * (narrow ? 5.6 : 7.2)
  const add = (name: string, x: number, y: number, r: number) =>
    place.set(name, { name, x: Math.round(x), y: Math.round(y), r: Math.round(r), half: Math.round(r * (starWorld(name).reach ?? 1)), lines: nameLines(name) })

  for (const name of names) {
    const w = starWorld(name)
    const angle = (w.angle * Math.PI) / 180
    if (w.orbit !== undefined && tau) {
      const at = narrow ? { x: width * 0.5, y: mapHeight * 0.6 } : { x: width * 0.6, y: mapHeight * 0.56 }
      const rx = Math.hypot(at.x - star.x, at.y - star.y)
      orbits.push({ cx: star.x, cy: star.y, rx, ry: rx })
      add(name, at.x, at.y, narrow ? 84 : 96)
    } else if (w.orbit !== undefined) {
      const k = w.orbit / 11
      const rx = r0 + (reachX - r0) * k
      const ry = r0 * 0.92 + (reachY - r0 * 0.92) * k
      orbits.push({ cx: star.x, cy: star.y, rx, ry })
      add(name, star.x + rx * Math.cos(angle), star.y + ry * Math.sin(angle), radius(w))
    }
  }
  for (const name of names) {
    const w = starWorld(name)
    const parent = w.parent ? [...place.values()].find((p) => starWorld(p.name) === STAR_WORLDS[w.parent!]) : null
    if (!parent) continue
    const angle = (w.angle * Math.PI) / 180
    const r = tau ? (narrow ? 44 : 50) : radius(w)
    const far = tau ? (narrow ? 200 : 235) : parent.r + r + (narrow ? 22 : 26)
    if (tau) orbits.push({ cx: parent.x, cy: parent.y, rx: far, ry: far })
    add(name, parent.x + far * Math.cos(angle), parent.y + far * Math.sin(angle), r)
  }
  // Zones have no orbit: a shelf under the map. A moon without its planet joins them.
  const shelf = names.filter((name) => !place.has(name))
  shelf.forEach((name, i) => {
    const row = Math.floor(i / perRow)
    const inRow = Math.min(perRow, shelf.length - row * perRow)
    const step = width / inRow
    add(name, step * ((i % perRow) + 0.5), mapHeight + row * rowHeight + 36, narrow ? 31 : 33)
  })

  const railAt = (key: string) => [...place.values()].find((p) => starWorld(p.name) === STAR_WORLDS[key])
  const rails: FlatMap['rails'] = []
  if (!tau) {
    for (let i = 1; i < RAILS.length; i++) {
      const a = railAt(RAILS[i - 1]!)
      const b = railAt(RAILS[i]!)
      if (a && b) rails.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
    }
  }
  return { width, height, font, star, orbits, rails, worlds: names.map((name) => place.get(name)!) }
}
