<template>
  <div ref="wrap" class="scg" aria-hidden="true">
    <canvas ref="canvasEl" class="scg__canvas"></canvas>
  </div>
</template>

<script setup lang="ts">
/**
 * A Three.js orrery of the Warframe star chart: the Origin System or Tau.
 *
 * Pure presentation: receives the weighted world list (name / value /
 * normalized t) and the system to show, renders its planets on compressed
 * orbits around their star, moons beside their parents, zones on an outer
 * ring, and encodes each world's best plat/drop as a golden halo. Where each
 * world goes and which picture it wears is in utils/starSystems.ts. Emits
 * `select` on planet click/tap; the page owns all data and panels.
 *
 * Client-only (.client.vue): Three.js touches WebGL/DOM at init.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { nameLines, starSystemOf, starWorld, STAR_WORLDS, type StarSystem, type StarWorld } from '~/utils/starSystems'

export interface GalaxyWorld {
  name: string
  value: number
  nodeCount: number
  /** value / maxValue across all worlds, in [0,1] */
  t: number
}

export interface MapInsets {
  top: number
  right: number
  bottom: number
  left: number
}

const props = defineProps<{
  worlds: GalaxyWorld[]
  selected: string
  /** item-search mode: world names that drop the searched item (null = off) */
  highlighted: string[] | null
  system: StarSystem
  /** What the page draws over each side of the map, in px: the scene is framed in the rest. */
  covered: () => MapInsets
}>()

const emit = defineEmits<{
  (e: 'select', name: string | null): void
  (e: 'unsupported'): void
  (e: 'ready'): void
}>()

const wrap = ref<HTMLElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

const GOLD = '#c8a85c'
const GOLD_BRIGHT = '#e7cf95'
const CYAN = '#35d6d0'
const CYAN_BRIGHT = '#7ff0eb'

const ORBIT_R0 = 20
const ORBIT_STEP = 7.4
const SPECIAL_RING_R = 112

/** What a ring picture covers, in radii of its planet, and how it leans. */
const RINGS: Record<string, { inner: number; outer: number; tilt: number; lean: number }> = {
  saturn: { inner: 1.25, outer: 2.1, tilt: 0.38, lean: 0.25 },
  uranus: { inner: 1.55, outer: 1.9, tilt: 0.5, lean: -0.5 },
  fornax: { inner: 1.08, outer: 1.66, tilt: 0.3, lean: 0.5 },
}

function orbitRadius(i: number) {
  return ORBIT_R0 + i * ORBIT_STEP
}
function yJitter(i: number) {
  return Math.sin(i * 2.7) * 1.5
}
/** How much bigger than its orbit asks a world is drawn, so that it is seen in the whole view. */
let bodyScale = 1
/** Width of the orbits for their depth: on a phone they are upright, as the screen is. */
let orbitWidth = 1
function setProportions() {
  const el = wrap.value
  const upright = !!el && el.clientWidth < 700 && el.clientWidth < el.clientHeight
  bodyScale = props.system === 'tau' ? 1 : upright ? 1.5 : 1.45
  orbitWidth = props.system === 'origin' && upright ? 0.62 : 1
}
/** Zones go around the back and the sides: in front they would be next to the lens. */
function zoneAngle(i: number, count: number) {
  return count > 1 ? 160 + (i * 220) / (count - 1) : 200
}
function around(angle: number, r: number, y: number): THREE.Vector3 {
  const a = (angle * Math.PI) / 180
  return new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a))
}
/** The same for what goes around the star. */
function onOrbit(angle: number, r: number, y: number): THREE.Vector3 {
  const at = around(angle, r, y)
  at.x *= orbitWidth
  return at
}
function planetPos(w: StarWorld): THREE.Vector3 {
  return onOrbit(w.angle, orbitRadius(w.orbit!), yJitter(w.orbit!))
}

/* ------------------------------------------------------------------ */
/* Scene state                                                          */
/* ------------------------------------------------------------------ */

interface WorldObj {
  name: string
  type: 'planet' | 'moon' | 'special'
  group: THREE.Group
  mesh: THREE.Object3D
  pick: THREE.Mesh
  halo: THREE.Sprite
  label: THREE.Sprite
  /** Half the width of its text, in px of the label's texture. */
  labelHalf: number
  labelTall: number
  /** Where the label is on the screen, for taps on it; null while it is not drawn. */
  labelBox: { x0: number; y0: number; x1: number; y1: number } | null
  pos: THREE.Vector3
  radius: number
  t: number
  baseHaloScale: number
  baseHaloOpacity: number
  spin: number
}

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let raf = 0
let clock: THREE.Timer | null = null
let resizeObs: ResizeObserver | null = null
let disposed = false
let reduced = false

let envGroup: THREE.Group | null = null
let worldsGroup: THREE.Group | null = null
let connectorsGroup: THREE.Group | null = null
let reticle: THREE.Sprite | null = null
let sunCore: THREE.Sprite | null = null
let sunCoreSize = 14
// Rajdhani gate: the worlds watcher must not bake label textures with the
// fallback font before fontReady resolves (the sig check would then block the
// correct-font rebuild forever).
let fontLoaded = false
const worldObjs = new Map<string, WorldObj>()
const pickMeshes: THREE.Mesh[] = []
let worldsSig = ''

const raycaster = new THREE.Raycaster()
const pointerNdc = new THREE.Vector2()
let pointerDirty = false
let hovered = ''
let dragging = false
let downX = 0
let downY = 0
let downAt = 0

