import { BoxGeometry, CanvasTexture, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three'

/* Noise helpers, photo textures (from public/assets/tex) and the painted signboards. */

function hash(x: number, y: number, s: number) {
  const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453
  return h - Math.floor(h)
}

/** Smooth value noise in the range 0 to 1. */
export function vnoise(x: number, y: number, seed = 0) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const a = hash(xi, yi, seed)
  const b = hash(xi + 1, yi, seed)
  const c = hash(xi, yi + 1, seed)
  const d = hash(xi + 1, yi + 1, seed)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

/** Layered noise, for natural-looking variation. */
export function fbm(x: number, y: number, seed = 0, octaves = 4) {
  let sum = 0
  let amp = 0.5
  let total = 0
  for (let i = 0; i < octaves; i++) {
    sum += vnoise(x, y, seed + i * 13) * amp
    total += amp
    x *= 2
    y *= 2
    amp *= 0.5
  }
  return sum / total
}

const loader = new TextureLoader()
const cache = new Map<string, PbrMaps>()

export type PbrMaps = { map: Texture; normalMap: Texture; roughnessMap: Texture; aoMap: Texture }

/**
 * A photographed surface: colour, surface relief, and a packed map holding
 * ambient shadowing (red) and roughness (green). `repeat` is how many times
 * the photo tiles across one unit of the mesh's texture coordinates.
 */
export function pbr(id: string, repeat = 1): PbrMaps {
  const key = `${id}:${repeat}`
  const hit = cache.get(key)
  if (hit) return hit
  const load = (name: string, color: boolean) => {
    const t = loader.load(`/assets/tex/${id}/${name}.jpg`)
    t.wrapS = t.wrapT = RepeatWrapping
    t.repeat.set(repeat, repeat)
    t.anisotropy = 8
    if (color) t.colorSpace = SRGBColorSpace
    return t
  }
  const arm = load('arm', false)
  const maps = { map: load('diff', true), normalMap: load('nor', false), roughnessMap: arm, aoMap: arm }
  cache.set(key, maps)
  return maps
}

/** A box whose texture tiles at real-world scale: one photo every `tile` metres. */
export function scaledBox(w: number, h: number, d: number, tile = 2) {
  const g = new BoxGeometry(w, h, d)
  const uv = g.attributes.uv
  const dims = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ]
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile, (uv.getY(k) * dims[f][1]) / tile)
    }
  }
  return g
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/** Fills a canvas pixel by pixel. fn returns r, g, b in the range 0 to 255. */
function paint(w: number, h: number, fn: (x: number, y: number) => [number, number, number]) {
  const c = makeCanvas(w, h)
  const g = c.getContext('2d')!
  const img = g.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, gg, b] = fn(x, y)
      const i = (y * w + x) * 4
      img.data[i] = r
      img.data[i + 1] = gg
      img.data[i + 2] = b
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return c
}

/** A painted wooden signboard. */
export function signBoard(text: string) {
  const W = 512
  const H = 150
  const c = paint(W, H, (x, y) => {
    const grain = fbm(x / 80, y / 7, 71, 3)
    const k = 0.72 + grain * 0.5
    return [150 * k, 108 * k, 66 * k]
  })
  const g = c.getContext('2d')!
  g.strokeStyle = 'rgba(40, 24, 10, 0.55)'
  g.lineWidth = 6
  g.strokeRect(7, 7, W - 14, H - 14)
  g.fillStyle = '#2a1708'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  let size = 74
  do {
    g.font = `700 ${size}px "Bricolage Grotesque", Georgia, serif`
    size -= 4
  } while (g.measureText(text).width > W - 56 && size > 24)
  g.fillText(text, W / 2, H / 2 + 4)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return t
}
