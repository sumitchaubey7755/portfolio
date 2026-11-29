import { useLayoutEffect, useMemo, useRef } from 'react'
import { useGLTF } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { splitByArea } from './cull'
import { Euler, Matrix4, Quaternion, Vector3, type BufferGeometry, type InstancedMesh, type Material, type Mesh } from 'three'
import { BUILDINGS, RANGE, type BuildingSpec } from '../village'
import { BASE, STOREY, WALL } from './plan'

/* Furniture and props. Each kind is one scanned model, drawn many times over. */

type Kind = keyof typeof CATALOG

/** Model folder, footprint in metres (width, height, depth), and any fix-ups. */
const CATALOG = {
  sofa: { id: 'Sofa_01', size: [1.57, 0.8, 0.66] },
  sofa2: { id: 'sofa_02', size: [1.81, 0.71, 0.82] },
  armchair: { id: 'ArmChair_01', size: [0.85, 1.07, 0.77] },
  lowTable: { id: 'WoodenTable_01', size: [1.8, 0.55, 0.66] },
  table: { id: 'wooden_table_02', size: [1.13, 0.8, 0.71] },
  chair: { id: 'painted_wooden_chair_01', size: [0.43, 0.96, 0.54] },
  dayBed: { id: 'vintage_day_bed', size: [1.97, 1.13, 0.85] },
  bed: { id: 'GothicBed_01', size: [1.49, 1.53, 2.04] },
  shelf: { id: 'Shelf_01', size: [1, 2.08, 0.26] },
  bookshelf: { id: 'wooden_bookshelf_worn', size: [1.37, 2.06, 0.58] },
  rack: { id: 'steel_frame_shelves_01', size: [1.1, 2.14, 0.5], scale: 0.1 },
  nightstand: { id: 'ClassicNightstand_01', size: [0.57, 0.7, 0.42] },
  tv: { id: 'Television_01', size: [0.6, 0.46, 0.47] },
  coffee: { id: 'CoffeeTable_01', size: [1.54, 0.52, 0.97] },
  desk: { id: 'metal_office_desk', size: [2, 0.79, 0.95] },
  deskChair: { id: 'GreenChair_01', size: [0.67, 1.06, 0.66] },
  crate: { id: 'wooden_crate_02', size: [0.53, 0.47, 1.17], lift: 0.03 },
  barrel: { id: 'Barrel_01', size: [0.56, 0.88, 0.56] },
  milCrate: { id: 'old_military_crate', size: [0.93, 0.36, 0.68], lift: 0.1 },
  ammo: { id: 'ammo_box', size: [0.09, 0.18, 0.26], lift: 0.02, scale: 0.7 },
  cabinet: { id: 'painted_wooden_cabinet', size: [1.19, 1.56, 0.64], lift: 0.38 },
  sideTable: { id: 'side_table_01', size: [0.55, 0.55, 0.45] },
} satisfies Record<string, { id: string; size: [number, number, number]; scale?: number; lift?: number }>

const url = (k: Kind) => `/assets/models/${CATALOG[k].id}/${CATALOG[k].id}.gltf`

/** One piece of furniture, in its building's own coordinates. `solid` items block the way. */
type Item = { kind: Kind; x: number; y: number; z: number; rot: number; solid?: boolean }

const FRONT = 0
const BACK = Math.PI
const FACE_RIGHT = Math.PI / 2
const FACE_LEFT = -Math.PI / 2

/** Works out what goes on each floor of a building, and the range bench behind it. */
function furnish(b: BuildingSpec): Item[] {
  const out: Item[] = []
  const R = b.w / 2 - WALL // inside face of the right wall
  const F = b.d / 2 - WALL // inside face of the front wall
  const B = -b.d / 2 + WALL // inside face of the back wall
  const P = -0.35 // the inside wall
  const px = -b.w / 2 + WALL + 1.15 + 1.5 // where the inside wall starts, past the stairs

  for (let k = 0; k < b.floors; k++) {
    const y = BASE + k * STOREY
    const put = (kind: Kind, x: number, z: number, rot: number, up = 0, solid = true) => out.push({ kind, x, y: y + up, z, rot, solid })
    const storeRoom = b.floors === 1 || (b.floors === 3 && k === 2)

    if (storeRoom) {
      /* a store room: racking, crates, barrels and ammunition */
      put('rack', R - 0.32, P + 1.3, FACE_LEFT)
      put('rack', R - 0.32, P + 2.6, FACE_LEFT)
      put('crate', R - 2.1, P + 0.85, 0.3)
      put('crate', R - 2.05, P + 0.9, 1.4, 0.47)
      put('milCrate', 2.1, F - 0.6, 0.15)
      put('barrel', R - 0.45, B + 0.5, 0)
      put('barrel', R - 1.1, B + 0.55, 1)
      put('table', R - 2.6, B + 1.7, FRONT)
      put('ammo', R - 2.75, B + 1.7, 0.4, 0.8, false)
      put('ammo', R - 2.4, B + 1.6, -0.6, 0.8, false)
      put('milCrate', px + 0.7, B + 0.6, FACE_RIGHT)
      put('lowTable', -2.5, F - 0.45, BACK)
    } else if (k === 0) {
      /* living room at the front, kitchen table at the back */
      put('sofa', R - 2.3, P + 0.5, FRONT)
      put('coffee', R - 2.3, P + 1.75, FRONT)
      put('armchair', R - 0.55, P + 2.3, FACE_LEFT)
      put('lowTable', R - 0.4, F - 1.2, FACE_LEFT)
      put('tv', R - 0.4, F - 1.2, FACE_LEFT, 0.55, false)
      put('bookshelf', -1.75, F - 0.32, BACK)
      put('table', R - 2.4, B + 1.75, FRONT)
      put('chair', R - 2.4, B + 1.05, FRONT)
      put('chair', R - 2.4, B + 2.45, BACK)
      put('cabinet', R - 0.7, B + 0.4, FRONT)
      put('barrel', px + 0.5, B + 0.5, 0)
    } else {
      /* bedroom at the back, study at the front */
      put('bed', R - 0.85, B + 1.1, FRONT)
      put('nightstand', R - 2, B + 0.3, FRONT)
      put('cabinet', R - 3.4, P - 0.45, BACK)
      put('desk', R - 0.55, P + 1.7, FACE_LEFT)
      put('deskChair', R - 1.5, P + 1.7, FACE_RIGHT)
      put('dayBed', R - 3, P + 0.6, FRONT)
      put('sideTable', R - 1.75, P + 0.4, FRONT)
      put('shelf', -1.75, F - 0.03, BACK)
    }
  }

  /* a bench with ammunition at the firing line of the range out the back */
  const z = -(b.d / 2 + RANGE.bench)
  out.push({ kind: 'table', x: 0, y: 0, z, rot: 0, solid: true })
  out.push({ kind: 'ammo', x: -0.25, y: 0.8, z, rot: 0.5 })
  out.push({ kind: 'ammo', x: 0.2, y: 0.8, z: z + 0.1, rot: -0.3 })
  out.push({ kind: 'milCrate', x: 1.4, y: 0, z: z + 0.2, rot: 0.2, solid: true })
  out.push({ kind: 'barrel', x: -1.5, y: 0, z: z - 0.2, rot: 0, solid: true })
  return out
}

