import type { BuildingSpec } from '../village'

/* Works out every wall, floor, stair and balcony of a building from its plan.
   Everything is in the building's own coordinates: x along the front wall,
   z out through the front door, y up. */

export type Mat = 'wall' | 'floor' | 'roof' | 'wood' | 'trim' | 'band' | 'glass'

/** A solid block: centre and size. */
export type Box = { p: [number, number, number]; s: [number, number, number]; m: Mat }
/** A block tilted about the x axis (roof slopes, the hidden ramp under each staircase). */
export type Slant = Box & { rotX: number; hidden?: boolean }
/** A block turned about the y axis, with no collision (open doors). */
export type Decor = Box & { rotY: number }

export const WALL = 0.22
export const BASE = 0.3
/** Floor-to-floor height: 3 m of room plus a 0.2 m slab. */
export const STOREY = 3.2
const ROOM = 3

type Opening = { a: number; b: number; y0: number; y1: number }
const door = (c: number, w = 1.25): Opening => ({ a: c - w / 2, b: c + w / 2, y0: 0, y1: 2.15 })
const windowAt = (c: number, w = 1.35): Opening => ({ a: c - w / 2, b: c + w / 2, y0: 0.95, y1: 2.2 })

export function buildParts(spec: BuildingSpec) {
  const { w, d, floors } = spec
  const boxes: Box[] = []
  const slants: Slant[] = []
  const decor: Decor[] = []

  const box = (m: Mat, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    if (x1 - x0 < 0.01 || y1 - y0 < 0.01 || z1 - z0 < 0.01) return
    boxes.push({ m, p: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], s: [x1 - x0, y1 - y0, z1 - z0] })
  }

  /** A wall running along x (alongX) or along z, with door and window openings cut out. */
  const wall = (alongX: boolean, at: number, from: number, to: number, y: number, h: number, openings: Opening[] = []) => {
    const put = (a: number, b: number, y0: number, y1: number) =>
      alongX ? box('wall', a, b, y + y0, y + y1, at - WALL / 2, at + WALL / 2) : box('wall', at - WALL / 2, at + WALL / 2, y + y0, y + y1, a, b)
    /* a bar of trim or a pane of glass set into an opening; none of it blocks you */
    const fit = (m: Mat, a: number, b: number, y0: number, y1: number, depth: number) => {
      const s: [number, number, number] = alongX ? [b - a, y1 - y0, depth] : [depth, y1 - y0, b - a]
      const p: [number, number, number] = alongX ? [(a + b) / 2, y + (y0 + y1) / 2, at] : [at, y + (y0 + y1) / 2, (a + b) / 2]
      decor.push({ m, p, s, rotY: 0 })
    }
    let cursor = from
    for (const o of [...openings].sort((p, q) => p.a - q.a)) {
      put(cursor, o.a, 0, h)
      put(o.a, o.b, 0, o.y0)
      put(o.a, o.b, o.y1, h)
      cursor = o.b
      const deep = WALL + 0.07
      fit('trim', o.a, o.a + 0.06, o.y0, o.y1, deep)
      fit('trim', o.b - 0.06, o.b, o.y0, o.y1, deep)
      fit('trim', o.a, o.b, o.y1 - 0.06, o.y1, deep)
      if (o.y0 > 0) {
        /* a window: a sill that sticks out, glazing bars, and the glass itself */
        fit('trim', o.a - 0.06, o.b + 0.06, o.y0 - 0.05, o.y0 + 0.02, WALL + 0.2)
        const mid = (o.a + o.b) / 2
        fit('trim', mid - 0.02, mid + 0.02, o.y0, o.y1, 0.05)
        fit('trim', o.a, o.b, (o.y0 + o.y1) / 2 - 0.02, (o.y0 + o.y1) / 2 + 0.02, 0.05)
        fit('glass', o.a + 0.05, o.b - 0.05, o.y0, o.y1 - 0.05, 0.016)
      }
    }
    put(cursor, to, 0, h)
  }

  /* the staircase runs up the left wall, from near the front to a landing at the back */
  const stairW = 1.15
  const run = 4.2
  const xl = -w / 2 + WALL
  const xr = xl + stairW
  const zTop = -d / 2 + WALL + 1.25
  const zBottom = zTop + run
  const holeEnd = zBottom - 0.55

  /* ground: a raised concrete base and a step up to the door */
  box('floor', -w / 2 - 0.2, w / 2 + 0.2, 0, BASE, -d / 2 - 0.2, d / 2 + 0.2)
  box('floor', -1, 1, 0, BASE / 2, d / 2 + 0.2, d / 2 + 1)

  for (let k = 0; k < floors; k++) {
    const y = BASE + k * STOREY
    const top = k === floors - 1

    /* outside walls run the full height of the storey, past the edge of the slab above */
    wall(true, d / 2 - WALL / 2, -w / 2, w / 2, y, STOREY, [windowAt(-w * 0.31), door(0), windowAt(w * 0.31)])
    wall(true, -d / 2 + WALL / 2, -w / 2, w / 2, y, STOREY, [windowAt(-w * 0.22), windowAt(w * 0.26)])
    wall(false, -w / 2 + WALL / 2, -d / 2 + WALL, d / 2 - WALL, y, STOREY, top ? [windowAt(d * 0.12)] : [])
    wall(false, w / 2 - WALL / 2, -d / 2 + WALL, d / 2 - WALL, y, STOREY, [windowAt(-d * 0.18), windowAt(d * 0.2)])

    /* one inside wall with a doorway, leaving a passage beside the stairs */
    const px = xr + 1.5
    wall(true, -0.35, px, w / 2 - WALL, y, ROOM, [door(px + 1.1, 1.15)])

    /* the slab overhead, with a hole where the stairs come up */
    const sy0 = y + ROOM
    const sy1 = y + STOREY
    if (top) {
      const over = spec.roof === 'flat' ? 0.25 : 0
      box('floor', -w / 2 - over, w / 2 + over, sy0, sy1, -d / 2 - over, d / 2 + over)
    } else {
      box('floor', -w / 2, w / 2, sy0, sy1, -d / 2, zTop)
      box('floor', -w / 2, w / 2, sy0, sy1, holeEnd, d / 2)
      box('floor', xr + 0.08, w / 2, sy0, sy1, zTop, holeEnd)

      /* stairs: treads on a sloping concrete slab, open underneath so flights can stack,
         with a smooth hidden ramp to walk on */
      const STEPS = 14
      const riser = STOREY / STEPS
      const tread = run / STEPS
      for (let i = 0; i < STEPS; i++) {
        const z1 = zBottom - i * tread
        const y1 = y + (i + 1) * riser
        decor.push({ m: 'floor', rotY: 0, p: [(xl + xr) / 2, y1 - (i === 0 ? riser / 2 : riser), z1 - tread / 2], s: [stairW, i === 0 ? riser : riser * 2, tread] })
      }
      const angle = Math.atan2(STOREY, run)
      const flight = Math.hypot(run, STOREY)
      const slab = 0.14
      slants.push({
        m: 'floor',
        p: [(xl + xr) / 2, y + STOREY / 2 - riser - slab / 2 / Math.cos(angle), (zTop + zBottom) / 2],
        s: [stairW, slab, flight],
        rotX: angle,
      })
      const thick = 0.12
      slants.push({
        m: 'floor',
        hidden: true,
        p: [(xl + xr) / 2, y + STOREY / 2 - thick / Math.cos(angle) + 0.12, (zTop + zBottom) / 2],
        s: [stairW, thick * 2, flight],
        rotX: angle,
      })
    }

    /* upper floors get a balcony with a solid parapet */
    if (k > 0) {
      const bw = w * 0.3
      const z0 = d / 2
      const z1 = d / 2 + 1.4
      box('floor', -bw, bw, y - 0.16, y, z0, z1)
      box('wall', -bw, bw, y, y + 1, z1 - 0.1, z1)
      box('wall', -bw, -bw + 0.1, y, y + 1, z0, z1 - 0.1)
      box('wall', bw - 0.1, bw, y, y + 1, z0, z1 - 0.1)
    }
  }

  /* a darker painted band round the foot of the walls, broken at the front door */
  const skirt = 0.95
  const out = 0.025
  const band = (x0: number, x1: number, z0: number, z1: number) =>
    decor.push({ m: 'band', rotY: 0, p: [(x0 + x1) / 2, BASE + skirt / 2, (z0 + z1) / 2], s: [x1 - x0, skirt, z1 - z0] })
  band(-w / 2 - out, -0.63, d / 2, d / 2 + out)
  band(0.63, w / 2 + out, d / 2, d / 2 + out)
  band(-w / 2 - out, w / 2 + out, -d / 2 - out, -d / 2)
  band(-w / 2 - out, -w / 2, -d / 2, d / 2)
  band(w / 2, w / 2 + out, -d / 2, d / 2)

  /* air-conditioning units on the back wall of the upper floors */
  for (let k = 1; k < floors; k++) {
    decor.push({ m: 'trim', rotY: 0, p: [-w * 0.02, BASE + k * STOREY + 0.55, -d / 2 - 0.2], s: [0.9, 0.6, 0.36] })
  }

  const roofY = BASE + floors * STOREY
  let gable: { rise: number; half: number } | null = null
  if (spec.roof === 'flat') {
    const o = 0.25
    const h = 0.55
    box('wall', -w / 2 - o, w / 2 + o, roofY, roofY + h, d / 2 + o - WALL, d / 2 + o)
    box('wall', -w / 2 - o, w / 2 + o, roofY, roofY + h, -d / 2 - o, -d / 2 - o + WALL)
    box('wall', -w / 2 - o, -w / 2 - o + WALL, roofY, roofY + h, -d / 2 - o + WALL, d / 2 + o - WALL)
    box('wall', w / 2 + o - WALL, w / 2 + o, roofY, roofY + h, -d / 2 - o + WALL, d / 2 + o - WALL)
  } else {
    const half = d / 2 + 0.7
    const rise = half * 0.5
    const pitch = Math.atan2(rise, half)
    const len = Math.hypot(half, rise) + 0.1
    for (const side of [1, -1]) {
      slants.push({ m: 'roof', p: [0, roofY + rise / 2 + 0.03, (side * half) / 2], s: [w + 1.2, 0.16, len], rotX: side * pitch })
    }
    gable = { rise: (rise * (d / 2)) / half, half: d / 2 }
  }

  /* the front door, standing open */
  decor.push({ m: 'wood', p: [-0.62 - 0.1, BASE + 1.075, d / 2 + 0.55], s: [0.06, 2.15, 1.2], rotY: 0.18 })

  /* a water tank on flat roofs */
  const tank: [number, number, number] | null = spec.roof === 'flat' ? [w * 0.24, roofY, -d * 0.2] : null

  return { boxes, slants, decor, gable, roofY, tank }
}
