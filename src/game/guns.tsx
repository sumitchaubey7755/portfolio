import { useCallback } from 'react'
import { useGLTF } from '@react-three/drei'
import { Color, DoubleSide, Group, MeshBasicMaterial, type Mesh, type MeshStandardMaterial, type Object3D } from 'three'
import type { WeaponId } from './combat'

/* The gun models. The pistol, SMG and assault rifle, and their red-dot sights,
   are all by one creator (D_U), built to one scale with the muzzle along +x,
   so the sights belong on the guns. The bolt-action rifle is a separate scan. */

const DU = '/assets/models/du/'
const FILES: Record<WeaponId, string> = {
  pistol: `${DU}m45a1.glb`,
  smg: `${DU}ump45.glb`,
  rifle: `${DU}ak74m.glb`,
  bolt: '/assets/models/bolt_action_rifle_7_62/bolt_action_rifle_7_62.gltf',
}
const SIGHTS = `${DU}collimators.glb`

/** D_U's models are in units of 10 cm. */
const DU_SCALE = 0.1

/** Loose rounds and spare magazines laid out beside each gun in its file; these are not part of the gun. */
const SPARE: Partial<Record<WeaponId, RegExp>> = {
  pistol: /^_?45acp_0|mag_8rnd/,
  smg: /^_?45acp_\d|empty_mag/,
  rifle: /54539|empty_mag/,
}

/**
 * A sight from the same creator's set, for the guns that do not come with one:
 * which sight, where it goes on the gun (in the model's own units), and its size.
 * The assault rifle already carries its own.
 */
const MOUNT: Partial<Record<WeaponId, { sight: string; at: [number, number, number]; scale: number }>> = {
  /* open hooded reflex sight, standing on the SMG's top rail */
  smg: { sight: 'holosun_510c', at: [-0.78, 0.523, 0], scale: 1 },
  /* small tube sight, shrunk to suit a pistol, on the rear of the slide */
  pistol: { sight: 'holosun_403r', at: [-0.644, 1.102, 0], scale: 0.6 },
}

/**
 * Where the red dot is on each finished gun, in metres in the gun's own space.
 * Aiming down the sight puts your eye on this point's axis. The bolt-action keeps its scope.
 */
export const OPTICS: Partial<Record<WeaponId, [number, number, number]>> = {
  pistol: [-0.0531, 0.1017, 0],
  smg: [0.0531, 0.1138, 0],
  rifle: [-0.0134, 0.094, 0],
}

/* nearly clear glass, and a dot bright enough to glow against whatever is behind it */
const glass = new MeshBasicMaterial({ color: '#e6f6ff', transparent: true, opacity: 0.05, side: DoubleSide, depthWrite: false, fog: false })
const dot = new MeshBasicMaterial({ color: new Color(9, 0.3, 0.2), toneMapped: false, side: DoubleSide, fog: false })

const tidy = (name: string) => name.toLowerCase().replace(/[\s.]+/g, '_')

/** Shadows on, sight glass made clear, the dot made to glow. */
function finish(root: Object3D) {
  root.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    const name = (mesh.material as MeshStandardMaterial).name
    if (name === 'glass') {
      mesh.material = glass
      mesh.renderOrder = 3
    } else if (name === 'red_emission') {
      mesh.material = dot
      mesh.renderOrder = 4
    } else {
      mesh.castShadow = true
    }
  })
}

function prepare(id: WeaponId, scene: Object3D, sights: Object3D) {
  const model = scene.clone()
  const g = new Group()
  g.add(model)
  if (id === 'bolt') {
    model.traverse((o) => {
      if ((o as Mesh).isMesh) o.castShadow = true
    })
    return g
  }

  const spare = SPARE[id]
  model.traverse((o) => {
    if (spare && o.name && spare.test(tidy(o.name))) o.visible = false
  })
  const mount = MOUNT[id]
  if (mount) {
    let found: Object3D | null = null
    sights.traverse((o) => {
      if (!found && tidy(o.name).startsWith(mount.sight)) found = o
    })
    if (found) {
      const sight = (found as Object3D).clone()
      const holder = new Group()
      holder.position.set(...mount.at)
      holder.scale.setScalar(mount.scale)
      holder.add(sight)
      model.add(holder)
    }
  }
  finish(model)
  model.scale.setScalar(DU_SCALE)
  return g
}

/** Returns a function that makes a fresh copy of any gun. */
export function useGuns() {
  const pistol = useGLTF(FILES.pistol)
  const smg = useGLTF(FILES.smg)
  const rifle = useGLTF(FILES.rifle)
  const bolt = useGLTF(FILES.bolt)
  const sights = useGLTF(SIGHTS)
  return useCallback(
    (id: WeaponId) => prepare(id, { pistol, smg, rifle, bolt }[id].scene, sights.scene),
    [pistol, smg, rifle, bolt, sights],
  )
}

Object.values(FILES).forEach((f) => useGLTF.preload(f))
useGLTF.preload(SIGHTS)