const ORIGIN = new THREE.Vector3(0, 0, 0)
interface CamTween {
  t0: number
  dur: number
  fromT: THREE.Vector3
  toT: THREE.Vector3
  fromP: THREE.Vector3
  toP: THREE.Vector3
  fromShift: THREE.Vector2
  toShift: THREE.Vector2
}
let camTween: CamTween | null = null
/** How far the middle of the picture is from the middle of the canvas, in px. */
const shift = new THREE.Vector2()
/** The whole system is on show and the reader has not moved the camera. */
let atHome = true
/** The same before a press: a tap is a press that moves nothing. */
let homeBeforePress = true
/** What was covered when the camera last found its place, in px: no name goes under the header. */
let coveredTop = 0
/** Seconds of the clock until which the worlds turn: what moves by itself stops after five. */
let movesUntil = 5

/* ------------------------------------------------------------------ */
/* Textures                                                            */
/* ------------------------------------------------------------------ */

const texCache = new Map<string, THREE.Texture>()

function canvasTexture(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture {
  const cached = texCache.get(key)
  if (cached) return cached
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  draw(ctx)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  texCache.set(key, tex)
  return tex
}

/** Soft radial glow (white — tinted per-use via material.color). */
function glowTexture(): THREE.Texture {
  return canvasTexture('glow', 128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,255,255,0.85)')
    g.addColorStop(0.25, 'rgba(255,255,255,0.35)')
    g.addColorStop(0.6, 'rgba(255,255,255,0.08)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
  })
}

/** Orokin selection reticle: thin ring + 4 tick marks. */
function reticleTexture(): THREE.Texture {
  return canvasTexture('reticle', 256, 256, (ctx) => {
    ctx.strokeStyle = 'rgba(244,226,180,0.95)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(128, 128, 104, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 7
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4
      ctx.beginPath()
      ctx.arc(128, 128, 104, a - 0.16, a + 0.16)
      ctx.stroke()
    }
  })
}

/**
 * A picture of the site. Until it arrives (or if it never does) the caller
 * keeps what it draws without it.
 */
function picture(url: string, use: (tex: THREE.Texture) => void) {
  const cached = texCache.get(url)
  if (cached) {
    use(cached)
    return
  }
  new THREE.TextureLoader().load(url, (tex) => {
    if (disposed) {
      tex.dispose()
      return
    }
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    // Two worlds may ask for one picture before it arrives.
    const first = texCache.get(url)
    if (first) tex.dispose()
    else texCache.set(url, tex)
    use(first ?? tex)
  })
}

/** Puts the surface of a world on its globe. */
function dress(mat: THREE.MeshStandardMaterial, art: string, size: 512 | 2048) {
  picture(`/img/worlds/map/${art}-${size}.webp`, (tex) => {
    if (mat.map && (mat.map.image as { width: number }).width > size) return // the big one came first
    mat.map = tex
    mat.emissiveMap = tex
    mat.color.set('#ffffff')
    mat.emissive.set('#ffffff')
    mat.needsUpdate = true
  })
}

const LABEL_W = 640
const LABEL_H = 184
const LABEL_NAME_PX = 48

/** World label: its name, in two lines when it is long, over its value. `half` and `tall` are the size of the text. */
function labelTexture(name: string, sub: string, color: string) {
  const c = document.createElement('canvas')
  c.width = LABEL_W
  c.height = LABEL_H
  const ctx = c.getContext('2d')!
  ctx.textAlign = 'center'
  ctx.shadowColor = 'rgba(3,4,10,0.95)'
  ctx.shadowBlur = 12
  const text = (value: string, px: number, fill: string, y: number) => {
    ctx.font = `700 ${px}px Rajdhani, 'Segoe UI', sans-serif`
    ctx.fillStyle = fill
    ctx.fillText(value, LABEL_W / 2, y, LABEL_W - 24)
    ctx.fillText(value, LABEL_W / 2, y, LABEL_W - 24) // twice: a darker shadow over bright gas
    return Math.min(ctx.measureText(value).width, LABEL_W - 24) / 2
  }
  const lines = nameLines(name, 14)
  const half = Math.max(
    text(sub, 40, GOLD_BRIGHT, LABEL_H - 22),
    ...lines.map((line, i) => text(line, LABEL_NAME_PX, color, LABEL_H - 72 - (lines.length - 1 - i) * 50)),
  )
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return { tex, half, tall: 66 + lines.length * 50 }
}

/* ------------------------------------------------------------------ */
/* Static scene                                                        */
/* ------------------------------------------------------------------ */

function buildStarfield(s: THREE.Scene) {
  const mk = (count: number, size: number, opacity: number) => {
    const pos = new Float32Array(count * 3)
    const col = new Float32Array(count * 3)
    const c = new THREE.Color()
    let seed = 42
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    for (let i = 0; i < count; i++) {
      const r = 320 + rnd() * 520
      const th = rnd() * Math.PI * 2
      const ph = Math.acos(2 * rnd() - 1)
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th)
      pos[i * 3 + 1] = r * Math.cos(ph)
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th)
      const roll = rnd()
      c.set(roll > 0.92 ? GOLD_BRIGHT : roll > 0.84 ? CYAN : '#cfd6ea')
      col[i * 3] = c.r
      col[i * 3 + 1] = c.g
      col[i * 3 + 2] = c.b
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const mat = new THREE.PointsMaterial({
      size,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity,
      depthWrite: false,
    })
    const pts = new THREE.Points(geo, mat)
    s.add(pts)
    return pts
  }
  mk(1300, 1.5, 0.7)
  mk(150, 2.8, 0.95)
}

