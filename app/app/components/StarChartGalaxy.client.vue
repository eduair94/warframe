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
import { starSystemOf, starWorld, STAR_WORLDS, type StarSystem, type StarWorld } from '~/utils/starSystems'

export interface GalaxyWorld {
  name: string
  value: number
  nodeCount: number
  /** value / maxValue across all worlds, in [0,1] */
  t: number
}

const props = defineProps<{
  worlds: GalaxyWorld[]
  selected: string
  /** item-search mode: world names that drop the searched item (null = off) */
  highlighted: string[] | null
  system: StarSystem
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
function around(angle: number, r: number, y: number): THREE.Vector3 {
  const a = (angle * Math.PI) / 180
  return new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a))
}
function planetPos(w: StarWorld): THREE.Vector3 {
  return around(w.angle, orbitRadius(w.orbit!), yJitter(w.orbit!))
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
let clock: THREE.Clock | null = null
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
/** The view of a whole system: what the camera looks at and from how far. */
const HOME: Record<StarSystem, { target: THREE.Vector3; from: THREE.Vector3 }> = {
  origin: { target: ORIGIN, from: new THREE.Vector3(0, 84, 136) },
  tau: { target: new THREE.Vector3(13, 0, 15), from: new THREE.Vector3(0, 42, 84) },
}

interface CamTween {
  t0: number
  dur: number
  fromT: THREE.Vector3
  toT: THREE.Vector3
  fromP: THREE.Vector3
  toP: THREE.Vector3
}
let camTween: CamTween | null = null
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

/** Two-line world label: NAME / value readout. */
function labelTexture(name: string, sub: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 192
  const ctx = c.getContext('2d')!
  ctx.textAlign = 'center'
  ctx.shadowColor = 'rgba(3,4,10,0.95)'
  ctx.shadowBlur = 14
  let size = 46
  ctx.font = `600 ${size}px Rajdhani, 'Segoe UI', sans-serif`
  const label = name.toUpperCase()
  while (size > 26 && ctx.measureText(label).width > 470) {
    size -= 2
    ctx.font = `600 ${size}px Rajdhani, 'Segoe UI', sans-serif`
  }
  ctx.fillStyle = color
  ctx.fillText(label, 256, 86)
  ctx.font = `600 30px Rajdhani, 'Segoe UI', sans-serif`
  ctx.fillStyle = GOLD_BRIGHT
  ctx.fillText(sub, 256, 132)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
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
  const mat = new THREE.LineBasicMaterial({ color: '#8b7a4e', transparent: true, opacity: 0.06 })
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
  const spokeMat = new THREE.LineBasicMaterial({ color: '#8b7a4e', transparent: true, opacity: 0.04 })
  s.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(spokes), spokeMat))
}

function buildOrbitRing(parent: THREE.Object3D, r: number, y: number, color: string, opacity: number) {
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= 160; i++) {
    const a = (i / 160) * Math.PI * 2
    pts.push(new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a)))
  }
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity })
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
  if (envGroup) {
    scene.remove(envGroup)
    disposeObject(envGroup)
  }
  envGroup = new THREE.Group()
  scene.add(envGroup)
  buildNebulae(envGroup, system)
  buildCloud(envGroup, system)
  buildChartGrid(envGroup)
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

function makeLabel(name: string, sub: string, color: string, radius: number): THREE.Sprite {
  const tex = labelTexture(name, sub, color)
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  })
  const sp = new THREE.Sprite(mat)
  // base aspect only — the animate loop rescales labels each frame so they
  // keep a constant on-screen size at any zoom (Helldivers-style readouts)
  sp.scale.set(12, 12 * (192 / 512), 1)
  sp.position.set(0, radius * 1.3 + 2.4, 0)
  sp.renderOrder = 12
  return sp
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

function makeGlobe(group: THREE.Group, geo: THREE.BufferGeometry, w: StarWorld, t: number): THREE.Mesh {
  const color = w.color ?? '#8a8a96'
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 1,
    metalness: 0,
    emissive: color,
    emissiveIntensity: 0.16 + t * 0.14,
  })
  const globe = new THREE.Mesh(geo, mat)
  globe.scale.setScalar(w.size)
  group.add(makeRim(geo, color, w.size))
  if (w.art) {
    dress(mat, w.art, 512)
    if (RINGS[w.art]) group.add(makeRing(w.art, w.size))
    if (w.art === 'lua') group.add(makeArcs(w.size))
  }
  return globe
}

