import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { CuboidCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { Box3, Group, Quaternion, Vector3, type Mesh } from 'three'
import { consumeInteract, getMove } from '../input'
import { playerBody, playerPos, useGame, warp } from '../state'
import { WORLD_RADIUS, laneX } from '../village'
import { combat } from './combat'

/* An open-frame buggy you can drive. Press E beside it to get in or out. */

const PARKED: [number, number, number][] = [
  [laneX(46) + 5.2, 46, Math.PI],
  [laneX(-18) - 4.6, -18, 0.2],
]
/** Which way the downloaded model's nose points, as a turn about the vertical axis. */
const TUNE = { turn: -Math.PI / 2, length: 0.31, metres: 3.3, seat: [0, 0.33, -0.3] as [number, number, number] }
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__buggy = TUNE
const MODEL = '/assets/models/sketchfab/apocalyptic_off_road_buggy.glb'
const UP = new Vector3(0, 1, 0)
const quat = new Quaternion()

/** The buggy model, turned so its nose points the way the vehicle drives. */
function Body() {
  const { scene } = useGLTF(MODEL)
  const model = useMemo(() => {
    /* the model is rigged, so it needs a clone that brings its skeleton along */
    const m = cloneSkinned(scene)
    m.traverse((o) => {
      if ((o as Mesh).isMesh) {
        o.castShadow = true
        o.receiveShadow = true
        o.frustumCulled = false
      }
    })
    /* size and turn it, then measure it and sit it centred on its wheels */
    m.scale.setScalar(TUNE.length)
    m.rotation.y = TUNE.turn
    m.position.set(0, 0, 0)
    m.updateMatrixWorld(true)
    const box = new Box3().setFromObject(m, true)
    const fit = TUNE.metres / (box.max.z - box.min.z)
    m.scale.setScalar(TUNE.length * fit)
    m.updateMatrixWorld(true)
    box.setFromObject(m, true)
    m.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
    const holder = new Group()
    holder.add(m)
    return holder
  }, [scene])
  return <primitive object={model} />
}

function Vehicle({ index, start }: { index: number; start: [number, number, number] }) {
  const body = useRef<RapierRigidBody>(null)
  const { world } = useRapier()
  const st = useRef({ heading: start[2], speed: 0, steer: 0, vy: 0, mine: false })

  const controllerRef = useRef<ReturnType<typeof world.createCharacterController> | null>(null)
  useEffect(() => {
    const c = world.createCharacterController(0.05)
    c.enableAutostep(0.35, 0.3, true)
    c.enableSnapToGround(0.4)
    controllerRef.current = c
    return () => {
      controllerRef.current = null
      world.removeCharacterController(c)
    }
  }, [world])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const rb = body.current
    const controller = controllerRef.current
    if (!rb || !controller || rb.numColliders() === 0) return
    const s = st.current
    const game = useGame.getState()
    const live = game.phase === 'play' && !game.paused && !game.resume && !game.showDone && !combat.dead
    const at = rb.translation()
    const near = Math.hypot(playerPos.x - at.x, playerPos.z - at.z) < 3.4 && Math.abs(playerPos.y - at.y) < 2

    /* E gets in when you are beside it, and out when you are driving it */
    if (live && (s.mine || (near && !combat.driving))) {
      if (!s.mine && game.prompt !== 'Press E to drive the buggy') game.patch({ prompt: 'Press E to drive the buggy' })
      if (consumeInteract()) {
        if (s.mine) {
          s.mine = false
          combat.driving = null
          warp.to = [at.x - Math.cos(s.heading) * 2.1, at.y + 0.3, at.z + Math.sin(s.heading) * 2.1]
          game.patch({ prompt: '' })
        } else {
          s.mine = true
          game.patch({ prompt: 'W and S drive, A and D steer, E gets out' })
        }
      }
    } else if (!s.mine && !near && index === 0 && game.prompt && !combat.driving) {
      /* only one buggy needs to clear the prompt once you walk away from both */
      if (PARKED.every(([x, z]) => Math.hypot(playerPos.x - x, playerPos.z - z) > 3.6)) game.patch({ prompt: '' })
    }
    if (combat.dead) s.mine = false

    /* simple driving: throttle and brake, steering that tightens at low speed */
    const move = s.mine && live ? getMove() : { x: 0, z: 0, run: false }
    const top = move.z < 0 ? 7 : 19
    if (move.z !== 0) s.speed += move.z * (Math.sign(move.z) === Math.sign(s.speed) || s.speed === 0 ? 11 : 24) * dt
    else s.speed *= Math.exp(-2.4 * dt)
    s.speed = Math.min(top, Math.max(-7, s.speed))
    s.steer += (-move.x * 0.5 - s.steer) * (1 - Math.exp(-6 * dt))
    s.heading += s.steer * s.speed * dt * (0.55 / (1 + Math.abs(s.speed) * 0.03))

    const fx = Math.sin(s.heading)
    const fz = Math.cos(s.heading)
    s.vy -= 26 * dt
    /* the driver's own body must never count as an obstacle for the buggy */
    const driver = playerBody.current as RapierRigidBody | null
    controller.computeColliderMovement(
      rb.collider(0),
      { x: fx * s.speed * dt, y: s.vy * dt, z: fz * s.speed * dt },
      undefined,
      undefined,
      (other) => !driver || other.parent()?.handle !== driver.handle,
    )
    const step = controller.computedMovement()
    if (controller.computedGrounded()) s.vy = 0
    /* running into something solid stops you */
    const wanted = Math.abs(s.speed) * dt
    if (import.meta.env.DEV && s.mine) (TUNE as Record<string, unknown>).last = { speed: +s.speed.toFixed(2), wanted: +wanted.toFixed(3), moved: +Math.hypot(step.x, step.z).toFixed(3), grounded: controller.computedGrounded(), hits: controller.numComputedCollisions() }
    if (wanted > 0.01 && Math.hypot(step.x, step.z) < wanted * 0.45) s.speed *= 0.5
    let nx = at.x + step.x
    const ny = at.y + step.y
    let nz = at.z + step.z
    const r = Math.hypot(nx, nz)
    if (r > WORLD_RADIUS - 2) {
      nx *= (WORLD_RADIUS - 2) / r
      nz *= (WORLD_RADIUS - 2) / r
      s.speed *= 0.6
    }
    rb.setNextKinematicTranslation({ x: nx, y: ny, z: nz })
    rb.setNextKinematicRotation(quat.setFromAxisAngle(UP, s.heading))

    if (s.mine) {
      /* the driver's hips: sideways (to the driver's left), up, and forward from the buggy's centre */
      const [side, up, ahead] = TUNE.seat
      combat.driving = { x: nx + fx * ahead + fz * side, y: ny + up, z: nz + fz * ahead - fx * side, heading: s.heading, speed: s.speed }
      /* anyone you drive into at speed goes down */
      if (Math.abs(s.speed) > 5) {
        for (const m of combat.marks) {
          if (m.alive && Math.hypot(m.pos.x - nx, m.pos.z - nz) < 1.9 && m.hit(400, false)) game.toast('Enemy run over')
        }
      }
    }
  })

  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[start[0], 0.1, start[1]]} rotation={[0, start[2], 0]}>
      <CuboidCollider args={[0.85, 0.5, 1.6]} position={[0, 0.62, 0]} />
      <Suspense fallback={null}>
        <Body />
      </Suspense>
    </RigidBody>
  )
}

export function Buggies() {
  /* runs after both buggies: an E press nobody used is forgotten */
  useFrame(() => {
    consumeInteract()
  })
  return (
    <>
      {PARKED.map((p, i) => (
        <Vehicle key={i} index={i} start={p} />
      ))}
    </>
  )
}

useGLTF.preload(MODEL)
