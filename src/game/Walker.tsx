import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useAnimations, useGLTF } from '@react-three/drei'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { Box3, CylinderGeometry, Group, LoopOnce, MathUtils, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import { aim } from '../state'
import { smoothstep } from '../village'
import { combat, WEAPON_ORDER, type WeaponId } from './combat'
import { OPTICS, useGuns } from './guns'
import { HOLDS } from './weapons'

const MODEL = '/assets/models/remy.glb'

/** How the body is held, each from 0 to 1. Written by the player controller. */
export type Pose = { crouch: number; prone: number; air: number; land: number; aim: number; scope: number; sights: number; seated: number; dead: number }

/** How fast each clip's own stride covers ground, in metres per second, so feet do not slide. */
const STRIDE = { Walk: 1.5, Run: 4.6, CrouchWalk: 1.3, ProneCrawl: 0.7 }

/* Where the trigger hand sits and which way the muzzle points, in the character's space
   (+z is forward, +x is the character's left): carried low across the body, shouldered, or prone. */
const CARRY = { hand: new Vector3(-0.17, 1.04, 0.2), dir: new Vector3(0.46, -0.4, 0.79).normalize() }
const SHOULDER = { hand: new Vector3(-0.17, 1.4, 0.3), dir: new Vector3(0.02, 0, 1).normalize() }
const LYING = { hand: new Vector3(-0.14, 0.27, 0.5), dir: new Vector3(0.05, 0.04, 1).normalize() }
const UP = new Vector3(0, 1, 0)

const a = new Vector3()
const b = new Vector3()
const c = new Vector3()
const v1 = new Vector3()
const v2 = new Vector3()
const v3 = new Vector3()
const q1 = new Quaternion()
const q2 = new Quaternion()
const basis = new Matrix4()

/**
 * Puts a gun in front of a body: `up` is 0 carried low and 1 at the shoulder,
 * `drop` lowers it for a crouch, `tip` rolls the muzzle up and in for a reload,
 * `flat` is 1 when lying prone. `grip` is where the trigger hand holds it, in the gun's own space.
 */
export function holdGun(holder: Object3D, grip: Vector3, up: number, drop = 0, tip = 0, flat = 0) {
  v1.copy(CARRY.dir).lerp(SHOULDER.dir, up).lerp(LYING.dir, flat)
  v1.y += tip * 0.75
  v1.x += tip * 0.25
  v1.normalize()
  v2.copy(UP).addScaledVector(v1, -UP.dot(v1)).normalize()
  v3.crossVectors(v1, v2)
  holder.quaternion.setFromRotationMatrix(basis.makeBasis(v1, v2, v3))
  c.copy(CARRY.hand).lerp(SHOULDER.hand, up)
  c.y -= drop + tip * 0.05
  c.lerp(LYING.hand, flat)
  holder.position.copy(c).sub(a.copy(grip).applyQuaternion(holder.quaternion))
}

function setWorldQuaternion(bone: Object3D, world: Quaternion) {
  bone.parent!.getWorldQuaternion(q2)
  bone.quaternion.copy(q2.invert().multiply(world))
}

/**
 * Bends one arm so the hand reaches a point: first the elbow, so the reach is
 * the right length, then the shoulder, so the hand lands on the target, then
 * a twist so the elbow hangs towards `pole`.
 */
export function reach(upper: Object3D, lower: Object3D, hand: Object3D, target: Vector3, pole: Vector3) {
  upper.updateWorldMatrix(true, true)
  upper.getWorldPosition(a)
  lower.getWorldPosition(b)
  hand.getWorldPosition(c)
  const upperLen = a.distanceTo(b)
  const lowerLen = b.distanceTo(c)
  const dist = MathUtils.clamp(a.distanceTo(target), 0.05, upperLen + lowerLen - 0.004)

  v1.subVectors(a, b)
  v2.subVectors(c, b)
  const current = v1.angleTo(v2)
  const wanted = Math.acos(MathUtils.clamp((upperLen ** 2 + lowerLen ** 2 - dist ** 2) / (2 * upperLen * lowerLen), -1, 1))
  v3.crossVectors(v1, v2)
  if (v3.lengthSq() < 1e-8) v3.crossVectors(v1, pole)
  v3.normalize()
  lower.getWorldQuaternion(q1)
  setWorldQuaternion(lower, new Quaternion().setFromAxisAngle(v3, wanted - current).multiply(q1))

  upper.updateWorldMatrix(false, true)
  hand.getWorldPosition(c)
  v1.subVectors(c, a).normalize()
  v2.subVectors(target, a).normalize()
  upper.getWorldQuaternion(q1)
  setWorldQuaternion(upper, new Quaternion().setFromUnitVectors(v1, v2).multiply(q1))

  upper.updateWorldMatrix(false, true)
  lower.getWorldPosition(b)
  v1.subVectors(b, a)
  v1.addScaledVector(v2, -v1.dot(v2))
  v3.copy(pole).addScaledVector(v2, -pole.dot(v2))
  if (v1.lengthSq() > 1e-6 && v3.lengthSq() > 1e-6) {
    const twist = Math.atan2(new Vector3().crossVectors(v1, v3).dot(v2), v1.dot(v3))
    upper.getWorldQuaternion(q1)
    setWorldQuaternion(upper, new Quaternion().setFromAxisAngle(v2, twist).multiply(q1))
  }
}

/** How far behind the red-dot sight's glass your eye sits when you aim down it. */
const EYE_RELIEF = 0.15

/** How far the fingers close round a gun, as a turn of each finger joint. */
const CURL = { axis: 'z' as 'x' | 'y' | 'z', left: 0.8, right: 0.65, lift: 0.035 }

/** What the curl last wrote to each finger joint, and the pose it was added to. */
const curled = new WeakMap<Object3D, { wrote: number; base: number }>()

/**
 * Closes a set of finger joints by a fixed amount. The animation only rewrites
 * a joint when its value changes, so adding a little every frame would keep
 * turning it. This remembers what it added and replaces it instead.
 */
function curl(joints: Object3D[], amount: number) {
  for (const joint of joints) {
    const now = joint.rotation[CURL.axis]
    const last = curled.get(joint)
    const base = last && Math.abs(now - last.wrote) < 1e-6 ? last.base : now
    joint.rotation[CURL.axis] = base + amount
    curled.set(joint, { wrote: base + amount, base })
  }
}

/** Flips left and right: used to turn the trigger hand's grip into the same grip for the other hand. */
const MIRRORS = [new Matrix4().makeScale(1, 1, -1), new Matrix4().makeScale(-1, 1, 1), new Matrix4().makeScale(1, -1, 1)]
const FLIP = { bone: 1 }

/**
 * Where the left hand bone should be for a gun, given the frame at the trigger hand's palm.
 * A gun with a vertical foregrip is held there just as the right hand holds the pistol grip,
 * mirrored. Otherwise the hand cups the fore-end as it does in the aiming animation.
 */
function supportHand(palmFrame: Matrix4, fit: { gun: Matrix4; left: Matrix4; span: number }, hold: (typeof HOLDS)[WeaponId], drop: number) {
  const out = palmFrame.clone()
  if (hold.fore) {
    out.multiply(basis.makeTranslation(hold.fore.x - hold.grip.x, hold.fore.y - hold.grip.y + drop, 0))
    return out.multiply(MIRRORS[0]).multiply(basis.copy(fit.gun).invert()).multiply(MIRRORS[FLIP.bone])
  }
  const slide = hold.guard.x - hold.grip.x - fit.span
  return out.multiply(basis.makeTranslation(slide, CURL.lift + drop, hold.guard.z)).multiply(fit.left)
}

/** Set by the character so the player controller can line the gun up with the camera after moving it. */
export const viewGun: { place: null | ((camera: Object3D) => void) } = { place: null }

/** Development only: hold the aiming pose without zooming the camera, to inspect it. */
/** How the can sits in the drinking hand: offset from the palm and turn, in the hand's own axes. */
const CAN = { off: [0, 0, 0.035], turn: [0, 0, Math.PI / 2], curl: 0.6 }

const DEBUG = { aim: null as number | null, optics: OPTICS, curl: CURL, flip: FLIP, can: CAN }
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__walker = DEBUG

/** Where a hand actually grips: a little way from the wrist towards the fingers. */
function palm(hand: Object3D, finger: Object3D | undefined, out: Vector3) {
  hand.getWorldPosition(out)
  if (finger) out.lerp(finger.getWorldPosition(v3), 0.65)
  return out
}

/** You: a Mixamo character with real stand, crouch, prone, jump, drive and fall animations, holding a gun. */
export function Walker({ speed, pose }: { speed: React.RefObject<number>; pose: React.RefObject<Pose> }) {
  const group = useRef<Group>(null)
  const gltf = useGLTF(MODEL)
  /* a fresh copy, measured standing in its rest pose and sized to a 1.78 m person */
  const { scene, size, lift } = useMemo(() => {
    const scene = cloneSkinned(gltf.scene)
    scene.updateMatrixWorld(true)
    const box = new Box3().setFromObject(scene, true)
    const size = 1.78 / (box.max.y - box.min.y)
    return { scene, size, lift: -box.min.y * size }
  }, [gltf.scene])
  const { actions, mixer } = useAnimations(gltf.animations, group)
  const makeGun = useGuns()
  const fell = useRef(false)
  const mocapReload = useRef(false)
  /* how the gun sits in the right hand, worked out once from the aiming pose */
  const grip = useRef<{ gun: Matrix4; left: Matrix4; span: number } | null>(null)

  /* every gun you can carry, with a marker that the supporting hand reaches for */
  const { holder, guns, guardMark } = useMemo(() => {
    const holder = new Group()
    const guns = { pistol: makeGun('pistol'), smg: makeGun('smg'), rifle: makeGun('rifle'), bolt: makeGun('bolt') } as Record<WeaponId, Object3D>
    const guardMark = new Object3D()
    holder.add(...WEAPON_ORDER.map((id) => guns[id]), guardMark)
    return { holder, guns, guardMark }
  }, [makeGun])

  const { can, bandage } = useMemo(() => {
    const can = new Group()
    const tin = new Mesh(new CylinderGeometry(0.03, 0.03, 0.12, 16), new MeshStandardMaterial({ color: '#1c6fd6', roughness: 0.3, metalness: 0.7 }))
    const label = new Mesh(new CylinderGeometry(0.0305, 0.0305, 0.05, 16), new MeshStandardMaterial({ color: '#f2c230', roughness: 0.4, metalness: 0.4 }))
    can.add(tin, label)
    const bandage = new Mesh(new CylinderGeometry(0.028, 0.028, 0.06, 16), new MeshStandardMaterial({ color: '#f1ede2', roughness: 0.9 }))
    bandage.rotation.z = Math.PI / 2
    const roll = new Group()
    roll.add(bandage)
    can.visible = false
    roll.visible = false
    return { can, bandage: roll }
  }, [])

  const bones = useMemo(() => {
    const find = (name: string) => scene.getObjectByName(`mixamorig${name}`) as Object3D | undefined
    return {
      hips: find('Hips'),
      rightHand: find('RightHand'),
      rightFinger: find('RightHandMiddle1'),
      leftFinger: find('LeftHandMiddle1'),
      left: [find('LeftArm'), find('LeftForeArm'), find('LeftHand')],
      right: [find('RightArm'), find('RightForeArm'), find('RightHand')],
      head: find('Head'),
      fingers: (['Left', 'Right'] as const).map((side) =>
        ['Index', 'Middle', 'Ring', 'Pinky'].flatMap((f) => [1, 2, 3].map((j) => find(`${side}Hand${f}${j}`))).filter(Boolean),
      ) as Object3D[][],
    }
  }, [scene])

  useEffect(() => {
    scene.traverse((o) => {
      if ((o as Mesh).isMesh) {
        o.castShadow = true
        o.receiveShadow = true
        o.frustumCulled = false
      }
    })
    for (const [name, action] of Object.entries(actions)) {
      if (!action) continue
      action.reset().play()
      action.setEffectiveWeight(name === 'Idle' ? 1 : 0)
    }
    const fall = actions.DeathFront
    if (fall) {
      fall.setLoop(LoopOnce, 1)
      fall.clampWhenFinished = true
    }
    holder.matrixAutoUpdate = false
    grip.current = null
  }, [scene, actions, holder])

  /**
   * In the aiming animation both hands are where they would be on a rifle. So the
   * line from the right palm to the left palm is the barrel, and that fixes how
   * any gun should sit in the right hand for every other animation too.
   */
  const fitGunToHand = () => {
    const hand = bones.rightHand
    const [, , leftHand] = bones.left
    const aimClip = actions.Aim
    if (!hand || !leftHand || !aimClip || !group.current || !aimClip.isRunning()) return
    for (const action of Object.values(actions)) action?.setEffectiveWeight(0)
    aimClip.setEffectiveWeight(1)
    aimClip.time = 0.4
    mixer.update(0)
    group.current.updateWorldMatrix(true, true)
    palm(hand, bones.rightFinger, a)
    palm(leftHand, bones.leftFinger, b)
    v1.subVectors(b, a).normalize()
    /* only trust it if the hands really are one in front of the other, as when aiming */
    group.current.parent!.getWorldQuaternion(q1)
    if (v1.dot(v3.set(0, 0, 1).applyQuaternion(q1)) < 0.75) return
    v2.copy(UP).addScaledVector(v1, -UP.dot(v1)).normalize()
    v3.crossVectors(v1, v2)
    const world = new Quaternion().setFromRotationMatrix(basis.makeBasis(v1, v2, v3))
    if (import.meta.env.DEV) {
      const inv = group.current.parent!.getWorldQuaternion(new Quaternion()).invert()
      const base = group.current.getWorldPosition(new Vector3())
      ;(DEBUG as Record<string, unknown>).fit = {
        barrel: v1.clone().applyQuaternion(inv).toArray().map((n) => +n.toFixed(2)),
        rightPalm: a.clone().sub(base).applyQuaternion(inv).toArray().map((n) => +n.toFixed(2)),
        leftPalm: b.clone().sub(base).applyQuaternion(inv).toArray().map((n) => +n.toFixed(2)),
        fingers: [!!bones.rightFinger, !!bones.leftFinger],
        weights: Object.entries(actions).map(([n, x]) => `${n}:${x?.getEffectiveWeight().toFixed(1)}`).join(' '),
      }
    }
    /* remember the gun's place as seen from the hand bone, as one exact transform */
    const gun = new Matrix4().compose(a, world, new Vector3(1, 1, 1))
    grip.current = {
      gun: hand.matrixWorld.clone().invert().multiply(gun),
      /* and where the supporting hand was, as seen from the gun: its position and the way it is turned */
      left: gun.clone().invert().multiply(leftHand.matrixWorld),
      span: a.distanceTo(b),
    }
  }

  /* choose and blend the clips for what the body is doing */
  useFrame(() => {
    if (!grip.current) fitGunToHand()
    const s = speed.current
    const p = pose.current
    if (import.meta.env.DEV && DEBUG.aim !== null) p.aim = DEBUG.aim
    const w: Record<string, number> = {}
    /* aiming keeps the gun up, so the walk cycle is held back while you aim */
    const moving = smoothstep(0.15, 0.9, s) * (1 - p.aim * 0.55)

    if (p.dead > 0.5) {
      if (!fell.current) {
        fell.current = true
        actions.DeathFront?.reset().play()
      }
      w.DeathFront = 1
    } else if (p.seated > 0.5) {
      fell.current = false
      w.Drive = 1
    } else {
      fell.current = false
      const air = p.air * (1 - p.prone)
      const prone = p.prone * (1 - air)
      const crouch = p.crouch * (1 - p.prone) * (1 - air)
      const stand = (1 - p.crouch) * (1 - p.prone) * (1 - air)
      const run = smoothstep(3.3, 5.4, s)
      w.JumpLoop = air
      w.Prone = prone * (1 - moving)
      w.ProneCrawl = prone * moving
      w.Crouch = crouch * (1 - moving) * (1 - p.aim)
      w.CrouchAim = crouch * (1 - moving) * p.aim
      w.CrouchWalk = crouch * moving
      w.Idle = stand * (1 - moving) * (1 - p.aim)
      w.Aim = stand * (1 - moving) * p.aim
      w.Walk = stand * moving * (1 - run)
      w.Run = stand * moving * run

      /* reloading on your feet uses the motion-captured reload, played in step with the reload timer */
      const reloading = aim.reload > 0 ? stand * (1 - moving) : 0
      if (reloading > 0 && actions.Reload) {
        w.Reload = reloading
        w.Idle *= 1 - reloading
        w.Aim *= 1 - reloading
        actions.Reload.time = (0.08 + aim.reload * 0.84) * actions.Reload.getClip().duration
      }
      mocapReload.current = reloading > 0.5

      /* drinking: stand and drink; a medkit: drop to one knee while the hands work */
      if (aim.drink > 0 && actions.Drink) {
        for (const key of Object.keys(w)) w[key] = 0
        w.Drink = 1
        actions.Drink.time = (0.14 + aim.drink * 0.5) * actions.Drink.getClip().duration
      } else if (aim.heal > 0) {
        for (const key of Object.keys(w)) w[key] = 0
        w.Crouch = 1
      }
    }
    for (const [name, action] of Object.entries(actions)) action?.setEffectiveWeight(w[name] ?? 0)
    for (const [name, pace] of Object.entries(STRIDE)) actions[name]?.setEffectiveTimeScale(MathUtils.clamp(s / pace, 0.6, 1.6))
    /* these two are stepped by hand above, not by the clock */
    actions.Reload?.setEffectiveTimeScale(0)
    actions.Drink?.setEffectiveTimeScale(0)
  })

  /* after the clips have posed the skeleton: seat the body, and set the gun in the hands */
  useFrame(() => {
    const p = pose.current
    const body = group.current
    if (!body) return

    /* driving: move the body so the hips, not the feet, are at the seat */
    /* the prone clips hover a hand's width off the floor, so settle the body onto it */
    body.position.set(0, lift - p.prone * 0.17, 0)
    if (p.seated > 0.5 && bones.hips) {
      body.updateWorldMatrix(true, true)
      bones.hips.getWorldPosition(a)
      body.getWorldPosition(b)
      body.parent!.getWorldQuaternion(q1)
      a.sub(b).applyQuaternion(q1.invert())
      body.position.set(-a.x, lift - a.y, -a.z)
    }

    const id = combat.weapon
    const hold = HOLDS[id]
    for (const g of WEAPON_ORDER) guns[g].visible = g === id
    const fit = grip.current

    /* through the bolt-action's scope you see neither body nor gun; down iron sights, just the gun */
    const scoped = p.scope > 0.5
    const sighting = p.sights > 0.5 && !!OPTICS[id]
    body.visible = !scoped
    /* down the sights you look out from where your head is, so the head itself is tucked away */
    bones.head?.scale.setScalar(p.sights > 0.2 && OPTICS[id] ? 0.0001 : 1)
    const healing = aim.heal > 0
    const drinking = aim.drink > 0
    holder.visible = !scoped && p.seated < 0.5 && !healing && !drinking && p.dead < 0.5
    can.visible = drinking && body.visible
    bandage.visible = healing && body.visible
    if (!bones.rightHand || !holder.parent) return

    /* a can in the drinking hand, or a roll of bandage wound round the other forearm */
    if (drinking || healing) {
      body.updateWorldMatrix(true, true)
      body.parent!.getWorldQuaternion(q1)
      const frame = q1.clone()
      if (healing) {
        const [lu, ll, lh] = bones.left
        const [ru, rl, rh] = bones.right
        if (lu && ll && lh && ru && rl && rh) {
          /* hold the left forearm out in front, and circle the right hand round it */
          lu.getWorldPosition(c)
          const hold = c.clone().add(new Vector3(-0.1, -0.2, 0.34).applyQuaternion(frame))
          reach(lu, ll, lh, hold, new Vector3(0.6, -0.7, 0).applyQuaternion(frame))
          const turn = aim.heal * 3 * Math.PI * 2
          const wrap = hold.clone().add(new Vector3(-0.02 + Math.sin(turn) * 0.035, 0.03 + Math.cos(turn) * 0.07, -0.12 + Math.sin(turn) * 0.05).applyQuaternion(frame))
          reach(ru, rl, rh, wrap, new Vector3(-0.6, -0.7, -0.1).applyQuaternion(frame))
          body.updateWorldMatrix(true, true)
        }
      }
      /* the drinking clip lifts the left hand, so the can goes there; the bandage is in the right */
      const bone = healing ? bones.rightHand : (bones.left[2] ?? bones.rightHand)
      if (drinking) curl(bones.fingers[0], CAN.curl)
      const hand = palm(bone, healing ? bones.rightFinger : bones.leftFinger, new Vector3())
      const prop = healing ? bandage : can
      bone.getWorldQuaternion(q2)
      if (drinking) hand.add(a.set(CAN.off[0], CAN.off[1], CAN.off[2]).applyQuaternion(q2))
      prop.position.copy(holder.parent.worldToLocal(hand))
      prop.quaternion.copy(q1.copy(frame).invert()).multiply(q2)
      if (drinking) prop.rotateX(CAN.turn[0]).rotateY(CAN.turn[1]).rotateZ(CAN.turn[2])
      return
    }
    if (!fit || !holder.visible || sighting) return

    /* close the fingers of both hands */
    curl(bones.fingers[0], CURL.left)
    curl(bones.fingers[1], CURL.right)

    /* the gun rides in the right hand: hand, then its place in the hand, then back to its own grip */
    body.updateWorldMatrix(true, true)
    const palmFrame = new Matrix4().multiplyMatrices(bones.rightHand.matrixWorld, fit.gun)
    basis.makeTranslation(-hold.grip.x, -hold.grip.y, -hold.grip.z)
    holder.matrix.copy(holder.parent.matrixWorld).invert().multiply(palmFrame).multiply(basis)
    holder.updateMatrixWorld(true)

    /* while the motion-captured reload plays, the left hand is the animation's own */
    const [lu, ll, lh] = bones.left
    if (!lu || !ll || !lh || mocapReload.current) return
    /* otherwise it holds the foregrip or cups the fore-end; reloading without the
       clip (crouched, prone or on the move) it dips to the belt for a fresh magazine */
    const r = aim.reload
    const fetch = r > 0 ? smoothstep(0.15, 0.4, r) * (1 - smoothstep(0.55, 0.8, r)) : 0
    const want = supportHand(palmFrame, fit, hold, 0)
    const wrist = new Vector3().setFromMatrixPosition(want)
    body.parent!.getWorldQuaternion(q1)
    const frame = q1.clone()
    const pouch = body.parent!.localToWorld(new Vector3(0.2, 0.98 - p.crouch * 0.42, 0.12))
    reach(lu, ll, lh, wrist.lerp(pouch, fetch * (1 - p.prone)), new Vector3(0.55, -0.8, 0.1).applyQuaternion(frame))
    if (fetch < 0.3) {
      lh.parent!.updateWorldMatrix(true, false)
      basis.copy(lh.parent!.matrixWorld).invert().multiply(want).decompose(a, q1, b)
      lh.quaternion.copy(q1)
    }
  })

  /* down the sights the gun is lined up with your eye, after the camera has moved,
     and then both arms are brought onto it so you see your own hands holding it */
  useEffect(() => {
    const setHand = (hand: Object3D, world: Matrix4) => {
      hand.parent!.updateWorldMatrix(true, false)
      basis.copy(hand.parent!.matrixWorld).invert().multiply(world).decompose(a, q1, b)
      hand.quaternion.copy(q1)
    }
    viewGun.place = (camera) => {
      const id = combat.weapon
      const optic = OPTICS[id]
      const fit = grip.current
      const body = group.current
      if (!optic || pose.current.sights <= 0.5 || !holder.parent || !body) return
      /* your eye is on the sight's own axis, so the red dot sits dead centre */
      camera.updateMatrixWorld()
      holder.parent.updateWorldMatrix(true, false)
      /* gun space to camera space: muzzle (+x) goes into the screen (-z), up stays up */
      basis.makeBasis(v1.set(0, 0, -1), v2.set(0, 1, 0), v3.set(1, 0, 0))
      basis.setPosition(a.set(optic[0] - EYE_RELIEF, optic[1], optic[2]).applyMatrix4(basis).negate())
      const gunWorld = new Matrix4().multiplyMatrices(camera.matrixWorld, basis)
      holder.matrix.copy(holder.parent.matrixWorld).invert().multiply(gunWorld)
      holder.updateMatrixWorld(true)
      if (!fit) return

      const hold = HOLDS[id]
      const palmFrame = gunWorld.clone().multiply(basis.makeTranslation(hold.grip.x, hold.grip.y, hold.grip.z))
      const rightWant = palmFrame.clone().multiply(basis.copy(fit.gun).invert())
      const leftWant = supportHand(palmFrame, fit, hold, 0)
      body.updateWorldMatrix(true, true)
      body.parent!.getWorldQuaternion(q1)
      const frame = q1.clone()
      curl(bones.fingers[0], CURL.left)
      curl(bones.fingers[1], CURL.right)
      const [ru, rl, rh] = bones.right
      const [lu, ll, lh] = bones.left
      if (ru && rl && rh) {
        reach(ru, rl, rh, new Vector3().setFromMatrixPosition(rightWant), new Vector3(-0.6, -0.8, -0.2).applyQuaternion(frame))
        setHand(rh, rightWant)
      }
      if (lu && ll && lh) {
        reach(lu, ll, lh, new Vector3().setFromMatrixPosition(leftWant), new Vector3(0.55, -0.8, 0.1).applyQuaternion(frame))
        setHand(lh, leftWant)
      }
    }
    return () => {
      viewGun.place = null
    }
  }, [holder, pose, bones])

  return (
    <>
      <group ref={group} scale={size}>
        <primitive object={scene} />
      </group>
      <primitive object={holder} />
      <primitive object={can} />
      <primitive object={bandage} />
    </>
  )
}

useGLTF.preload(MODEL)