function buildNebulae(s: THREE.Object3D, system: StarSystem) {
  const tints = system === 'tau'
    ? ['#1d5a78', '#1f4d6a', '#176a72', '#2a4a86', '#1b3f66']
    : ['#274a66', '#3a2c5e', '#1f4d4a', '#4a3a22', '#26355e']
  let seed = 9
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.SpriteMaterial({
      map: glowTexture(),
      color: tints[i % tints.length],
      transparent: true,
      opacity: 0.10,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const sp = new THREE.Sprite(mat)
    const a = rnd() * Math.PI * 2
    const r = 190 + rnd() * 160
    sp.position.set(r * Math.cos(a), -60 + rnd() * 130, r * Math.sin(a))
    const sc = 200 + rnd() * 180
    sp.scale.set(sc, sc, 1)
    sp.renderOrder = 1
    s.add(sp)
  }
}

/** The gas of the system, lying under its orbits. */
function buildCloud(s: THREE.Object3D, system: StarSystem) {
  const size = system === 'tau' ? 230 : 300
  const mat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat)
  plane.rotation.x = -Math.PI / 2
  plane.position.y = -9
  s.add(plane)
  picture(`/img/worlds/cloud-${system}.webp`, (tex) => {
    mat.map = tex
    mat.opacity = system === 'tau' ? 0.8 : 0.6
    mat.needsUpdate = true
  })
}

/** Faint astrolabe chart: concentric rings + radial spokes (the map's "paper"). */
function buildChartGrid(s: THREE.Object3D) {
  const mat = new THREE.LineBasicMaterial({ color: '#8b7a4e', transparent: true, opacity: 0.06, depthWrite: false })
  for (const r of [24, 48, 72, 96, 120]) {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2
      pts.push(new THREE.Vector3(r * Math.cos(a), 0, r * Math.sin(a)))
    }
    s.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat))
  }
  const spokes: THREE.Vector3[] = []
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    spokes.push(new THREE.Vector3(14 * Math.cos(a), 0, 14 * Math.sin(a)))
    spokes.push(new THREE.Vector3(122 * Math.cos(a), 0, 122 * Math.sin(a)))
  }
  const spokeMat = new THREE.LineBasicMaterial({ color: '#8b7a4e', transparent: true, opacity: 0.04, depthWrite: false })
  s.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(spokes), spokeMat))
}

function buildOrbitRing(parent: THREE.Object3D, r: number, y: number, color: string, opacity: number) {
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= 160; i++) {
    const a = (i / 160) * Math.PI * 2
    pts.push(new THREE.Vector3(r * Math.cos(a) * orbitWidth, y, r * Math.sin(a)))
  }
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
  parent.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat))
}

function buildStar(s: THREE.Object3D, at: THREE.Vector3, layers: [string, number, number][]) {
  layers.forEach(([color, size, opacity], i) => {
    const mat = new THREE.SpriteMaterial({
      map: glowTexture(),
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const sp = new THREE.Sprite(mat)
    sp.scale.set(size, size, 1)
    sp.position.copy(at)
    sp.renderOrder = 5
    s.add(sp)
    if (!i && at === ORIGIN) {
      sunCore = sp
      sunCoreSize = size
    }
  })
}

/** Everything of a system that is not a world: its star or stars, gas and chart lines. */
function buildSystem(system: StarSystem) {
  if (!scene) return
  setProportions()
  if (envGroup) {
    scene.remove(envGroup)
    disposeObject(envGroup)
  }
  envGroup = new THREE.Group()
  scene.add(envGroup)
  buildNebulae(envGroup, system)
  buildCloud(envGroup, system)
  const grid = new THREE.Group()
  grid.scale.x = orbitWidth
  buildChartGrid(grid)
  envGroup.add(grid)
  if (system === 'tau') {
    buildStar(envGroup, ORIGIN, [['#ffffff', 20, 1], ['#bfeaff', 40, 0.6], ['#3aa6dc', 84, 0.28]])
    buildStar(envGroup, new THREE.Vector3(17, 1.5, -9), [['#ffffff', 7, 0.95], ['#bfeaff', 16, 0.45]])
  } else {
    buildStar(envGroup, ORIGIN, [['#fff7e0', 14, 0.98], ['#ffe0a0', 30, 0.55], ['#c8703d', 62, 0.26]])
  }
  envGroup.add(new THREE.PointLight(system === 'tau' ? '#dff3ff' : '#ffe9c4', 2.1, 0, 0))
}

/* ------------------------------------------------------------------ */
/* Worlds                                                              */
/* ------------------------------------------------------------------ */

function makeHalo(color: string, scale: number, opacity: number): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: glowTexture(),
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const sp = new THREE.Sprite(mat)
  sp.scale.set(scale, scale, 1)
  sp.renderOrder = 2 // behind its world: the globe hides the middle of it
  return sp
}

function makeLabel(name: string, sub: string, color: string) {
  const { tex, half, tall } = labelTexture(name, sub, color)
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  })
  // Its size and place are set on each frame: see placeLabels().
  const sprite = new THREE.Sprite(mat)
  sprite.center.set(0.5, 0)
  sprite.renderOrder = 12
  return { sprite, half, tall }
}

function makePickProxy(radius: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(Math.max(radius * 1.7, 1.9), 8, 6)
  const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  return new THREE.Mesh(geo, mat)
}

function fmtPlat(n: number): string {
  const v = Number(n) || 0
  return v >= 100 ? String(Math.round(v)) : v.toFixed(1)
}

