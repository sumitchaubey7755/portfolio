import { Suspense, useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import { Vector3, type DirectionalLight, type Group, type PerspectiveCamera } from 'three'
import { STATIONS } from '../data'
import { aiming, consumeJump, consumeStance, getMove, look as lookInput } from '../input'
import { aim, nav, playerBody, playerPos, useGame, warp, type Stance } from '../state'
import { sound } from '../sound'
import { BUILDINGS, START, WORLD_RADIUS, doorPoint, isInside } from '../village'
import { WEAPONS, combat } from './combat'
import { SUN } from './sun'
import { Walker, viewGun, type Pose } from './Walker'

const DOORS = BUILDINGS.map((b) => ({ id: b.id, p: doorPoint(b) }))
const GRAVITY = 30
const JUMP = 8.8

/** Body shape, eye height and speeds for each way of holding yourself. */
const STANCES: Record<Stance, { half: number; radius: number; eye: number; walk: number; run: number }> = {
  stand: { half: 0.5, radius: 0.32, eye: 1.55, walk: 2.9, run: 6.4 },
  crouch: { half: 0.22, radius: 0.32, eye: 1.02, walk: 1.7, run: 2.6 },
  prone: { half: 0.02, radius: 0.3, eye: 0.42, walk: 0.9, run: 1.2 },
}
const height = (s: Stance) => (STANCES[s].half + STANCES[s].radius) * 2

const target = new Vector3()
const lookAt = new Vector3()

/** You: a physics-driven character with a camera that stays out of the walls. */
export function Player({ sun }: { sun: React.RefObject<DirectionalLight | null> }) {
  const body = useRef<RapierRigidBody>(null)
  const model = useRef<Group>(null)
  const { world, rapier } = useRapier()
  const heading = useRef(Math.PI)
  const yaw = useRef(0)
  const pitch = useRef(0.18)
  const speed = useRef(0)
  const vy = useRef(0)
  const camDist = useRef(4)
  const eye = useRef(1.55)
  const zoom = useRef(0)
  const first = useRef(true)
  const stance = useRef<Stance>('stand')
  const wasGrounded = useRef(true)
  const sinceGround = useRef(0)
  const jumpBuffer = useRef(0)
  const climbing = useRef(0)
  const rise = useRef(0)
  const pose = useRef<Pose>({ crouch: 0, prone: 0, air: 0, land: 0, aim: 0, scope: 0, sights: 0, seated: 0, dead: 0 })
  const wasDriving = useRef(false)

  /* made in an effect (not a memo) so it survives React's double mount in development */
  const controllerRef = useRef<ReturnType<typeof world.createCharacterController> | null>(null)
  useEffect(() => {
    const c = world.createCharacterController(0.04)
    c.enableAutostep(0.45, 0.2, true)
    c.enableSnapToGround(0.45)
    c.setMaxSlopeClimbAngle((58 * Math.PI) / 180)
    c.setMinSlopeSlideAngle((70 * Math.PI) / 180)
    controllerRef.current = c
    return () => {
      controllerRef.current = null
      world.removeCharacterController(c)
    }
  }, [world])

  useFrame(({ camera, clock, size }, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const game = useGame.getState()
    const playing = game.phase === 'play' && !game.resume && !game.showDone && !game.paused && !combat.dead
    const rb = body.current
    const controller = controllerRef.current
    if (!rb || !controller || rb.numColliders() === 0) return
    playerBody.current = rb
    const collider = rb.collider(0)
    const at = rb.translation()

    /* in the buggy your own body stops colliding and rides in the seat */
    const drive = combat.driving
    if (!!drive !== wasDriving.current) {
      wasDriving.current = !!drive
      collider.setEnabled(!drive)
      game.patch({ driving: !!drive })
    }

    /* looking around */
    if (warp.yaw !== null) {
      yaw.current = warp.yaw
      warp.yaw = null
    }
    if (warp.pitch !== null) {
      pitch.current = warp.pitch
      warp.pitch = null
    }
    /* reloading, healing and drinking take you out of the sights; you go back in after if still aiming */
    const busy = combat.reload > 0 || combat.healing > 0 || combat.drinking > 0
    const aimed = playing && !drive && !busy && (aiming.held || aiming.toggled)
    zoom.current += ((aimed ? 1 : 0) - zoom.current) * (1 - Math.exp(-12 * dt))
    aim.zoom = zoom.current
    if (playing) {
      const sens = 1 - zoom.current * 0.82
      yaw.current -= lookInput.dx * 0.005 * sens
      pitch.current = Math.min(1.1, Math.max(-0.6, pitch.current + lookInput.dy * 0.003 * sens))
    }
    lookInput.dx = 0
    lookInput.dy = 0

    /* standing, crouching and lying down: change the body's shape, if there is room to rise */
    const setStance = (next: Stance) => {
      if (next === stance.current) return
      if (height(next) > height(stance.current)) {
        const up = world.castRay(new rapier.Ray({ x: at.x, y: at.y + 0.3, z: at.z }, { x: 0, y: 1, z: 0 }), height(next) - 0.25, true, undefined, undefined, undefined, rb)
        if (up) return
      }
      /* a taller body needs room under it, or it ends up sunk into the floor */
      if (height(next) > height(stance.current)) rise.current = 0.14
      stance.current = next
      const s = STANCES[next]
      collider.setHalfHeight(s.half)
      collider.setRadius(s.radius)
      collider.setTranslationWrtParent({ x: 0, y: s.half + s.radius + 0.02, z: 0 })
      game.setStance(next)
    }
    const asked = consumeStance()
    if (playing && asked && !drive) setStance(stance.current === asked ? 'stand' : asked)
    if (drive && stance.current !== 'stand') setStance('stand')
    const shape = STANCES[stance.current]

    /* walking, relative to where the camera faces */
    const move = playing && !drive ? getMove() : { x: 0, z: 0, run: false }
    const moving = Math.hypot(move.x, move.z) > 0.05
    if (moving && zoom.current < 0.5) yaw.current -= move.x * 1.4 * dt
    if (drive && Math.abs(drive.speed) > 1.5) {
      /* the camera swings round behind the buggy as it turns */
      const behind = drive.heading + Math.PI - yaw.current
      yaw.current += Math.atan2(Math.sin(behind), Math.cos(behind)) * (1 - Math.exp(-2.2 * dt))
    }
    const fx = -Math.sin(yaw.current)
    const fz = -Math.cos(yaw.current)
    const pace = (combat.boost > 0 ? 1.12 : 1) * (combat.healing > 0 ? 0 : combat.drinking > 0 ? 0.45 : 1)
    const want = moving ? (move.run ? shape.run : shape.walk) * (1 - zoom.current * 0.4) * pace : 0
    speed.current += (want - speed.current) * (1 - Math.exp(-9 * dt))
    let dx = 0
    let dz = 0
    if (moving) {
      dx = fx * move.z - fz * move.x
      dz = fz * move.z + fx * move.x
      const len = Math.hypot(dx, dz) || 1
      /* stairs eat into your stride, so push a little harder while going up them */
      const push = 1 + climbing.current * 0.9
      dx = (dx / len) * speed.current * dt * push
      dz = (dz / len) * speed.current * dt * push
    }
    /* face the way you walk, or the way you aim */
    const faceX = zoom.current > 0.3 || !moving ? (zoom.current > 0.3 ? fx : Math.sin(heading.current)) : dx
    const faceZ = zoom.current > 0.3 || !moving ? (zoom.current > 0.3 ? fz : Math.cos(heading.current)) : dz
    const turn = Math.atan2(faceX, faceZ) - heading.current
    heading.current += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-11 * dt))

    /* jumping: a firm push off, quick fall, and a little forgiveness on timing */
    const grounded = controller.computedGrounded()
    sinceGround.current = grounded ? 0 : sinceGround.current + dt
    jumpBuffer.current = consumeJump() ? 0.14 : Math.max(0, jumpBuffer.current - dt)
    if (grounded && vy.current < 0) vy.current = 0
    if (playing && jumpBuffer.current > 0) {
      if (stance.current !== 'stand') {
        setStance('stand')
        jumpBuffer.current = 0
      } else if (sinceGround.current < 0.12) {
        vy.current = JUMP
        sinceGround.current = 1
        jumpBuffer.current = 0
        sound.jump()
      }
    }
    /* fall faster than you rise, so a jump feels weighty rather than floaty */
    vy.current -= GRAVITY * (vy.current < 0 ? 1.5 : 1) * dt
    const falling = vy.current
    if (!drive) controller.computeColliderMovement(collider, { x: dx, y: vy.current * dt, z: dz })
    const step = drive ? { x: 0, y: 0, z: 0 } : controller.computedMovement()
    const rising = controller.computedGrounded() && step.y > 0.004 ? 1 : 0
    climbing.current += (rising - climbing.current) * (1 - Math.exp(-8 * dt))
    let nx = at.x + step.x
    let ny = at.y + step.y
    let nz = at.z + step.z
    const r = Math.hypot(nx, nz)
    if (r > WORLD_RADIUS) {
      nx *= WORLD_RADIUS / r
      nz *= WORLD_RADIUS / r
    }
    if (rise.current > 0) {
      ny += rise.current
      rise.current = 0
    }
    if (drive) {
      nx = drive.x
      ny = drive.y
      nz = drive.z
      vy.current = 0
      heading.current = drive.heading
    }
    if (warp.to) {
      ;[nx, ny, nz] = warp.to
      warp.to = null
      vy.current = 0
    }
    if (ny < -5 && !drive) {
      nx = START.x
      ny = 0.2
      nz = START.z
    }
    rb.setNextKinematicTranslation({ x: nx, y: ny, z: nz })
    playerPos.set(nx, ny, nz)

    /* landing: a thud and a dip of the knees */
    const landed = controller.computedGrounded()
    if (landed && !wasGrounded.current && falling < -7) {
      pose.current.land = Math.min(1, -falling / 14)
      sound.thud()
    }
    wasGrounded.current = landed
    const p = pose.current
    const ease = 1 - Math.exp(-10 * dt)
    p.crouch += ((stance.current === 'crouch' ? 1 : 0) - p.crouch) * ease
    p.prone += ((stance.current === 'prone' ? 1 : 0) - p.prone) * ease
    p.air += ((sinceGround.current > 0.1 ? 1 : 0) - p.air) * (1 - Math.exp(-14 * dt))
    p.land *= Math.exp(-7 * dt)
    p.aim = zoom.current
    p.seated += ((drive ? 1 : 0) - p.seated) * ease
    aim.moving = Math.min(1, speed.current / 6)
    aim.crouch = p.crouch
    aim.prone = p.prone

    if (model.current) model.current.rotation.y = heading.current
    p.dead = combat.dead ? 1 : 0

    /* visiting: you are inside a building's walls */
    let near: string | null = null
    for (const b of BUILDINGS) if (isInside(b, nx, nz)) near = b.id
    if (game.phase === 'play' && near !== game.active) {
      const firstVisit = near !== null && !game.visited[near]
      game.enter(near)
      if (firstVisit) (useGame.getState().showDone ? sound.done : sound.stamp)()
    }

    /* which way to the next building that has not been visited */
    const next = STATIONS.find((s) => !game.visited[s.id])
    const door = next && DOORS.find((d) => d.id === next.id)
    nav.yaw = yaw.current
    if (door) {
      const tx = door.p[0] - nx
      const tz = door.p[1] - nz
      nav.angle = Math.atan2(tx * -fz + tz * fx, tx * fx + tz * fz)
      nav.dist = Math.hypot(tx, tz)
      nav.id = next.id
    } else {
      nav.id = ''
    }

    /* camera: over the shoulder, pulled in when a wall or roof is in the way, closer when aiming */
    /* kneeling over a medkit lowers the view with you */
    const eyeWant = combat.healing > 0 && stance.current === 'stand' ? STANCES.crouch.eye : shape.eye
    eye.current += (eyeWant - eye.current) * (1 - Math.exp(-9 * dt))
    const cam = camera as PerspectiveCamera
    /* aiming goes from over the shoulder into the scope: first person, magnified */
    const hasScope = WEAPONS[combat.weapon].scope
    const scope = Math.min(1, Math.max(0, (zoom.current - 0.45) / 0.45))
    p.scope = hasScope ? scope : 0
    p.sights = hasScope ? 0 : scope
    if ((hasScope && scope > 0.5) !== game.scoped) game.setScoped(hasScope && scope > 0.5)
    if ((!hasScope && scope > 0.5) !== game.sights) game.patch({ sights: !hasScope && scope > 0.5 })
    const fov = import.meta.env.DEV && warp.fov ? warp.fov : 55 - zoom.current * 12 - scope * (hasScope ? 29 : 5)
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    const cp = Math.cos(pitch.current)
    if (game.phase === 'intro') {
      const t = clock.elapsedTime * 0.05
      camera.position.set(Math.sin(t) * 46, 15, 20 + Math.cos(t) * 46)
      lookAt.set(0, 4, 0)
      first.current = true
    } else {
      const base = (size.width < size.height ? 6.5 : 4.6) * (drive ? 1.75 : 1)
      const wantDist = base * (0.85 + Math.max(0, pitch.current) * 0.5) * (1 - zoom.current * 0.6)
      const bx = -fx * cp
      const by = Math.sin(pitch.current)
      const bz = -fz * cp
      const side = 0.45 + zoom.current * 0.15
      const hx = nx - fz * side
      const hz = nz + fx * side
      const hy = ny + eye.current + (drive ? 0.55 : 0)
      const hit = world.castRay(new rapier.Ray({ x: hx, y: hy, z: hz }, { x: bx, y: by, z: bz }), wantDist + 0.4, true, undefined, undefined, undefined, rb)
      const toi = hit ? ((hit as unknown as { timeOfImpact?: number; toi?: number }).timeOfImpact ?? (hit as unknown as { toi: number }).toi) : Infinity
      const allowed = Math.max(0.45, Math.min(wantDist, toi - 0.3))
      /* snap in at once when blocked, ease back out when clear */
      camDist.current = allowed < camDist.current ? allowed : camDist.current + (allowed - camDist.current) * (1 - Math.exp(-5 * dt))
      target.set(hx + bx * camDist.current, hy + by * camDist.current - p.land * 0.12, hz + bz * camDist.current)
      /* through the scope the camera sits at your eye */
      if (scope > 0) {
        lookAt.set(nx + fx * 0.25, hy, nz + fz * 0.25)
        target.lerp(lookAt, scope * scope * (3 - 2 * scope))
      }
      if (first.current) {
        camera.position.copy(target)
        first.current = false
      } else {
        camera.position.lerp(target, 1 - Math.exp(-(18 + scope * 40) * dt))
      }
      lookAt.set(camera.position.x + fx * 30 * cp, camera.position.y - by * 30 - by * camDist.current * (1 - scope), camera.position.z + fz * 30 * cp)
    }
    camera.lookAt(lookAt)
    viewGun.place?.(camera)

    /* where shots appear to leave from */
    aim.muzzle.set(nx + Math.sin(heading.current) * 0.7, ny + eye.current - 0.22, nz + Math.cos(heading.current) * 0.7)
    if (scope > 0.5) aim.muzzle.set(camera.position.x + fx * 0.75 * cp, camera.position.y - Math.sin(pitch.current) * 0.75 - 0.07, camera.position.z + fz * 0.75 * cp)

    /* keep the sun's shadow area centred on you */
    if (sun.current) {
      const cx = game.phase === 'intro' ? 0 : nx
      const cz = game.phase === 'intro' ? 0 : nz
      sun.current.position.set(cx + SUN.x * 110, SUN.y * 110, cz + SUN.z * 110)
      sun.current.target.position.set(cx, 0, cz)
      sun.current.target.updateMatrixWorld()
    }
  })

  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[START.x, 0.2, START.z]} enabledRotations={[false, false, false]}>
      <CapsuleCollider args={[0.5, 0.32]} position={[0, 0.84, 0]} />
      <group ref={model}>
        <Suspense fallback={null}>
          <Walker speed={speed} pose={pose} />
        </Suspense>
      </group>
    </RigidBody>
  )
}
