import { STATIONS } from './data'
import { fbm } from './game/textures'

/* The layout of the map: one road, with a building for each part of the résumé. */

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** The road runs north to south and wanders a little from side to side. */
export const laneX = (z: number) => 4 * Math.sin(z * 0.05)
export const LANE = { zMin: -72, zMax: 58 }

export const START = { x: laneX(52), z: 52 }
export const LAKE = { x: 165, z: 20, r: 78 }
/** How far from the centre you can walk. The hills start just beyond. */
export const WORLD_RADIUS = 88

export type BuildingSpec = {
  id: string
  sign: string
  x: number
  z: number
  rot: number
  /** Width along the road, and depth back from it. */
  w: number
  d: number
  floors: number
  roof: 'pitched' | 'flat'
  finish: 'plaster' | 'brick' | 'concrete'
  color: string
  /** Distance from the centre of the building to the middle of the road. */
  setback: number
}

/* One entry per résumé section, in visiting order. */
const PLANS: Pick<BuildingSpec, 'w' | 'd' | 'floors' | 'roof' | 'finish' | 'color'>[] = [
  { w: 10, d: 8, floors: 2, roof: 'pitched', finish: 'plaster', color: '#e9dfc8' },
  { w: 10.5, d: 9, floors: 3, roof: 'flat', finish: 'plaster', color: '#d8c79a' },
  { w: 11, d: 8, floors: 1, roof: 'flat', finish: 'concrete', color: '#c9c6bd' },
  { w: 9.5, d: 8, floors: 2, roof: 'flat', finish: 'brick', color: '#d9b9a6' },
  { w: 11, d: 9, floors: 3, roof: 'flat', finish: 'plaster', color: '#b9c9cf' },
  { w: 10, d: 8.5, floors: 2, roof: 'pitched', finish: 'plaster', color: '#dcc3ad' },
  { w: 10, d: 8, floors: 1, roof: 'pitched', finish: 'brick', color: '#cfae9c' },
  { w: 10.5, d: 9, floors: 3, roof: 'flat', finish: 'concrete', color: '#bdbab0' },
  { w: 10, d: 8, floors: 2, roof: 'flat', finish: 'plaster', color: '#cfd3b8' },
  { w: 9.5, d: 8, floors: 2, roof: 'pitched', finish: 'plaster', color: '#e6d6c4' },
]

export const BUILDINGS: BuildingSpec[] = STATIONS.map((s, i) => {
  const plan = PLANS[i % PLANS.length]
  const row = Math.floor(i / 2)
  const side = i % 2 === 0 ? -1 : 1
  const z = 30 - row * 21 + (side > 0 ? 6 : 0)
  const setback = 10 + plan.d / 2 + ((i * 17) % 3) * 0.8
  return {
    ...plan,
    id: s.id,
    sign: s.sign,
    x: laneX(z) + side * setback,
    z,
    rot: (side < 0 ? Math.PI / 2 : -Math.PI / 2) + (((i * 13) % 5) - 2) * 0.02,
    setback,
  }
})

/** The shooting range behind each building: how far back the targets and the earth bank are. */
export const RANGE = { targets: [[-3, 15], [0, 19], [3, 23]] as [number, number][], berm: 27, bench: 4 }

/** Building-local coordinates (x along the front wall, z out through the door) to world. */
export function toWorld(b: BuildingSpec, lx: number, lz: number): [number, number] {
  const c = Math.cos(b.rot)
  const s = Math.sin(b.rot)
  return [b.x + lx * c + lz * s, b.z - lx * s + lz * c]
}

export function toLocal(b: BuildingSpec, x: number, z: number): [number, number] {
  const c = Math.cos(b.rot)
  const s = Math.sin(b.rot)
  const dx = x - b.x
  const dz = z - b.z
  return [dx * c - dz * s, dx * s + dz * c]
}

/** Just outside the front door: where the compass and minimap point you. */
export const doorPoint = (b: BuildingSpec) => toWorld(b, 0, b.d / 2 + 1.5)

/** True when a point is within the walls of a building (on any floor, or its balcony). */
export function isInside(b: BuildingSpec, x: number, z: number) {
  const [lx, lz] = toLocal(b, x, z)
  return Math.abs(lx) < b.w / 2 && lz > -b.d / 2 && lz < b.d / 2 + (b.floors > 1 ? 1.4 : 0)
}