type Placed = { matrix: Matrix4; position: [number, number, number]; rot: number; half: [number, number, number]; solid: boolean }

const ALL = (() => {
  const byKind = new Map<Kind, Placed[]>()
  const up = new Vector3(0, 1, 0)
  for (const b of BUILDINGS) {
    const frame = new Matrix4().compose(new Vector3(b.x, 0, b.z), new Quaternion().setFromAxisAngle(up, b.rot), new Vector3(1, 1, 1))
    for (const it of furnish(b)) {
      const spec = CATALOG[it.kind] as { size: [number, number, number]; scale?: number; lift?: number }
      const s = spec.scale ?? 1
      const local = new Matrix4().compose(
        new Vector3(it.x, it.y + (spec.lift ?? 0) * s, it.z),
        new Quaternion().setFromEuler(new Euler(0, it.rot, 0)),
        new Vector3(s, s, s),
      )
      const matrix = frame.clone().multiply(local)
      const centre = new Vector3(it.x, it.y + spec.size[1] / 2, it.z).applyMatrix4(frame)
      const list = byKind.get(it.kind) ?? []
      list.push({
        matrix,
        position: [centre.x, centre.y, centre.z],
        rot: b.rot + it.rot,
        half: [spec.size[0] / 2, spec.size[1] / 2, spec.size[2] / 2],
        solid: !!it.solid,
      })
      byKind.set(it.kind, list)
    }
  }
  return [...byKind.entries()]
})()

function Copies({ kind, items }: { kind: Kind; items: Placed[] }) {
  const { scene } = useGLTF(url(kind))
  const refs = useRef<(InstancedMesh | null)[]>([])

  const parts = useMemo(() => {
    scene.updateMatrixWorld(true)
    const out: { geo: BufferGeometry; mat: Material; matrix: Matrix4 }[] = []
    scene.traverse((o) => {
      const mesh = o as Mesh
      if (mesh.isMesh) out.push({ geo: mesh.geometry, mat: mesh.material as Material, matrix: mesh.matrixWorld.clone() })
    })
    return out
  }, [scene])

  useLayoutEffect(() => {
    const m = new Matrix4()
    items.forEach((it, i) => parts.forEach((p, k) => refs.current[k]?.setMatrixAt(i, m.multiplyMatrices(it.matrix, p.matrix))))
    refs.current.forEach((r) => r && (r.instanceMatrix.needsUpdate = true))
    /* furniture is indoors: only the houses near you are worth drawing */
    const undo = refs.current.map((mesh) => splitByArea(mesh, 24, 48))
    return () => undo.forEach((remove) => remove())
  }, [parts, items])

  return (
    <>
      {parts.map((p, k) => (
        <instancedMesh
          key={k}
          ref={(r) => {
            refs.current[k] = r
          }}
          args={[p.geo, p.mat, items.length]}
          frustumCulled={false}
          castShadow
          receiveShadow
        />
      ))}
    </>
  )
}

export function Interiors() {
  return (
    <>
      {ALL.map(([kind, items]) => (
        <Copies key={kind} kind={kind} items={items} />
      ))}
      <RigidBody type="fixed" colliders={false}>
        {ALL.flatMap(([kind, items]) =>
          items
            .filter((it) => it.solid)
            .map((it, i) => <CuboidCollider key={`${kind}${i}`} args={it.half} position={it.position} rotation={[0, it.rot, 0]} />),
        )}
      </RigidBody>
    </>
  )
}
