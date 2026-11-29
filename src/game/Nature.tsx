import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF, useTexture } from '@react-three/drei'
import { CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Water } from 'three/examples/jsm/objects/Water.js'
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DoubleSide,
  IcosahedronGeometry,
  Matrix4,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type InstancedMesh,
  type Material,
  type Mesh,
} from 'three'
import { BUILDINGS, LAKE, ROCKS, TREES, dirtAmount, footprintDistance, isOpenGround, rng, scatter, terrainHeight } from '../village'
import { cullByDistance, splitByArea } from './cull'
import { SUN } from './sun'
import { fbm, pbr } from './textures'

const dummy = new Object3D()

/* ---------- ground ---------- */

/** Grass-covered ground, hills and mountains, with bare earth worn into the road. */
function Terrain() {
  const ground = useMemo(() => {
    const geo = new PlaneGeometry(1000, 1000, 260, 260)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position
    const colors = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const y = terrainHeight(x, z)
      pos.setY(i, y)
      /* broad light and dark patches, so the tiled photo does not look repeated */
      const n = fbm(x / 22, z / 22, 1, 4)
      const dry = fbm(x / 60, z / 60, 5, 3)
      const high = Math.min(1, Math.max(0, (y - 45) / 90))
      const rock = 1 - high * 0.42
      colors.set([(1.15 + n * 0.5 + dry * 0.75) * rock, (1.6 + n * 0.55 + dry * 0.15 - high * 0.35) * rock, (0.62 + n * 0.3 + high * 0.25) * rock], i * 3)
    }
    geo.setAttribute('color', new BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    return geo
  }, [])

  const earth = useMemo(() => {
    const geo = new PlaneGeometry(200, 200, 400, 400)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position
    const colors = new Float32Array(pos.count * 4)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const n = 1.2 + fbm(x / 9, z / 9, 9, 3) * 0.55
      colors.set([n * 1.08, n, n * 0.88, dirtAmount(x, z)], i * 4)
    }
    geo.setAttribute('color', new BufferAttribute(colors, 4))
    return geo
  }, [])

  const grassMaps = useMemo(() => pbr('forrest_ground_01', 330), [])
  const earthMaps = useMemo(() => pbr('dirt', 70), [])

  return (
    <>
      <mesh geometry={ground} receiveShadow>
        <meshStandardMaterial {...grassMaps} vertexColors />
      </mesh>
      <mesh geometry={earth} position={[0, 0.02, 0]} receiveShadow>
        <meshStandardMaterial {...earthMaps} vertexColors transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
    </>
  )
}

/** A lake beyond the walkable area, reflecting the sky and the hills. */
function Lake() {
  const normals = useTexture('/assets/tex/waternormals.jpg')
  const water = useMemo(() => {
    normals.wrapS = normals.wrapT = RepeatWrapping
    const w = new Water(new CircleGeometry(LAKE.r + 16, 72), {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals: normals,
      sunDirection: SUN.clone(),
      sunColor: 0xfff1d6,
      waterColor: 0x1c3a40,
      distortionScale: 2.4,
      fog: true,
    })
    w.rotation.x = -Math.PI / 2
    w.position.set(LAKE.x, -0.9, LAKE.z)
    /* The reflection draws the whole world a second time. From far off it cannot be
       made out, so it is only refreshed near the lake, and then on alternate frames. */
    const reflect = w.onBeforeRender
    let frame = 0
    w.onBeforeRender = function (renderer, scene, camera, ...rest) {
      const away = Math.hypot(camera.position.x - LAKE.x, camera.position.z - LAKE.z) - LAKE.r
      if (away > 60 && frame > 2) return
      if (frame++ % 2 && frame > 3) return
      reflect.call(this, renderer, scene, camera, ...rest)
    }
    return w
  }, [normals])

  useFrame((_, dt) => {
    water.material.uniforms.time.value += dt * 0.45
    water.material.uniforms.sunDirection.value.copy(SUN)
  })
  return <primitive object={water} />
}

/* ---------- grass ---------- */