/** A thin lit edge of air, brighter where the globe turns away. */
function makeRim(geo: THREE.BufferGeometry, color: string, radius: number): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { tint: { value: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45) } },
    vertexShader: `varying float edge;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        edge = 1.0 - max(dot(normalize(normalMatrix * normal), normalize(-view.xyz)), 0.0);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `uniform vec3 tint;
      varying float edge;
      void main() { gl_FragColor = vec4(tint * pow(edge, 3.0) * 0.75, 1.0); }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const rim = new THREE.Mesh(geo, mat)
  rim.scale.setScalar(radius * 1.02)
  rim.renderOrder = 3
  return rim
}

/** The band of a ringed planet: its picture is the ring seen from above. */
function makeRing(art: string, radius: number): THREE.Mesh {
  const { inner, outer, tilt, lean } = RINGS[art]!
  const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * inner, radius * outer, 128), mat)
  ring.rotation.set(-Math.PI / 2 + tilt, 0, 0)
  ring.rotateZ(lean)
  ring.renderOrder = 4
  picture(`/img/worlds/ring-${art}.webp`, (tex) => {
    mat.map = tex
    mat.opacity = 1
    mat.needsUpdate = true
  })
  return ring
}

/** The three Orokin arcs that hold the broken Lua together. */
function makeArcs(radius: number): THREE.Group {
  const arcs = new THREE.Group()
  const geo = new THREE.TorusGeometry(radius * 1.3, radius * 0.035, 8, 64)
  const mat = new THREE.MeshStandardMaterial({ color: '#e9dcb8', emissive: '#6b5a34', roughness: 0.4, metalness: 0.4 })
  for (let i = 0; i < 3; i++) {
    const arc = new THREE.Mesh(geo, mat)
    arc.rotation.y = (i * Math.PI) / 3
    arcs.add(arc)
  }
  return arcs
}

function makeGlobe(group: THREE.Group, geo: THREE.BufferGeometry, w: StarWorld, radius: number, t: number): THREE.Mesh {
  const color = w.color ?? '#8a8a96'
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 1,
    metalness: 0,
    emissive: color,
    emissiveIntensity: 0.16 + t * 0.14,
  })
  const globe = new THREE.Mesh(geo, mat)
  globe.scale.setScalar(radius)
  group.add(makeRim(geo, color, radius))
  if (w.art) {
    dress(mat, w.art, 512)
    if (RINGS[w.art]) group.add(makeRing(w.art, radius))
    if (w.art === 'lua') group.add(makeArcs(radius))
  }
  return globe
}

/** A place that is not a globe: its picture, or an Orokin diamond when it has none. */
function makeZone(w: StarWorld, radius: number, t: number): THREE.Object3D {
  if (w.art) {
    const mat = new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthWrite: false })
    const sp = new THREE.Sprite(mat)
    sp.scale.setScalar(radius * 2.6)
    sp.renderOrder = 6
    picture(`/img/worlds/${w.art}.webp`, (tex) => {
      mat.map = tex
      mat.opacity = 1
      mat.needsUpdate = true
    })
    return sp
  }
  const geo = new THREE.OctahedronGeometry(radius * 0.7, 0)
  const m = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: '#0f3d3b',
      emissive: CYAN,
      emissiveIntensity: 0.35 + t * 0.5,
      roughness: 0.35,
      metalness: 0.1,
    }),
  )
  m.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: CYAN_BRIGHT, transparent: true, opacity: 0.85, depthWrite: false }),
    ),
  )
  return m
}

function buildWorlds(all: GalaxyWorld[]) {
  const worlds = all.filter((w) => starSystemOf(w.name) === props.system)
  if (!scene || !all.length) return
  const sig = `${props.system}|${orbitWidth}|` + worlds.map((w) => `${w.name}:${Math.round(w.value * 10)}`).join('|')
  if (sig === worldsSig) return
  worldsSig = sig

  // tear down previous set
  if (worldsGroup) {
    scene.remove(worldsGroup)
    disposeObject(worldsGroup)
  }
  if (connectorsGroup) {
    scene.remove(connectorsGroup)
    disposeObject(connectorsGroup)
  }
  worldObjs.clear()
  pickMeshes.length = 0

  worldsGroup = new THREE.Group()
  connectorsGroup = new THREE.Group()
  scene.add(worldsGroup)
  scene.add(connectorsGroup)

  const sphereGeo = new THREE.SphereGeometry(1, 64, 40)
  const zones = worlds.filter((w) => starWorld(w.name).orbit === undefined && !starWorld(w.name).parent)

  worlds.forEach((w, wi) => {
    const group = new THREE.Group()
    const cfg = starWorld(w.name)
    const radius = cfg.size * bodyScale
    let pos: THREE.Vector3
    let type: WorldObj['type']

    if (cfg.orbit !== undefined) {
      type = 'planet'
      pos = planetPos(cfg)
      buildOrbitRing(connectorsGroup!, orbitRadius(cfg.orbit), yJitter(cfg.orbit), GOLD, 0.16)
    } else if (cfg.parent) {
      type = 'moon'
      const parent = STAR_WORLDS[cfg.parent]!
      const ppos = planetPos(parent)
      pos = around(cfg.angle, parent.size * bodyScale * (RINGS[parent.art!] ? 2.3 : 1.7) + radius + 1.6, 1.4).add(ppos)
      const lineMat = new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.22, depthWrite: false })
      connectorsGroup!.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([ppos, pos]), lineMat))
    } else {
      // Void zones & anything the API adds later: the outer ring.
      type = 'special'
      const idx = zones.indexOf(w)
      pos = onOrbit(zoneAngle(idx, zones.length), props.system === 'tau' ? 62 : SPECIAL_RING_R, idx % 2 === 0 ? 3 : -3)
    }
    const mesh = cfg.shape === 'sphere' ? makeGlobe(group, sphereGeo, cfg, radius, w.t) : makeZone(cfg, radius, w.t)
    const labelColor = type === 'special' ? CYAN_BRIGHT : '#eef1f8'

    const haloColor = type === 'special' ? CYAN : GOLD_BRIGHT
    const baseHaloScale = radius * 3.4 + w.t * 9
    const baseHaloOpacity = 0.12 + 0.8 * w.t
    const halo = makeHalo(haloColor, baseHaloScale, baseHaloOpacity)
    const { sprite: label, half: labelHalf, tall: labelTall } = makeLabel(w.name, `${fmtPlat(w.value)}p`, labelColor)
    const pick = makePickProxy(radius)
    pick.userData.world = w.name

    group.add(mesh)
    group.add(halo)
    group.add(label)
    group.add(pick)
    group.position.copy(pos)
    worldsGroup!.add(group)
    pickMeshes.push(pick)

    worldObjs.set(w.name, {
      name: w.name,
      type,
      group,
      mesh,
      pick,
      halo,
      label,
      labelHalf,
      labelTall,
      labelBox: null,
      pos: pos.clone(),
      radius,
      t: w.t,
      baseHaloScale,
      baseHaloOpacity,
      spin: 0.025 + ((wi * 7) % 10) * 0.004,
    })
  })

  if (zones.length && props.system === 'origin') buildOrbitRing(connectorsGroup, SPECIAL_RING_R, 0, CYAN, 0.08)
  applySelection(props.selected)
  applyHighlight(props.highlighted)
  const chosen = worldObjs.get(props.selected)
  if (chosen) sharpen(chosen)
}

