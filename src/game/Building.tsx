import { useMemo } from 'react'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Color, DoubleSide, MeshPhysicalMaterial, MeshStandardMaterial, Shape, ShapeGeometry, Vector2, type BufferGeometry, type Material } from 'three'
import type { BuildingSpec } from '../village'
import { BASE, buildParts, type Mat } from './plan'
import { pbr, scaledBox, signBoard } from './textures'

/** How many metres one copy of each photo texture covers. */
const TILE: Record<Mat, number> = { wall: 3, floor: 2.6, roof: 1.7, wood: 1.4, trim: 1.4, band: 3, glass: 1 }
const WALL_TEXTURE = { plaster: 'painted_plaster_wall', brick: 'brick_4', concrete: 'concrete_wall_008' } as const
const WALL_TILE = { plaster: 3, brick: 1.5, concrete: 3.2 } as const

const shared = new Map<string, MeshStandardMaterial>()
function material(key: string, make: () => MeshStandardMaterial) {
  let m = shared.get(key)
  if (!m) shared.set(key, (m = make()))
  return m
}

export function Building({ spec }: { spec: BuildingSpec }) {
  const parts = useMemo(() => buildParts(spec), [spec])

  const mats = useMemo(
    () => ({
      wall: material(`wall:${spec.finish}:${spec.color}`, () =>
        new MeshStandardMaterial({ ...pbr(WALL_TEXTURE[spec.finish]), color: spec.color, side: DoubleSide }),
      ),
      floor: material('floor', () => new MeshStandardMaterial({ ...pbr('concrete_floor_worn_001'), color: '#d9d5cc' })),
      roof: material('roof', () => new MeshStandardMaterial({ ...pbr('clay_roof_tiles_02'), color: '#e8d2c4' })),
      wood: material('wood', () => new MeshStandardMaterial({ ...pbr('weathered_brown_planks'), color: '#a9825f' })),
      /* painted timber for frames and sills: pale on plaster, dark on brick and concrete */
      trim: material(`trim:${spec.finish}`, () =>
        new MeshStandardMaterial({ ...pbr('weathered_brown_planks'), color: spec.finish === 'plaster' ? '#e9e6dc' : '#3d4147' }),
      ),
      band: material(`band:${spec.finish}:${spec.color}`, () =>
        new MeshStandardMaterial({ ...pbr(WALL_TEXTURE[spec.finish]), color: new Color(spec.color).multiplyScalar(0.62) }),
      ),
      glass: material('glass', () =>
        new MeshPhysicalMaterial({ color: '#9db9c4', roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.32, envMapIntensity: 2.2, depthWrite: false }),
      ),
    }) as Record<Mat, Material>,
    [spec.finish, spec.color],
  )

  /* one merged mesh per material keeps a whole building to a handful of draw calls */
  const merged = useMemo(() => {
    const groups: Partial<Record<Mat, BufferGeometry[]>> = {}
    const add = (m: Mat, g: BufferGeometry) => (groups[m] ??= []).push(g)
    const tile = (m: Mat) => (m === 'wall' || m === 'band' ? WALL_TILE[spec.finish] : TILE[m])
    for (const b of parts.boxes) add(b.m, scaledBox(b.s[0], b.s[1], b.s[2], tile(b.m)).translate(b.p[0], b.p[1], b.p[2]))
    for (const b of parts.decor) add(b.m, scaledBox(b.s[0], b.s[1], b.s[2], tile(b.m)).rotateY(b.rotY).translate(b.p[0], b.p[1], b.p[2]))
    for (const b of parts.slants) {
      if (!b.hidden) add(b.m, scaledBox(b.s[0], b.s[1], b.s[2], tile(b.m)).rotateX(b.rotX).translate(b.p[0], b.p[1], b.p[2]))
    }
    if (parts.gable) {
      const { rise, half } = parts.gable
      for (const side of [-1, 1]) {
        const g = new ShapeGeometry(new Shape([new Vector2(-half, 0), new Vector2(half, 0), new Vector2(0, rise)]))
        const uv = g.attributes.uv
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile('wall'), uv.getY(i) / tile('wall'))
        add('wall', g.rotateY(Math.PI / 2).translate((side * spec.w) / 2, parts.roofY, 0))
      }
    }
    return (Object.keys(groups) as Mat[]).map((m) => ({ m, geo: mergeGeometries(groups[m]!.map((g) => g.toNonIndexed())) }))
  }, [parts, spec.finish, spec.w])

  const signTex = useMemo(() => signBoard(spec.sign), [spec.sign])

  return (
    <RigidBody type="fixed" colliders={false} position={[spec.x, 0, spec.z]} rotation={[0, spec.rot, 0]}>
      {merged.map(({ m, geo }) => (
        <mesh key={m} geometry={geo} material={mats[m]} castShadow={m !== 'glass'} receiveShadow={m !== 'glass'} renderOrder={m === 'glass' ? 2 : 0} />
      ))}

      {parts.boxes.map((b, i) => (
        <CuboidCollider key={i} args={[b.s[0] / 2, b.s[1] / 2, b.s[2] / 2]} position={b.p} />
      ))}
      {parts.slants.map((b, i) => (
        <CuboidCollider key={`s${i}`} args={[b.s[0] / 2, b.s[1] / 2, b.s[2] / 2]} position={b.p} rotation={[b.rotX, 0, 0]} />
      ))}

      {/* a warm lamp on every floor, so the rooms are not black inside */}
      {Array.from({ length: spec.floors }, (_, k) => (
        <group key={k} position={[1, BASE + k * 3.2, 1.5]}>
          <pointLight position={[0, 2.5, 0]} color="#ffd9a8" intensity={9} distance={11} decay={2} />
          <mesh position={[0, 2.82, 0]}>
            <cylinderGeometry args={[0.008, 0.008, 0.36, 5]} />
            <meshStandardMaterial color="#1a1a1a" />
          </mesh>
          <mesh position={[0, 2.6, 0]}>
            <sphereGeometry args={[0.07, 12, 10]} />
            <meshBasicMaterial color={[4, 3.1, 1.9]} toneMapped={false} />
          </mesh>
        </group>
      ))}

      {parts.tank && (
        <group position={parts.tank}>
          {[-0.5, 0.5].map((x) =>
            [-0.5, 0.5].map((z) => (
              <mesh key={`${x}${z}`} position={[x, 0.35, z]} castShadow>
                <boxGeometry args={[0.07, 0.7, 0.07]} />
                <meshStandardMaterial color="#4a4d52" roughness={0.6} metalness={0.6} />
              </mesh>
            )),
          )}
          <mesh position={[0, 1.4, 0]} castShadow>
            <cylinderGeometry args={[0.78, 0.82, 1.4, 20]} />
            <meshStandardMaterial color="#1c1d20" roughness={0.55} />
          </mesh>
          <mesh position={[0, 2.14, 0]} castShadow>
            <cylinderGeometry args={[0.3, 0.78, 0.12, 20]} />
            <meshStandardMaterial color="#1c1d20" roughness={0.55} />
          </mesh>
        </group>
      )}

      {/* signboard by the road */}
      <group position={[-3.4, 0, spec.setback - 5.2]} rotation={[0, 0.25, 0]}>
        {[-0.95, 0.95].map((x) => (
          <mesh key={x} position={[x, 0.85, 0]} material={mats.wood} castShadow>
            <boxGeometry args={[0.1, 1.7, 0.1]} />
          </mesh>
        ))}
        <mesh position={[0, 1.35, 0.06]} castShadow>
          <boxGeometry args={[2.2, 0.66, 0.06]} />
          <meshStandardMaterial map={signTex} roughness={0.8} />
        </mesh>
      </group>
    </RigidBody>
  )
}