/** Clumps cut from a photographed grass sheet: x0, y0, x1, y1 in pixels of 1024. */
const CLUMPS: [number, number, number, number][] = [
  [205, 765, 490, 905],
  [612, 775, 812, 882],
  [30, 892, 190, 1000],
  [258, 912, 500, 1004],
  [598, 888, 800, 1008],
]
const GRASS_PER_CLUMP = 26000
const PX = 0.0046
/** Grass is drawn out to this many metres, in squares this wide. */
const GRASS_FAR = 112
const GRASS_CELL = 30

function clumpGeometry([x0, y0, x1, y1]: [number, number, number, number]) {
  const w = (x1 - x0) * PX
  const h = (y1 - y0) * PX
  const u0 = x0 / 1024
  const u1 = x1 / 1024
  const v0 = 1 - y1 / 1024
  const v1 = 1 - y0 / 1024
  const pos: number[] = []
  const uv: number[] = []
  const nor: number[] = []
  /* three upright cards crossed through the centre */
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI
    const cx = (Math.cos(a) * w) / 2
    const cz = (Math.sin(a) * w) / 2
    pos.push(-cx, 0, -cz, cx, 0, cz, cx, h, cz, -cx, 0, -cz, cx, h, cz, -cx, h, -cz)
    uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1)
    for (let i = 0; i < 6; i++) nor.push(0, 1, 0)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  return g
}

function Grass() {
  const refs = useRef<(InstancedMesh | null)[]>([])
  const time = useMemo(() => ({ value: 0 }), [])
  const [map, alphaMap] = useTexture(['/assets/foliage/grass_medium_01_diff_1k.jpg', '/assets/foliage/grass_medium_01_alpha_1k.png'])
  const geos = useMemo(() => CLUMPS.map(clumpGeometry), [])

  const mat = useMemo(() => {
    map.colorSpace = SRGBColorSpace
    map.anisotropy = alphaMap.anisotropy = 4
    const m = new MeshLambertMaterial({ map, alphaMap, alphaTest: 0.42, side: DoubleSide })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float gx = instanceMatrix[3].x;
            float gz = instanceMatrix[3].z;
            float sway = sin(uTime * 1.4 + gx * 0.31 + gz * 0.23) * 0.22 + sin(uTime * 3.1 + gx * 1.3) * 0.06;
            transformed.x += sway * position.y;
            transformed.z += sway * 0.6 * position.y;
            /* far grass sinks into the ground just before it stops being drawn */
            transformed *= 1.0 - smoothstep(${(GRASS_FAR - 28).toFixed(1)}, ${GRASS_FAR.toFixed(1)}, distance(vec2(gx, gz), cameraPosition.xz));
          #endif`,
        )
    }
    return m
  }, [map, alphaMap, time])

  useLayoutEffect(() => {
    const rnd = rng(77)
    const c = new Color()
    CLUMPS.forEach((_, k) => {
      const mesh = refs.current[k]
      if (!mesh) return
      let i = 0
      for (let tries = 0; i < GRASS_PER_CLUMP && tries < GRASS_PER_CLUMP * 6; tries++) {
        const a = rnd() * Math.PI * 2
        /* thick where you walk, thinning out towards the hills */
        const r = Math.pow(rnd(), 0.7) * 150
        const x = Math.sin(a) * r
        const z = Math.cos(a) * r
        if (dirtAmount(x, z) > 0.1) continue
        if (BUILDINGS.some((b) => footprintDistance(b, x, z) < 0.6)) continue
        const y = terrainHeight(x, z)
        if (y < -0.4) continue
        const s = 0.75 + rnd() * 0.75
        dummy.position.set(x, y - 0.03, z)
        dummy.rotation.set(0, rnd() * Math.PI * 2, 0)
        dummy.scale.set(s, s * (0.8 + rnd() * 0.6), s)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
        const n = fbm(x / 18, z / 18, 1, 4)
        const dry = fbm(x / 60, z / 60, 5, 3)
        c.setRGB(1.55 + n * 0.6 + dry * 1.1, 1.75 + n * 0.6 + dry * 0.35, 0.75 + n * 0.3)
        mesh.setColorAt(i, c)
        i++
      }
      mesh.count = i
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    })
    dummy.rotation.set(0, 0, 0)
    const undo = refs.current.map((mesh) => splitByArea(mesh, GRASS_CELL, GRASS_FAR))
    return () => undo.forEach((remove) => remove())
  }, [])

  useFrame(({ clock, camera }) => {
    time.value = clock.elapsedTime
    cullByDistance(camera)
  })

  return (
    <>
      {geos.map((g, k) => (
        <instancedMesh
          key={k}
          ref={(m) => {
            refs.current[k] = m
          }}
          args={[g, mat, GRASS_PER_CLUMP]}
          frustumCulled={false}
          receiveShadow
        />
      ))}
    </>
  )
}