/* ------------------------------------------------------------------ */
/* Selection / highlight                                               */
/* ------------------------------------------------------------------ */

function applySelection(name: string) {
  if (!reticle) return
  const w = name ? worldObjs.get(name) : undefined
  if (w) {
    reticle.visible = true
    const s = Math.max(w.radius * Math.max(3.6, (starWorld(name).reach ?? 1) * 2.7), 4.6)
    reticle.scale.set(s, s, 1)
    reticle.position.copy(w.pos)
  } else {
    reticle.visible = false
  }
}

function applyHighlight(list: string[] | null) {
  const active = Array.isArray(list)
  const set = new Set(list || [])
  worldObjs.forEach((w) => {
    const hit = set.has(w.name)
    const haloMat = w.halo.material as THREE.SpriteMaterial
    if (!active) {
      haloMat.color.set(w.type === 'special' ? CYAN : GOLD_BRIGHT)
      haloMat.opacity = w.baseHaloOpacity
      w.halo.scale.set(w.baseHaloScale, w.baseHaloScale, 1)
    } else if (hit) {
      haloMat.color.set(CYAN_BRIGHT)
      haloMat.opacity = 0.7
      const s = Math.max(w.baseHaloScale, w.radius * 4.4)
      w.halo.scale.set(s, s, 1)
    } else {
      haloMat.opacity = w.baseHaloOpacity * 0.12
    }
  })
}

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */

/** The part of the canvas that nothing covers: its size and how far its middle is from the canvas's. */
function freeArea() {
  const width = wrap.value?.clientWidth || 1
  const height = wrap.value?.clientHeight || 1
  const c = props.covered()
  coveredTop = c.top
  // A small landscape phone may have it all covered: then the whole canvas counts.
  const w = width - c.left - c.right
  const h = height - c.top - c.bottom
  const okW = w > 120
  const okH = h > 120
  return {
    width: okW ? w : width,
    height: okH ? h : height,
    x: okW ? (c.left - c.right) / 2 : 0,
    y: okH ? (c.top - c.bottom) / 2 : 0,
  }
}

function applyShift() {
  const el = wrap.value
  if (!camera || !el) return
  const w = el.clientWidth || 1
  const h = el.clientHeight || 1
  camera.setViewOffset(w, h, -shift.x, -shift.y, w, h)
}

function flyTo(target: THREE.Vector3, dir: THREE.Vector3, dist: number) {
  if (!camera || !controls || !clock) return
  const area = freeArea()
  camTween = {
    t0: clock.getElapsed(),
    dur: reduced ? 0.001 : 0.95,
    fromT: controls.target.clone(),
    toT: target.clone(),
    fromP: camera.position.clone(),
    toP: target.clone().add(dir.clone().normalize().multiplyScalar(dist)),
    fromShift: shift.clone(),
    toShift: new THREE.Vector2(area.x, area.y),
  }
}