/** Distance from a point to the outside of a building's walls (0 when inside). */
export function footprintDistance(b: BuildingSpec, x: number, z: number) {
  const [lx, lz] = toLocal(b, x, z)
  return Math.hypot(Math.max(Math.abs(lx) - b.w / 2, 0), Math.max(Math.abs(lz) - b.d / 2, 0))
}

/** How worn down to bare earth the ground is at a point, from 0 (grass) to 1 (dirt). */
export function dirtAmount(x: number, z: number) {
  let a = 0
  if (z > LANE.zMin - 5 && z < LANE.zMax + 5) {
    const ends = smoothstep(LANE.zMin - 5, LANE.zMin, z) * (1 - smoothstep(LANE.zMax, LANE.zMax + 5, z))
    a = Math.max(a, (1 - smoothstep(2.4, 4.2, Math.abs(x - laneX(z)))) * ends)
  }
  for (const b of BUILDINGS) {
    const [lx, lz] = toLocal(b, x, z)
    if (Math.abs(lx) > b.w + 2 || Math.abs(lz) > b.setback + 2) continue
    if (lz > b.d / 2 - 0.5 && lz < b.setback) a = Math.max(a, 1 - smoothstep(0.9, 2, Math.abs(lx)))
    a = Math.max(a, 0.85 * (1 - smoothstep(0.6, 2.6, footprintDistance(b, x, z))))
  }
  a = Math.max(a, 1 - smoothstep(5, 9, Math.hypot(x - START.x, z - START.z)))
  if (a > 0.02 && a < 0.98) a = Math.min(1, Math.max(0, a + (fbm(x / 2.5, z / 2.5, 7, 3) - 0.5) * 0.5))
  return a
}

/** Flat where you can walk; hills, then mountains, beyond; a basin for the lake. */
export function terrainHeight(x: number, z: number) {
  const r = Math.hypot(x, z)
  let h = 0
  const hills = smoothstep(96, 230, r)
  if (hills > 0) h += hills * (4 + fbm(x / 80, z / 80, 3, 4) * 42)
  const peaks = smoothstep(250, 430, r)
  if (peaks > 0) h += peaks * (40 + fbm(x / 120, z / 120, 17, 5) * 170)
  const lake = 1 - smoothstep(LAKE.r - 22, LAKE.r + 14, Math.hypot(x - LAKE.x, z - LAKE.z))
  if (lake > 0) h = h * (1 - lake) - 3.5 * lake
  return h
}

/** True where something can be planted: not on the road, a building, or the start. */
export function isOpenGround(x: number, z: number, buildingGap = 3.5, laneGap = 6) {
  if (z > LANE.zMin - 3 && z < LANE.zMax + 3 && Math.abs(x - laneX(z)) < laneGap) return false
  if (BUILDINGS.some((b) => footprintDistance(b, x, z) < buildingGap)) return false
  if (
    BUILDINGS.some((b) => {
      const [lx, lz] = toLocal(b, x, z)
      return lz > 0 && lz < b.setback && Math.abs(lx) < 3.5
    })
  )
    return false
  if (
    BUILDINGS.some((b) => {
      const [lx, lz] = toLocal(b, x, z)
      return lz < 0 && lz > -(b.d / 2 + RANGE.berm + 3) && Math.abs(lx) < 9
    })
  )
    return false
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 4) return false
  if (Math.hypot(x - START.x, z - START.z) < 8) return false
  return true
}

export function rng(seed: number) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

export function scatter(count: number, seed: number, gap: number, radius: number, ok: (x: number, z: number) => boolean) {
  const rnd = rng(seed)
  const out: [number, number][] = []
  for (let tries = 0; out.length < count && tries < count * 80; tries++) {
    const a = rnd() * Math.PI * 2
    const r = Math.sqrt(rnd()) * radius
    const x = Math.sin(a) * r
    const z = Math.cos(a) * r
    if (!ok(x, z)) continue
    if (gap > 0 && out.some(([ox, oz]) => Math.hypot(x - ox, z - oz) < gap)) continue
    out.push([x, z])
  }
  return out
}

/** Trees you can walk among: x, z and size. */
export const TREES: [number, number, number][] = scatter(64, 11, 7.5, 112, (x, z) => isOpenGround(x, z, 6, 9)).map(
  ([x, z], i): [number, number, number] => [x, z, 0.85 + ((i * 7919) % 100) / 170],
)

export const ROCKS = scatter(22, 29, 9, 110, (x, z) => isOpenGround(x, z, 4, 7) && TREES.every((t) => Math.hypot(x - t[0], z - t[1]) > 4))