/** A place that is not a globe: its picture, or an Orokin diamond when it has none. */
function makeZone(w: StarWorld, t: number): THREE.Object3D {
  if (w.art) {
    const mat = new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthWrite: false })
    const sp = new THREE.Sprite(mat)
    sp.scale.setScalar(w.size * 2.6)
    sp.renderOrder = 6
    picture(`/img/worlds/${w.art}.webp`, (tex) => {
      mat.map = tex
      mat.opacity = 1
      mat.needsUpdate = true
    })
    return sp
  }
  const geo = new THREE.OctahedronGeometry(w.size * 0.7, 0)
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
      new THREE.LineBasicMaterial({ color: CYAN_BRIGHT, transparent: true, opacity: 0.85 }),
    ),
  )
  return m
}

function buildWorlds(all: GalaxyWorld[]) {
  const worlds = all.filter((w) => starSystemOf(w.name) === props.system)
  if (!scene || !all.length) return
  const sig = `${props.system}|` + worlds.map((w) => `${w.name}:${Math.round(w.value * 10)}`).join('|')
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
    const radius = cfg.size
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
      pos = around(cfg.angle, parent.size * (RINGS[parent.art!] ? 2.3 : 1.7) + radius + 1.6, 1.4).add(ppos)
      const lineMat = new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.22 })
      connectorsGroup!.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([ppos, pos]), lineMat))
    } else {
      // Void zones & anything the API adds later: the outer ring.
      type = 'special'
      const idx = zones.indexOf(w)
      pos = around(-20 - (idx * 360) / zones.length, props.system === 'tau' ? 62 : SPECIAL_RING_R, idx % 2 === 0 ? 3 : -3)
    }
    const mesh = cfg.shape === 'sphere' ? makeGlobe(group, sphereGeo, cfg, w.t) : makeZone(cfg, w.t)
    const labelColor = type === 'special' ? CYAN_BRIGHT : '#eef1f8'

    const haloColor = type === 'special' ? CYAN : GOLD_BRIGHT
    const baseHaloScale = radius * 3.4 + w.t * 9
    const baseHaloOpacity = 0.12 + 0.8 * w.t
    const halo = makeHalo(haloColor, baseHaloScale, baseHaloOpacity)
    const label = makeLabel(w.name, `${fmtPlat(w.value)} P / DROP`, labelColor, radius)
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
    const s = Math.max(w.radius * 3.6, 4.6)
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
    const labelMat = w.label.material as THREE.SpriteMaterial
    if (!active) {
      haloMat.color.set(w.type === 'special' ? CYAN : GOLD_BRIGHT)
      haloMat.opacity = w.baseHaloOpacity
      w.halo.scale.set(w.baseHaloScale, w.baseHaloScale, 1)
      labelMat.opacity = 1
    } else if (hit) {
      haloMat.color.set(CYAN_BRIGHT)
      haloMat.opacity = 0.7
      const s = Math.max(w.baseHaloScale, w.radius * 4.4)
      w.halo.scale.set(s, s, 1)
      labelMat.opacity = 1
    } else {
      haloMat.opacity = w.baseHaloOpacity * 0.12
      labelMat.opacity = 0.16
    }
  })
}

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */

function flyTo(target: THREE.Vector3, dist: number) {
  if (!camera || !controls || !clock) return
  const dir = camera.position.clone().sub(controls.target)
  if (dir.lengthSq() < 1e-6) dir.set(0, 0.6, 1)
  dir.normalize()
  if (dir.y < 0.25) {
    dir.y = 0.25
    dir.normalize()
  }
  const toP = target.clone().add(dir.multiplyScalar(dist))
  camTween = {
    t0: clock.elapsedTime,
    dur: reduced ? 0.001 : 0.95,
    fromT: controls.target.clone(),
    toT: target.clone(),
    fromP: camera.position.clone(),
    toP,
  }
}

/** Back to the whole system. On an upright screen that is from further away. */
function flyHome() {
  const { target, from } = HOME[props.system]
  const aspect = camera ? camera.aspect : 1
  flyTo(target, from.length() * (aspect < 1 ? Math.min(1.7, 1 / aspect ** 0.8) : 1))
}