/** Back to the whole system: from as near as shows every world with its name. */
function flyHome() {
  if (!camera || !wrap.value) return
  atHome = true
  const area = freeArea()
  // The wider the free part, the lower the eye: the orbits fill it as an ellipse.
  const rise = Math.asin(THREE.MathUtils.clamp((area.height / area.width) * 1.05, 0.5, 0.88))
  const sin = Math.sin(rise)
  const cos = Math.cos(rise)
  const px = (wrap.value.clientHeight || 1) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
  const worlds = [...worldObjs.values()]
  if (!worlds.length) return
  // Where the camera must look for a distance, or null when something would be left out.
  const lookAt = (dist: number): THREE.Vector2 | null => {
    for (let z = -30; z <= 40; z += 2) {
      let x0 = Infinity
      let x1 = -Infinity
      const fits = worlds.every((w) => {
        const dz = w.pos.z - z
        const depth = dist - dz * cos - w.pos.y * sin
        if (depth < 5) return false
        const k = px / depth
        const r = w.radius * (starWorld(w.name).reach ?? 1.1) * k
        const y = (dz * sin - w.pos.y * cos) * k
        const side = Math.max(r, (w.labelHalf * labelPx()) / LABEL_NAME_PX) / k
        x0 = Math.min(x0, w.pos.x - side)
        x1 = Math.max(x1, w.pos.x + side)
        return y - r - (w.labelTall * labelPx()) / LABEL_NAME_PX > -area.height / 2 && y + r + 8 < area.height / 2
      })
      if (!fits) continue
      const x = (x0 + x1) / 2
      const wide = worlds.every((w) => {
        const k = px / (dist - (w.pos.z - z) * cos - w.pos.y * sin)
        const side = Math.max(w.radius * (starWorld(w.name).reach ?? 1.1) * k, (w.labelHalf * labelPx()) / LABEL_NAME_PX)
        return Math.abs(w.pos.x - x) * k + side + 6 < area.width / 2
      })
      if (wide) return new THREE.Vector2(x, z)
    }
    return null
  }
  let dist = 40
  let at = lookAt(dist)
  while (!at && dist < 480) at = lookAt((dist += 4))
  flyTo(new THREE.Vector3(at?.x ?? 0, 0, at?.y ?? 0), new THREE.Vector3(0, sin, cos), dist)
}

/** Close enough to see the ground of a world, with its picture in full size. */
function flyToWorld(w: WorldObj) {
  if (!camera || !controls || !wrap.value) return
  atHome = false
  const dir = camera.position.clone().sub(controls.target)
  if (dir.lengthSq() < 1e-6) dir.set(0, 0.6, 1)
  dir.normalize()
  dir.y = THREE.MathUtils.clamp(dir.y, 0.25, 0.6)
  // The world with its ring takes about half of the free part.
  const area = freeArea()
  const share = Math.min(area.width, area.height) / (wrap.value.clientHeight || 1)
  const reach = w.radius * (starWorld(w.name).reach ?? 1.1)
  const dist = reach / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * share * 0.55)
  flyTo(w.pos, dir, THREE.MathUtils.clamp(dist, 9, 120))
  sharpen(w)
}

/** To the chosen world, or to the whole system when none is chosen. */
function reframe() {
  const w = worldObjs.get(props.selected)
  if (w) flyToWorld(w)
  else flyHome()
}

function sharpen(w: WorldObj) {
  const { art, shape } = starWorld(w.name)
  if (art && shape === 'sphere') dress((w.mesh as THREE.Mesh).material as THREE.MeshStandardMaterial, art, 2048)
}

function easeCubicOut(x: number) {
  return 1 - Math.pow(1 - x, 3)
}

/* ------------------------------------------------------------------ */
/* Input                                                               */
/* ------------------------------------------------------------------ */

function setNdc(e: PointerEvent) {
  if (!renderer) return
  const rect = renderer.domElement.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
  pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
}

function onPointerDown(e: PointerEvent) {
  downX = e.clientX
  downY = e.clientY
  downAt = performance.now()
}

function onPointerMove(e: PointerEvent) {
  setNdc(e)
  pointerDirty = true
}

