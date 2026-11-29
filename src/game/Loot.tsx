import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, SRGBColorSpace, type Group, type Object3D } from 'three'
import { playerPos, useGame } from '../state'
import { sound } from '../sound'
import { BUILDINGS, toWorld } from '../village'
import { WEAPONS, combat, type WeaponId } from './combat'
import { BASE, STOREY } from './plan'
import { useGuns } from './guns'

/* Things to pick up inside the buildings: guns, medkits and energy drinks. Walk over one to take it. */

type Kind = WeaponId | 'medkit' | 'drink'
type Item = { kind: Kind; x: number; y: number; z: number; spin: number; taken: boolean }

const GUNS: WeaponId[] = ['smg', 'rifle', 'bolt', 'pistol']

/** Every building has two guns and at least one medkit and one drink. */
const ITEMS: Item[] = BUILDINGS.flatMap((b, i) => {
  const out: Item[] = []
  const put = (kind: Kind, lx: number, lz: number, floor: number) => {
    const [x, z] = toWorld(b, lx, lz)
    out.push({ kind, x, y: BASE + floor * STOREY, z, spin: (i * 1.3 + out.length * 2.1) % 6.28, taken: false })
  }
  const pass = -b.w / 2 + 0.22 + 1.15 + 1.5
  put(GUNS[i % 4], -2.6, 1.1, 0)
  put('medkit', 0.95, 2.1, 0)
  put('drink', pass + 2.5, -b.d / 2 + 1.2, 0)
  if (b.floors > 1) {
    put(GUNS[(i + 1) % 4], -2.6, 1.1, 1)
    put('drink', 1.2, 2.4, 1)
  } else {
    put(GUNS[(i + 1) % 4], pass + 3.4, -b.d / 2 + 1.5, 0)
  }
  if (b.floors > 2) {
    put(GUNS[(i + 2) % 4], -2.6, 1.1, 2)
    put('medkit', 1.2, 2.4, 2)
  }
  return out
})

function crossTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = '#f2efe6'
  g.fillRect(0, 0, 128, 128)
  g.fillStyle = '#c8322b'
  g.fillRect(50, 22, 28, 84)
  g.fillRect(22, 50, 84, 28)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

export function Loot() {
  const makeGun = useGuns()
  const refs = useRef<(Group | null)[]>([])
  const cross = useMemo(crossTexture, [])

  const models = useMemo(
    () =>
      ITEMS.map((it): Object3D | null => {
        if (it.kind === 'medkit' || it.kind === 'drink') return null
        const g = makeGun(it.kind)
        /* lying on its side on the floor */
        g.rotation.set(Math.PI / 2, 0, 0)
        g.position.y = 0.04
        return g
      }),
    [makeGun],
  )

  useFrame(({ clock }) => {
    const game = useGame.getState()
    if (game.phase !== 'play' || combat.dead) return
    ITEMS.forEach((it, i) => {
      const g = refs.current[i]
      if (!g || it.taken) return
      /* loot lies inside the houses, so there is nothing to draw until you are close */
      g.visible = Math.hypot(playerPos.x - it.x, playerPos.z - it.z) < 45
      if (!g.visible) return
      /* a slow pulse on the ring so loot catches the eye */
      const ring = g.children[0]
      ring.scale.setScalar(1 + Math.sin(clock.elapsedTime * 3 + i) * 0.08)
      if (combat.driving) return
      if (Math.abs(playerPos.y - it.y) > 1.3 || Math.hypot(playerPos.x - it.x, playerPos.z - it.z) > 1.05) return

      if (it.kind === 'medkit') {
        combat.medkits += 1
        game.patch({ medkits: combat.medkits })
        game.toast('Picked up a medkit. Press 5 to use it.')
      } else if (it.kind === 'drink') {
        combat.drinks += 1
        game.patch({ drinks: combat.drinks })
        game.toast('Picked up an energy drink. Press 6 to drink it.')
      } else {
        if (combat.owned[it.kind]) return
        combat.owned[it.kind] = true
        game.patch({ owned: { ...combat.owned } })
        game.toast(`Picked up the ${WEAPONS[it.kind].name}. Press ${WEAPONS[it.kind].key} to switch to it.`)
      }
      it.taken = true
      g.visible = false
      sound.pickup()
    })
  })

  return (
    <>
      {ITEMS.map((it, i) => (
        <group
          key={i}
          ref={(g) => {
            refs.current[i] = g
          }}
          position={[it.x, it.y, it.z]}
          rotation={[0, it.spin, 0]}
        >
          <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.42, 0.5, 28]} />
            <meshBasicMaterial color={it.kind === 'medkit' ? [0.6, 3, 1.2] : it.kind === 'drink' ? [0.6, 2, 3.2] : [3.2, 2.2, 0.5]} toneMapped={false} />
          </mesh>
          {it.kind === 'medkit' && (
            <mesh position={[0, 0.1, 0]} castShadow>
              <boxGeometry args={[0.34, 0.2, 0.24]} />
              <meshStandardMaterial map={cross} roughness={0.7} />
            </mesh>
          )}
          {it.kind === 'drink' && (
            <group position={[0, 0.11, 0]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.055, 0.055, 0.22, 18]} />
                <meshStandardMaterial color="#1c6fd6" roughness={0.3} metalness={0.7} />
              </mesh>
              <mesh position={[0, 0.02, 0]}>
                <cylinderGeometry args={[0.057, 0.057, 0.09, 18]} />
                <meshStandardMaterial color="#f2c230" roughness={0.4} metalness={0.4} />
              </mesh>
            </group>
          )}
          {models[i] && <primitive object={models[i]!} />}
        </group>
      ))}
    </>
  )
}