/* ---------- trees ---------- */

/** Leaves cut from a photographed leaf sheet: x0, y0, x1, y1 in pixels of 1024. */
const LEAVES: [number, number, number, number][] = [
  [15, 20, 150, 410],
  [165, 20, 345, 400],
  [370, 30, 495, 370],
  [528, 50, 665, 370],
  [710, 20, 835, 420],
  [15, 640, 190, 1000],
  [220, 590, 360, 1010],
  [430, 620, 575, 1005],
]

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/** Paints a spray of real leaves onto a transparent card, used many times per tree. */
function useLeafSpray() {
  const [tex, setTex] = useState<CanvasTexture | null>(null)
  useEffect(() => {
    let alive = true
    Promise.all([
      loadImage('/assets/foliage/island_tree_02_leaves_diff_1k.png'),
      loadImage('/assets/foliage/island_tree_02_leaves_alpha_1k.png'),
    ])
      .then(([diff, alpha]) => {
        if (!alive) return
        const S = 1024
        const src = document.createElement('canvas')
        src.width = src.height = S
        const sc = src.getContext('2d', { willReadFrequently: true })!
        sc.drawImage(alpha, 0, 0, S, S)
        const mask = sc.getImageData(0, 0, S, S)
        sc.clearRect(0, 0, S, S)
        sc.drawImage(diff, 0, 0, S, S)
        const img = sc.getImageData(0, 0, S, S)
        for (let i = 0; i < img.data.length; i += 4) img.data[i + 3] = mask.data[i]
        sc.putImageData(img, 0, 0)

        const out = document.createElement('canvas')
        out.width = out.height = 512
        const g = out.getContext('2d')!
        const rnd = rng(5)
        for (let i = 0; i < 64; i++) {
          const [x0, y0, x1, y1] = LEAVES[Math.floor(rnd() * LEAVES.length)]
          const len = 78 + rnd() * 44
          const wid = (len * (x1 - x0)) / (y1 - y0)
          const a = rnd() * Math.PI * 2
          const reach = Math.sqrt(rnd()) * 150
          g.save()
          g.translate(256 + Math.sin(a) * reach, 256 - Math.cos(a) * reach)
          g.rotate(a + (rnd() - 0.5) * 1.1)
          g.filter = `brightness(${0.62 + rnd() * 0.55}) saturate(${0.9 + rnd() * 0.3})`
          g.drawImage(src, x0, y0, x1 - x0, y1 - y0, -wid / 2, -len, wid, len)
          g.restore()
        }
        const t = new CanvasTexture(out)
        t.colorSpace = SRGBColorSpace
        t.anisotropy = 4
        setTex(t)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return tex
}

const OAKS = '/assets/models/sketchfab/oak_trees.glb'
/** The three trees in the downloaded set, and how tall each should stand in metres. */
const OAK_KINDS: [string, number][] = [
  ['Treesmall', 6],
  ['Treemedium', 9],
  ['treelarge', 12.5],
]

/** Real oak models: each kind is drawn many times over, trunk and leaves as two meshes. */
function Trees() {
  const { scene } = useGLTF(OAKS)
  const refs = useRef<(InstancedMesh | null)[]>([])

  const kinds = useMemo(() => {
    scene.updateMatrixWorld(true)
    return OAK_KINDS.map(([name, tall]) => {
      const root = scene.getObjectByName(name)!
      const bark: BufferGeometry[] = []
      const leaf: BufferGeometry[] = []
      let barkMat: Material | null = null
      let leafMat: Material | null = null
      root.traverse((o) => {
        const mesh = o as Mesh
        if (!mesh.isMesh) return
        const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).toNonIndexed()
        for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(key)) g.deleteAttribute(key)
        const mat = mesh.material as Material
        if (mat.name.startsWith('bark')) {
          bark.push(g)
          barkMat = mat
        } else {
          leaf.push(g)
          leafMat = mat
        }
      })
      const trunk = mergeGeometries(bark)
      const crown = mergeGeometries(leaf)
      /* stand the tree on the origin and size it to its real height */
      trunk.computeBoundingBox()
      crown.computeBoundingBox()
      const base = trunk.boundingBox!
      const cx = (base.min.x + base.max.x) / 2
      const cz = (base.min.z + base.max.z) / 2
      const scale = tall / (Math.max(crown.boundingBox!.max.y, base.max.y) - base.min.y)
      for (const g of [trunk, crown]) {
        g.translate(-cx, -base.min.y, -cz)
        g.scale(scale, scale, scale)
      }
      return { trunk, crown, barkMat: barkMat!, leafMat: leafMat! }
    })
  }, [scene])

  /* mostly big trees, with some medium and small ones mixed in */
  const groups = useMemo(() => {
    const out: [number, number, number][][] = [[], [], []]
    TREES.forEach((t, i) => out[i % 5 === 0 ? 0 : i % 5 < 3 ? 2 : 1].push(t))
    return out
  }, [])

  useLayoutEffect(() => {
    const rnd = rng(23)
    groups.forEach((list, k) => {
      list.forEach(([x, z, s], i) => {
        dummy.position.set(x, terrainHeight(x, z) - 0.05, z)
        dummy.rotation.set(0, rnd() * Math.PI * 2, 0)
        dummy.scale.setScalar(0.85 + (s - 0.85) * 0.7)
        dummy.updateMatrix()
        refs.current[k * 2]?.setMatrixAt(i, dummy.matrix)
        refs.current[k * 2 + 1]?.setMatrixAt(i, dummy.matrix)
      })
      for (const r of [refs.current[k * 2], refs.current[k * 2 + 1]]) if (r) r.instanceMatrix.needsUpdate = true
    })
    dummy.rotation.set(0, 0, 0)
    const undo = refs.current.map((mesh) => splitByArea(mesh, 45))
    return () => undo.forEach((remove) => remove())
  }, [groups, kinds])

  return (
    <>
      {kinds.map((kind, k) =>
        groups[k].length ? (
          <group key={k}>
            <instancedMesh
              ref={(m) => {
                refs.current[k * 2] = m
              }}
              args={[kind.trunk, kind.barkMat, groups[k].length]}
              frustumCulled={false}
              castShadow
              receiveShadow
            />
            <instancedMesh
              ref={(m) => {
                refs.current[k * 2 + 1] = m
              }}
              args={[kind.crown, kind.leafMat, groups[k].length]}
              frustumCulled={false}
              castShadow
            />
          </group>
        ) : null,
      )}
    </>
  )
}

/** Trunks you cannot walk through. */
function TreeColliders() {
  return (
    <RigidBody type="fixed" colliders={false}>
      {TREES.map(([x, z, s], i) => (
        <CylinderCollider key={i} args={[3, 0.38 * s]} position={[x, 3, z]} />
      ))}
    </RigidBody>
  )
}

/** Thousands of distant trees covering the hills: a dark core with leaf sprays around it. */
function Forest({ spray }: { spray: CanvasTexture | null }) {
  const cores = useRef<InstancedMesh>(null)
  const cards = useRef<InstancedMesh>(null)
  const COUNT = 3200
  const PER = 13
  const geo = useMemo(() => {
    const g = mergeVertices(new IcosahedronGeometry(1, 1))
    g.computeVertexNormals()
    return g
  }, [])

  const spots = useMemo(() => {
    const rnd = rng(41)
    const out: { x: number; y: number; z: number; s: number }[] = []
    for (let tries = 0; out.length < COUNT && tries < COUNT * 25; tries++) {
      const a = rnd() * Math.PI * 2
      const r = 122 + Math.pow(rnd(), 1.5) * 300
      const x = Math.sin(a) * r
      const z = Math.cos(a) * r
      const y = terrainHeight(x, z)
      if (y < 0.5 || y > 90) continue
      /* gather the trees into woods rather than an even sprinkle */
      if (fbm(x / 55, z / 55, 33, 3) < 0.44) continue
      out.push({ x, y, z, s: 2.6 + rnd() * 2.6 })
    }
    return out
  }, [])

  useLayoutEffect(() => {
    const rnd = rng(43)
    const c = new Color()
    spots.forEach((t, i) => {
      const cy = t.y + t.s * 1.5
      dummy.position.set(t.x, cy, t.z)
      dummy.rotation.set(0, rnd() * 3, 0)
      dummy.scale.set(t.s * 0.95, t.s * 1.25, t.s * 0.95)
      dummy.updateMatrix()
      cores.current!.setMatrixAt(i, dummy.matrix)
      if (!cards.current) return
      for (let k = 0; k < PER; k++) {
        const u = rnd() * 1.6 - 0.6
        const a = rnd() * Math.PI * 2
        dummy.position.set(t.x + Math.cos(a) * t.s * 0.7, cy + u * t.s * 0.9, t.z + Math.sin(a) * t.s * 0.7)
        dummy.rotation.set(rnd() * Math.PI, rnd() * Math.PI, rnd() * Math.PI)
        const size = t.s * (1.9 + rnd() * 0.8)
        dummy.scale.set(size, size, size)
        dummy.updateMatrix()
        cards.current.setMatrixAt(i * PER + k, dummy.matrix)
        const shade = 0.5 + rnd() * 0.45
        c.setRGB(shade * 0.9, shade, shade * 0.75)
        cards.current.setColorAt(i * PER + k, c)
      }
    })
    cores.current!.instanceMatrix.needsUpdate = true
    if (cards.current) {
      cards.current.instanceMatrix.needsUpdate = true
      if (cards.current.instanceColor) cards.current.instanceColor.needsUpdate = true
    }
    dummy.rotation.set(0, 0, 0)
    const undo = [cores.current, cards.current].map((mesh) => splitByArea(mesh, 140))
    return () => undo.forEach((remove) => remove())
  }, [spots, spray])

  return (
    <>
      <instancedMesh ref={cores} args={[geo, undefined, spots.length]} frustumCulled={false}>
        <meshLambertMaterial color="#1f3317" />
      </instancedMesh>
      {spray && (
        <instancedMesh ref={cards} args={[undefined, undefined, spots.length * PER]} frustumCulled={false}>
          <planeGeometry args={[1, 1]} />
          <meshLambertMaterial map={spray} alphaTest={0.4} side={DoubleSide} />
        </instancedMesh>
      )}
    </>
  )
}

/* ---------- scanned plants and rocks ---------- */

type ScatterProps = {
  url: string
  alpha?: string
  spots: [number, number][]
  size: [number, number]
  shadows?: boolean
  sink?: number
}

/** Places many copies of one scanned model, each turned and sized a little differently. */
function Scatter({ url, alpha, spots, size, shadows = false, sink = 0 }: ScatterProps) {
  const { scene } = useGLTF(url)
  const refs = useRef<(InstancedMesh | null)[]>([])

  const parts = useMemo(() => {
    scene.updateMatrixWorld(true)
    const alphaTex = alpha ? new TextureLoader().load(alpha) : null
    if (alphaTex) alphaTex.flipY = false
    const out: { geo: BufferGeometry; mat: Material; matrix: Matrix4 }[] = []
    scene.traverse((o) => {
      const mesh = o as Mesh
      if (!mesh.isMesh) return
      const mat = (mesh.material as MeshStandardMaterial).clone()
      if (alphaTex) {
        mat.alphaMap = alphaTex
        mat.alphaTest = 0.5
        mat.side = DoubleSide
        mat.transparent = false
      }
      out.push({ geo: mesh.geometry, mat, matrix: mesh.matrixWorld.clone() })
    })
    return out
  }, [scene, alpha])

  useLayoutEffect(() => {
    const rnd = rng(spots.length * 7 + 3)
    const m = new Matrix4()
    spots.forEach(([x, z], i) => {
      const s = size[0] + rnd() * (size[1] - size[0])
      dummy.position.set(x, terrainHeight(x, z) - sink * s, z)
      dummy.rotation.set((rnd() - 0.5) * 0.2, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.2)
      dummy.scale.set(s, s, s)
      dummy.updateMatrix()
      parts.forEach((p, k) => refs.current[k]?.setMatrixAt(i, m.multiplyMatrices(dummy.matrix, p.matrix)))
    })
    refs.current.forEach((r) => r && (r.instanceMatrix.needsUpdate = true))
    dummy.rotation.set(0, 0, 0)
    const undo = refs.current.map((mesh) => splitByArea(mesh, 45))
    return () => undo.forEach((remove) => remove())
  }, [parts, spots, size, sink])

  return (
    <>
      {parts.map((p, k) => (
        <instancedMesh
          key={k}
          ref={(r) => {
            refs.current[k] = r
          }}
          args={[p.geo, p.mat, spots.length]}
          frustumCulled={false}
          castShadow={shadows}
          receiveShadow
        />
      ))}
    </>
  )
}

const nearTree = (x: number, z: number, d: number) => TREES.some((t) => Math.hypot(x - t[0], z - t[1]) < d)
const FERNS = scatter(170, 53, 1.2, 118, (x, z) => isOpenGround(x, z, 1.2, 5) && (nearTree(x, z, 5) || fbm(x / 20, z / 20, 61, 3) > 0.6))
const SORREL = scatter(200, 59, 1.5, 118, (x, z) => isOpenGround(x, z, 0.8, 4.6))
const SHRUBS = scatter(46, 67, 5, 118, (x, z) => isOpenGround(x, z, 2.5, 6.5) && !nearTree(x, z, 2))

function Plants() {
  return (
    <>
      <Scatter url="/assets/models/fern_02/fern_02.gltf" alpha="/assets/models/fern_02/textures/fern_02_alpha_1k.png" spots={FERNS} size={[1.1, 2]} />
      <Scatter
        url="/assets/models/shrub_sorrel_01/shrub_sorrel_01.gltf"
        alpha="/assets/models/shrub_sorrel_01/textures/shrub_sorrel_01_alpha_1k.png"
        spots={SORREL}
        size={[1, 1.9]}
      />
      <Scatter
        url="/assets/models/shrub_03/shrub_03.gltf"
        alpha="/assets/models/shrub_03/textures/shrub_03_alpha_1k.png"
        spots={SHRUBS}
        size={[1.1, 1.9]}
        shadows
      />
      <Scatter url="/assets/models/rock_09/rock_09.gltf" spots={ROCKS} size={[1.4, 4]} shadows sink={0.12} />
    </>
  )
}

export function Nature() {
  const spray = useLeafSpray()
  return (
    <>
      <Terrain />
      <Forest spray={spray} />
      <TreeColliders />
      <Suspense fallback={null}>
        <Trees />
        <Grass />
        <Lake />
        <Plants />
      </Suspense>
      {/* the ground you walk on, and the rocks you walk round */}
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[600, 1, 600]} position={[0, -1, 0]} />
        {ROCKS.map(([x, z], i) => (
          <CylinderCollider key={i} args={[1, 0.9]} position={[x, 1, z]} />
        ))}
      </RigidBody>
    </>
  )
}