/** The world under a point of the canvas: its globe, its name, or the nearest one a finger away. */
function worldAt(e: PointerEvent): string | null {
  if (!camera || !renderer) return null
  raycaster.setFromCamera(pointerNdc, camera)
  const hit = raycaster.intersectObjects(pickMeshes, false)[0]
  if (hit) return hit.object.userData.world as string
  const rect = renderer.domElement.getBoundingClientRect()
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  let near: string | null = null
  let best = e.pointerType === 'mouse' ? 0 : 24
  for (const w of worldObjs.values()) {
    const b = w.labelBox
    if (b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return w.name
    if (!best) continue
    const p = toScreen(w.pos)
    const d = p ? Math.hypot(p.x - x, p.y - y) : Infinity
    if (d < best) {
      best = d
      near = w.name
    }
  }
  return near
}

function onPointerUp(e: PointerEvent) {
  const dx = e.clientX - downX
  const dy = e.clientY - downY
  if (Math.hypot(dx, dy) > 7 || performance.now() - downAt > 700) return
  atHome = homeBeforePress
  setNdc(e)
  emit('select', worldAt(e))
}

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

/** Height of the names on the screen. */
function labelPx() {
  return (wrap.value?.clientWidth ?? 1000) < 700 ? 13 : 15
}

const projected = new THREE.Vector3()
/** A point of the scene in px of the canvas; null when it is behind the camera. */
function toScreen(p: THREE.Vector3): { x: number; y: number } | null {
  if (!camera || !wrap.value) return null
  projected.copy(p).project(camera)
  if (projected.z > 1) return null
  return { x: ((projected.x + 1) / 2) * wrap.value.clientWidth, y: ((1 - projected.y) / 2) * wrap.value.clientHeight }
}

const camUp = new THREE.Vector3()
const camDir = new THREE.Vector3()
const toWorld = new THREE.Vector3()
/** Which names give way when two of them meet: moons to planets, all to the one in use. */
function labelRank(w: WorldObj, hits: Set<string> | null) {
  if (w.name === props.selected) return 0
  if (hits?.has(w.name)) return 1
  return w.type === 'moon' ? 3 : 2
}

/** Keeps every name at one size on the screen, above its world, and hides those that find no free place. */
function placeLabels() {
  if (!camera || !wrap.value) return
  const px = (wrap.value.clientHeight || 1) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
  const scale = labelPx() / LABEL_NAME_PX
  const hits = Array.isArray(props.highlighted) ? new Set(props.highlighted) : null
  camUp.setFromMatrixColumn(camera.matrixWorld, 1)
  camera.getWorldDirection(camDir)
  const taken: NonNullable<WorldObj['labelBox']>[] = []
  const order = [...worldObjs.values()].sort((a, b) => labelRank(a, hits) - labelRank(b, hits) || b.t - a.t)
  for (const w of order) {
    w.labelBox = null
    w.label.visible = false
    const depth = toWorld.copy(w.pos).sub(camera.position).dot(camDir)
    const at = depth > 0 ? toScreen(w.pos) : null
    if (!at) continue
    const { art, shape } = starWorld(w.name)
    // Seen from above, a ring reaches higher on the screen than its planet.
    const ring = RINGS[art ?? '']?.outer ?? 0
    const above = w.radius * (shape === 'object' ? 1.25 : Math.max(1.08, ring * Math.abs(camDir.y)))
    const gap = (above * px) / depth
    const half = w.labelHalf * scale
    const tall = w.labelTall * scale
    // Over its world, or under it when another name is there.
    const box = [at.y - gap, at.y + gap + tall]
      .map((y1) => ({ x0: at.x - half, x1: at.x + half, y0: y1 - tall, y1 }))
      .find(
        (o) =>
          (o.y0 >= coveredTop || w.name === props.selected) &&
          !taken.some((b) => o.x0 < b.x1 + 4 && o.x1 > b.x0 - 4 && o.y0 < b.y1 && o.y1 > b.y0),
      )
    if (!box) continue
    taken.push(box)
    w.labelBox = box
    w.label.visible = true
    const unit = (scale * depth) / px
    w.label.position.copy(camUp).multiplyScalar(((at.y - box.y1) * depth) / px)
    w.label.scale.set(LABEL_W * unit, LABEL_H * unit, 1)
    ;(w.label.material as THREE.SpriteMaterial).opacity = hits && !hits.has(w.name) && w.name !== props.selected ? 0.3 : 1
  }
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

function init() {
  const canvas = canvasEl.value
  const el = wrap.value
  if (!canvas || !el) return

  reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  } catch {
    emit('unsupported')
    return
  }
  if (!renderer.getContext()) {
    emit('unsupported')
    return
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(el.clientWidth || 1, el.clientHeight || 1, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12

  scene = new THREE.Scene()
  scene.background = new THREE.Color('#05060d')

  camera = new THREE.PerspectiveCamera(50, (el.clientWidth || 1) / (el.clientHeight || 1), 0.1, 4000)
  camera.position.set(0, 184, 300)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.07
  // Helldivers-style: left-drag rotates, right-drag / two-finger pans across
  // the chart plane, wheel / pinch zooms. Target is re-clamped every frame.
  controls.enablePan = true
  controls.screenSpacePanning = false
  controls.minDistance = 5
  controls.maxDistance = 500
  controls.minPolarAngle = 0.2
  controls.maxPolarAngle = 1.45
  // No idle auto-rotation — the map stays still until the user drives it.
  controls.autoRotate = false
  controls.addEventListener('start', () => {
    camTween = null
    homeBeforePress = atHome
    atHome = false
    dragging = true
    if (renderer) renderer.domElement.style.cursor = 'grabbing'
  })
  controls.addEventListener('end', () => {
    dragging = false
    if (renderer) renderer.domElement.style.cursor = hovered ? 'pointer' : 'grab'
  })

  clock = new THREE.Timer()

  buildStarfield(scene)
  buildSystem(props.system)
  scene.add(new THREE.AmbientLight('#5a628c', 0.9))
  // The game shows every world lit, also the ones between the reader and the star.
  const lamp = new THREE.DirectionalLight('#ffffff', 1.15)
  lamp.position.set(-0.4, 0.8, 1)
  camera.add(lamp)
  scene.add(camera)

  const retMat = new THREE.SpriteMaterial({
    map: reticleTexture(),
    color: '#f4e2b4',
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    depthTest: false,
  })
  reticle = new THREE.Sprite(retMat)
  reticle.renderOrder = 11
  reticle.visible = false
  scene.add(reticle)

  canvas.style.cursor = 'grab'
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  document.addEventListener('visibilitychange', onVisibility)
  canvas.addEventListener('webglcontextlost', onContextLost as EventListener)
  canvas.addEventListener('webglcontextrestored', onContextRestored)

  resizeObs = new ResizeObserver(() => {
    if (!renderer || !camera || !el) return
    const w = el.clientWidth
    const h = el.clientHeight
    if (!w || !h) return
    // DPR changes when the window moves between displays or the user zooms
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    const area = freeArea()
    shift.set(area.x, area.y)
    applyShift()
    if (!fontLoaded) return
    // A phone that turns gets the other proportions.
    const before = orbitWidth
    setProportions()
    if (orbitWidth !== before) {
      buildSystem(props.system)
      buildWorlds(props.worlds)
      reframe()
    } else if (atHome) flyHome()
  })
  resizeObs.observe(el)

  // labels use Rajdhani — wait for it before the first world build, but don't
  // block the scene if the font never resolves
  const fontReady = document.fonts && document.fonts.load
    ? Promise.race([
        document.fonts.load("700 48px Rajdhani").catch(() => null),
        new Promise((r) => setTimeout(r, 1500)),
      ])
    : Promise.resolve(null)

  fontReady.then(() => {
    if (disposed) return
    fontLoaded = true
    buildWorlds(props.worlds)
    reframe()
    emit('ready')
    // onVisibility may already have started the loop during the font wait
    if (!raf) animate()
  })
}

function onVisibility() {
  if (document.hidden) {
    cancelAnimationFrame(raf)
    raf = 0
  } else if (!raf && !disposed) {
    if (clock) clock.update() // swallow the hidden-time delta
    animate()
  }
}

// Transient GPU context loss (sleep/wake, driver reset) is recoverable:
// preventDefault opts into restoration, we pause rendering and resume on
// restore. 'unsupported' stays reserved for renderer creation failure.
function onContextLost(e: Event) {
  e.preventDefault()
  cancelAnimationFrame(raf)
  raf = 0
}

function onContextRestored() {
  if (!disposed && !raf) {
    if (clock) clock.update()
    animate()
  }
}

function animate() {
  if (disposed || !renderer || !scene || !camera || !controls || !clock) return
  raf = requestAnimationFrame(animate)
  clock.update()
  const dt = Math.min(clock.getDelta(), 0.1)
  const t = clock.getElapsed()

  // camera tween
  if (camTween) {
    movesUntil = t + 5
    const k = Math.min((t - camTween.t0) / camTween.dur, 1)
    const e = easeCubicOut(k)
    controls.target.lerpVectors(camTween.fromT, camTween.toT, e)
    camera.position.lerpVectors(camTween.fromP, camTween.toP, e)
    shift.lerpVectors(camTween.fromShift, camTween.toShift, e)
    applyShift()
    if (k >= 1) camTween = null
  }

  controls.update()

  // keep the pan target on the chart (never lost in deep space)
  const tgt = controls.target
  const planar = Math.hypot(tgt.x, tgt.z)
  if (planar > 135) {
    const k = 135 / planar
    tgt.x *= k
    tgt.z *= k
  }
  tgt.y = THREE.MathUtils.clamp(tgt.y, -30, 30)

  // ambient life
  if (!reduced && t < movesUntil) {
    worldObjs.forEach((w) => {
      w.mesh.rotation.y += dt * w.spin
    })
    if (sunCore) {
      const p = 1 + Math.sin(t * 1.4) * 0.05
      sunCore.scale.set(sunCoreSize * p, sunCoreSize * p, 1)
    }
    if (reticle && reticle.visible) {
      const mat = reticle.material as THREE.SpriteMaterial
      mat.rotation += dt * 0.5
      mat.opacity = 0.75 + Math.sin(t * 3) * 0.2
    }
  }

  camera.updateMatrixWorld()
  placeLabels()

  // hover picking (only when the pointer actually moved)
  if (pointerDirty && !dragging) {
    pointerDirty = false
    raycaster.setFromCamera(pointerNdc, camera)
    const hits = raycaster.intersectObjects(pickMeshes, false)
    const name = hits.length ? (hits[0]!.object.userData.world as string) : ''
    if (name !== hovered) {
      hovered = name
      renderer.domElement.style.cursor = name ? 'pointer' : 'grab'
    }
  }

  renderer.render(scene, camera)
}

function disposeObject(root: THREE.Object3D) {
  // per-world label textures are unique and must be freed; textures in
  // texCache are shared across worlds and are freed once, in dispose()
  const shared = new Set(texCache.values())
  root.traverse((obj: any) => {
    if (obj.geometry) obj.geometry.dispose()
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
    for (const m of mats) {
      if (m.map && !shared.has(m.map)) m.map.dispose()
      m.dispose()
    }
  })
}

function dispose() {
  disposed = true
  cancelAnimationFrame(raf)
  raf = 0
  document.removeEventListener('visibilitychange', onVisibility)
  if (resizeObs) {
    resizeObs.disconnect()
    resizeObs = null
  }
  const canvas = canvasEl.value
  if (canvas) {
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointermove', onPointerMove)
    canvas.removeEventListener('pointerup', onPointerUp)
    canvas.removeEventListener('webglcontextlost', onContextLost as EventListener)
    canvas.removeEventListener('webglcontextrestored', onContextRestored)
  }
  if (controls) {
    controls.dispose()
    controls = null
  }
  if (scene) {
    disposeObject(scene)
    scene = null
  }
  texCache.forEach((t) => t.dispose())
  texCache.clear()
  worldObjs.clear()
  pickMeshes.length = 0
  if (renderer) {
    renderer.dispose()
    renderer = null
  }
  camera = null
  clock = null
  envGroup = null
  worldsGroup = null
  connectorsGroup = null
  reticle = null
  sunCore = null
}

onMounted(async () => {
  // Nuxt renders .client components one tick after mount — template refs are
  // not populated until then.
  await nextTick()
  if (!canvasEl.value) await nextTick()
  if (!disposed) init()
})

onBeforeUnmount(() => {
  dispose()
})

watch(
  () => props.worlds,
  (w) => {
    if (disposed || !scene || !fontLoaded) return
    buildWorlds(w)
    if (atHome) flyHome()
  },
  { flush: 'post' },
)

watch(
  () => props.system,
  (system) => {
    if (disposed || !scene) return
    buildSystem(system)
    if (!fontLoaded) return // the first build is still to come
    buildWorlds(props.worlds)
    if (camera && controls && !reduced) camera.position.sub(controls.target).multiplyScalar(1.8).add(controls.target)
    reframe() // the watcher of `selected` may have run before its world was built
  },
  { flush: 'post' }, // the page has drawn its panel: covered() measures it
)

watch(
  () => props.selected,
  (name) => {
    if (disposed) return
    applySelection(name)
    reframe()
  },
  { flush: 'post' },
)

watch(
  () => props.highlighted,
  (list) => {
    if (disposed) return
    applyHighlight(list)
    if (atHome) flyHome() // the list of finds covers a part of the map
  },
  { flush: 'post' },
)
</script>

<style scoped>
.scg {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
.scg__canvas {
  width: 100%;
  height: 100%;
  display: block;
  touch-action: none;
}
</style>