/** Close enough to see the ground of a world, with its picture in full size. */
function flyToWorld(w: WorldObj) {
  flyTo(w.pos, THREE.MathUtils.clamp(w.radius * 7.5, 13, 60))
  sharpen(w)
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

function onPointerUp(e: PointerEvent) {
  const dx = e.clientX - downX
  const dy = e.clientY - downY
  if (Math.hypot(dx, dy) > 7 || performance.now() - downAt > 700) return
  setNdc(e)
  if (!camera) return
  raycaster.setFromCamera(pointerNdc, camera)
  const hits = raycaster.intersectObjects(pickMeshes, false)
  const name = hits.length ? (hits[0]!.object.userData.world as string) : null
  emit('select', name)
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
  const { target, from } = HOME[props.system]
  camera.position.copy(from).multiplyScalar(2.2).add(target)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.07
  // Helldivers-style: left-drag rotates, right-drag / two-finger pans across
  // the chart plane, wheel / pinch zooms. Target is re-clamped every frame.
  controls.enablePan = true
  controls.screenSpacePanning = false
  controls.minDistance = 5
  controls.maxDistance = 360
  controls.minPolarAngle = 0.2
  controls.maxPolarAngle = 1.45
  // No idle auto-rotation — the map stays still until the user drives it.
  controls.autoRotate = false
  controls.addEventListener('start', () => {
    camTween = null
    dragging = true
    if (renderer) renderer.domElement.style.cursor = 'grabbing'
  })
  controls.addEventListener('end', () => {
    dragging = false
    if (renderer) renderer.domElement.style.cursor = hovered ? 'pointer' : 'grab'
  })

  clock = new THREE.Clock()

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
    camera.updateProjectionMatrix()
  })
  resizeObs.observe(el)

  // labels use Rajdhani — wait for it before the first world build, but don't
  // block the scene if the font never resolves
  const fontReady = document.fonts && document.fonts.load
    ? Promise.race([
        document.fonts.load("600 46px Rajdhani").catch(() => null),
        new Promise((r) => setTimeout(r, 1500)),
      ])
    : Promise.resolve(null)

  fontReady.then(() => {
    if (disposed) return
    fontLoaded = true
    buildWorlds(props.worlds)
    const chosen = props.selected ? worldObjs.get(props.selected) : undefined
    if (chosen) flyToWorld(chosen)
    else flyHome()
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
    if (clock) clock.getDelta() // swallow the hidden-time delta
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
    if (clock) clock.getDelta()
    animate()
  }
}

function animate() {
  if (disposed || !renderer || !scene || !camera || !controls || !clock) return
  raf = requestAnimationFrame(animate)
  const dt = Math.min(clock.getDelta(), 0.1)
  const t = clock.elapsedTime

  // camera tween
  if (camTween) {
    movesUntil = t + 5
    const k = Math.min((t - camTween.t0) / camTween.dur, 1)
    const e = easeCubicOut(k)
    controls.target.lerpVectors(camTween.fromT, camTween.toT, e)
    camera.position.lerpVectors(camTween.fromP, camTween.toP, e)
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

  // labels: constant screen size (scale ∝ distance) + distance fade
  const highlightActive = Array.isArray(props.highlighted)
  worldObjs.forEach((w) => {
    const d = camera!.position.distanceTo(w.pos)
    const s = THREE.MathUtils.clamp(d * 0.085, 3.2, 16)
    w.label.scale.set(s, s * (192 / 512), 1)
    if (!highlightActive) {
      const mat = w.label.material as THREE.SpriteMaterial
      mat.opacity = THREE.MathUtils.clamp(1.35 - d / 420, 0.5, 1)
    }
  })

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
    if (!disposed && scene && fontLoaded) buildWorlds(w)
  },
)

// Before the one of `selected`: a world of the other system is built when it is looked for.
watch(
  () => props.system,
  (system) => {
    if (disposed || !scene) return
    buildSystem(system)
    if (!fontLoaded) return // the first build is still to come
    buildWorlds(props.worlds)
    if (camera && controls && !reduced) camera.position.sub(controls.target).multiplyScalar(1.8).add(controls.target)
    flyHome()
  },
)

watch(
  () => props.selected,
  (name) => {
    if (disposed) return
    applySelection(name)
    const w = name ? worldObjs.get(name) : undefined
    if (w) flyToWorld(w)
    else flyHome()
  },
)

watch(
  () => props.highlighted,
  (list) => {
    if (!disposed) applyHighlight(list)
  },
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
