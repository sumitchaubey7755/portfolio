import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { useRapier } from '@react-three/rapier'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { AnimationMixer, Group, Object3D, Vector3, type AnimationAction, type Material, type Mesh, type MeshStandardMaterial } from 'three'
import { aim, playerBody, playerPos, useGame } from '../state'
import { sound } from '../sound'
import { BUILDINGS, RANGE, ROCKS, START, TREES, WORLD_RADIUS, footprintDistance, laneX, rng, toLocal, toWorld } from '../village'
import { LEVELS, combat, shield, type Mark } from './combat'
import { BASE, STOREY, WALL } from './plan'
import { holdGun, reach } from './Walker'
import { useGuns } from './guns'
import { HOLDS } from './weapons'

/* Enemy soldiers: they patrol, spot you, and shoot. How many and how well depends on the level. */

const MODEL = '/assets/models/Soldier.glb'
type Level = (typeof LEVELS)[keyof typeof LEVELS]
type Point = [number, number, number]
type Plan = { kind: 'roamer' | 'guard' | 'lookout'; path: Point[] }

/** Open ground an enemy can walk over without clipping through anything. */
function walkable(x: number, z: number) {
  if (Math.hypot(x, z) > WORLD_RADIUS - 5) return false
  if (TREES.some((t) => Math.hypot(x - t[0], z - t[1]) < 1.3)) return false
  if (ROCKS.some((r) => Math.hypot(x - r[0], z - r[1]) < 2.2)) return false
  for (const b of BUILDINGS) {
    if (footprintDistance(b, x, z) < 1.5) return false
    const [lx, lz] = toLocal(b, x, z)
    if (Math.abs(lx) < 9.5 && Math.abs(lz + b.d / 2 + RANGE.berm) < 2.4) return false
    if (Math.abs(lx) < 2.6 && Math.abs(lz + b.d / 2 + RANGE.bench) < 1.5) return false
  }
  return true
}

function clearLine(ax: number, az: number, bx: number, bz: number) {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.7)
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0
    if (!walkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false
  }
  return true
}

/** Where each enemy lives: some roam outside, some guard a ground floor, some watch from a balcony. */
function plan(count: number): Plan[] {
  const rnd = rng(101)
  const roamers: Plan[] = []
  const homes: [number, number][] = []
  for (let j = 0; j < 9; j++) {
    const z = 14 - j * 9.5
    homes.push([laneX(z) + (j % 2 ? 4 : -4), z])
  }
  for (const b of BUILDINGS.slice(2)) homes.push(toWorld(b, 5, -(b.d / 2 + 9)))
  for (const [hx, hz] of homes) {
    if (Math.hypot(hx - START.x, hz - START.z) < 34) continue
    const path: Point[] = []
    for (let tries = 0; path.length < 4 && tries < 80; tries++) {
      const x = hx + (rnd() - 0.5) * 26
      const z = hz + (rnd() - 0.5) * 26
      if (!walkable(x, z)) continue
      const last = path[path.length - 1]
      if (last && (Math.hypot(x - last[0], z - last[2]) < 5 || !clearLine(last[0], last[2], x, z))) continue
      path.push([x, 0, z])
    }
    if (path.length >= 2) roamers.push({ kind: 'roamer', path })
  }

  const guards: Plan[] = BUILDINGS.slice(2).map((b) => {
    const door = -b.w / 2 + WALL + 1.15 + 1.5 + 1.1
    const at = (lx: number, lz: number, y: number): Point => {
      const [x, z] = toWorld(b, lx, lz)
      return [x, y, z]
    }
    return { kind: 'guard', path: [at(0, b.d / 2 + 3.4, 0), at(0, b.d / 2 - 1.3, BASE), at(door, 1.2, BASE), at(door, -1.6, BASE)] }
  })

  const lookouts: Plan[] = BUILDINGS.slice(2)
    .filter((b) => b.floors > 1)
    .map((b) => {
      const [x, z] = toWorld(b, 0.5, b.d / 2 + 0.7)
      return { kind: 'lookout', path: [[x, BASE + STOREY, z]] }
    })

  /* deal them out in turn, so every level gets a mix */
  const out: Plan[] = []
  const piles = [roamers, guards, roamers, lookouts, guards, roamers]
  for (let i = 0; out.length < count && i < 200; i++) {
    const next = piles[i % piles.length].shift()
    if (next) out.push(next)
    else if (piles.every((p) => p.length === 0)) break
  }
  return out
}

type Unit = Mark & {
  plan: Plan
  root: Group
  body: Object3D
  holder: Group
  gripMark: Object3D
  guardMark: Object3D
  mixer: AnimationMixer
  acts: { idle: AnimationAction; walk: AnimationAction; run: AnimationAction }
  arms: (Object3D | undefined)[]
  hp: number
  heading: number
  step: number
  dir: 1 | -1
  wait: number
  mode: 'patrol' | 'alert'
  sees: boolean
  alertFor: number
  lastSeen: number
  seenAt: Vector3
  shootIn: number
  lookIn: number
  speed: number
  raise: number
  fallen: number
}

const tinted = new Map<Material, Material>()
const eye = new Vector3()
const to = new Vector3()
const TRACERS = 8

function Squad({ level }: { level: Level }) {
  const { scene, animations } = useGLTF(MODEL)
  const { world, rapier } = useRapier()
  const makeGun = useGuns()
  const tracers = useRef<(Mesh | null)[]>([])
  const tracerLife = useRef<number[]>(Array(TRACERS).fill(0))
  const nextTracer = useRef(0)
  const recent = useRef<number[]>([])

  const units = useMemo<Unit[]>(() => {
    const clip = (name: string) => animations.find((a) => a.name === name)!
    return plan(level.count).map((p, i) => {
      const root = new Group()
      const body = cloneSkinned(scene)
      body.rotation.y = Math.PI
      body.traverse((o) => {
        const mesh = o as Mesh
        if (!mesh.isMesh) return
        mesh.castShadow = true
        mesh.frustumCulled = false
        /* enemies wear a darker, redder kit so you can tell them from yourself */
        const original = mesh.material as Material
        let m = tinted.get(original)
        if (!m) {
          m = original.clone()
          ;(m as MeshStandardMaterial).color.set('#c9705a')
          tinted.set(original, m)
        }
        mesh.material = m
      })
      const holder = new Group()
      const gripMark = new Object3D()
      gripMark.position.copy(HOLDS.rifle.grip)
      const guardMark = new Object3D()
      guardMark.position.copy(HOLDS.rifle.guard)
      holder.add(makeGun('rifle'), gripMark, guardMark)
      root.add(body, holder)
      const mixer = new AnimationMixer(body)
      const acts = { idle: mixer.clipAction(clip('Idle')), walk: mixer.clipAction(clip('Walk')), run: mixer.clipAction(clip('Run')) }
      Object.values(acts).forEach((a) => a.play())
      mixer.setTime(i * 0.37)
      const bone = (name: string) => body.getObjectByName(`mixamorig${name}`)
      const [x, y, z] = p.path[0]
      const unit: Unit = {
        plan: p,
        root,
        body,
        holder,
        gripMark,
        guardMark,
        mixer,
        acts,
        arms: [bone('RightArm'), bone('RightForeArm'), bone('RightHand'), bone('LeftArm'), bone('LeftForeArm'), bone('LeftHand')],
        pos: new Vector3(x, y, z),
        alive: true,
        hp: level.health,
        heading: i * 1.7,
        step: 0,
        dir: 1,
        wait: i * 0.6,
        mode: 'patrol',
        sees: false,
        alertFor: 0,
        lastSeen: -100,
        seenAt: new Vector3(),
        shootIn: 0,
        lookIn: i * 0.03,
        speed: 0,
        raise: 0,
        fallen: 0,
        hit(damage: number) {
          if (!unit.alive) return false
          unit.hp -= damage
          unit.mode = 'alert'
          unit.alertFor = Math.max(unit.alertFor, level.react * 0.6)
          unit.lastSeen = performance.now() / 1000
          unit.seenAt.copy(playerPos)
          if (unit.hp > 0) return false
          unit.alive = false
          sound.down()
          const game = useGame.getState()
          const left = game.enemiesLeft - 1
          game.patch({ enemiesLeft: left })
          if (left === 0) game.toast('Area clear: every enemy is down')
          return true
        },
      }
      return unit
    })
  }, [scene, animations, level, makeGun])

  useEffect(() => {
    shield()
    combat.marks = units
    useGame.getState().patch({ enemiesLeft: units.length, enemiesTotal: units.length })
    return () => {
      combat.marks = []
      units.forEach((u) => u.mixer.stopAllAction())
    }
  }, [units])

  const hurtPlayer = (amount: number) => {
    if (combat.dead) return
    combat.hp -= amount
    sound.hurt()
    const game = useGame.getState()
    if (combat.hp <= 0) {
      combat.hp = 0
      combat.dead = true
      combat.driving = null
      game.patch({ hp: 0, dead: true, lastHurt: performance.now() })
    } else {
      game.patch({ hp: Math.round(combat.hp), lastHurt: performance.now() })
    }
  }

  const shoot = (u: Unit, dist: number) => {
    /* harder to hit when far away, low to the ground, moving fast or driving */
    let chance = level.accuracy * Math.min(1, Math.max(0.15, 1.35 - dist / level.range))
    chance *= 1 - aim.crouch * 0.25 - aim.prone * 0.5
    chance *= 1 - aim.moving * 0.3
    if (combat.driving) chance *= 0.6
    const hit = Math.random() < chance
    eye.set(u.pos.x + Math.sin(u.heading) * 0.7, u.pos.y + 1.4, u.pos.z + Math.cos(u.heading) * 0.7)
    to.set(playerPos.x, playerPos.y + 1.1 - aim.prone * 0.8, playerPos.z)
    if (!hit) to.set(to.x + (Math.random() - 0.5) * 2.4, to.y + (Math.random() - 0.3) * 1.6, to.z + (Math.random() - 0.5) * 2.4)
    const i = nextTracer.current++ % TRACERS
    const t = tracers.current[i]
    if (t) {
      t.position.copy(eye).lerp(to, 0.5)
      t.lookAt(to)
      t.scale.set(1, 1, eye.distanceTo(to))
      t.visible = true
      tracerLife.current[i] = 0.06
    }
    sound.shot('rifle', Math.min(0.55, Math.max(0.06, 1 - dist / 70)))
    if (hit) hurtPlayer(level.damage * (0.8 + Math.random() * 0.4))
  }

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const now = performance.now() / 1000
    const game = useGame.getState()
    const live = game.phase === 'play' && !game.paused && !game.resume && !game.showDone
    const heard = clock.elapsedTime - combat.noise.at < 0.25

    tracerLife.current.forEach((life, i) => {
      if (life <= 0) return
      tracerLife.current[i] = life - dt
      if (life - dt <= 0 && tracers.current[i]) tracers.current[i]!.visible = false
    })

    for (const u of units) {
      if (!u.alive) {
        /* fall over and stay down */
        if (u.fallen < 1) {
          u.fallen = Math.min(1, u.fallen + dt * 2.6)
          u.root.rotation.x = -u.fallen * (Math.PI / 2)
          u.root.position.y = u.pos.y + u.fallen * 0.12
          u.holder.visible = false
        }
        continue
      }
      if (!live) continue

      const dx = playerPos.x - u.pos.x
      const dz = playerPos.z - u.pos.z
      const dist = Math.hypot(dx, dz)

      /* can they see you? checked a few times a second */
      u.lookIn -= dt
      if (u.lookIn <= 0) {
        u.lookIn = 0.2
        u.sees = false
        const inView = dist < 10 || Math.sin(u.heading) * dx + Math.cos(u.heading) * dz > dist * 0.2
        if (!combat.dead && now > combat.safeUntil && dist < level.range && (inView || u.mode === 'alert')) {
          eye.set(u.pos.x, u.pos.y + 1.55, u.pos.z)
          to.set(playerPos.x, playerPos.y + 1.2 - aim.crouch * 0.4 - aim.prone * 0.9, playerPos.z).sub(eye)
          const len = to.length()
          const hit = world.castRay(new rapier.Ray(eye, to.divideScalar(len)), len, true, undefined, undefined, undefined, playerBody.current as never)
          const toi = hit ? ((hit as unknown as { timeOfImpact?: number; toi?: number }).timeOfImpact ?? (hit as unknown as { toi: number }).toi) : Infinity
          u.sees = toi > len - 0.5
        }
        if (u.sees) {
          u.lastSeen = now
          u.seenAt.copy(playerPos)
          u.mode = 'alert'
        }
      }
      if (heard && Math.hypot(combat.noise.x - u.pos.x, combat.noise.z - u.pos.z) < 48) {
        u.mode = 'alert'
        u.lastSeen = now
        u.seenAt.set(combat.noise.x, u.pos.y, combat.noise.z)
      }
      if (u.mode === 'alert' && now - u.lastSeen > 5) {
        u.mode = 'patrol'
        u.alertFor = 0
      }

      let moveX = 0
      let moveZ = 0
      let pace = 0
      let faceX = Math.sin(u.heading)
      let faceZ = Math.cos(u.heading)

      if (u.mode === 'alert') {
        faceX = u.seenAt.x - u.pos.x
        faceZ = u.seenAt.z - u.pos.z
        const far = Math.hypot(faceX, faceZ)
        if (u.sees) {
          u.alertFor += dt
          if (u.alertFor > level.react) {
            u.shootIn -= dt
            if (u.shootIn <= 0) {
              /* only so many of them fire in the same second, so a crowd does not cut you down at once */
              recent.current = recent.current.filter((t) => now - t < 1)
              if (recent.current.length >= level.volley) {
                u.shootIn = 0.25 + Math.random() * 0.3
              } else {
                recent.current.push(now)
                u.shootIn = level.pause * (0.75 + Math.random() * 0.6)
                shoot(u, dist)
              }
            }
          }
        }
        /* roamers close in, or go and look where they last saw or heard you */
        if (u.plan.kind === 'roamer' && far > (u.sees ? 15 : 2.5)) {
          moveX = faceX / far
          moveZ = faceZ / far
          pace = u.sees ? 3.4 : 2.6
        }
      } else if (u.plan.kind === 'lookout') {
        u.heading += Math.sin(clock.elapsedTime * 0.4 + u.pos.x) * 0.6 * dt
        faceX = Math.sin(u.heading)
        faceZ = Math.cos(u.heading)
      } else {
        const target = u.plan.path[u.step]
        const tx = target[0] - u.pos.x
        const tz = target[2] - u.pos.z
        const far = Math.hypot(tx, tz)
        if (far < 0.35) {
          u.wait -= dt
          if (u.wait <= 0) {
            u.wait = 1.2 + Math.random() * 3
            if (u.step + u.dir < 0 || u.step + u.dir >= u.plan.path.length) u.dir = -u.dir as 1 | -1
            u.step += u.dir
          }
        } else {
          moveX = faceX = tx / far
          moveZ = faceZ = tz / far
          pace = 1.45
          u.pos.y += (target[1] - u.pos.y) * Math.min(1, dt * 5)
        }
      }

      if (pace > 0) {
        const nx = u.pos.x + moveX * pace * dt
        const nz = u.pos.z + moveZ * pace * dt
        /* guards keep to their known route; anyone on open ground checks the next step */
        if (u.plan.kind === 'guard' ? u.mode === 'patrol' : walkable(nx, nz)) {
          u.pos.x = nx
          u.pos.z = nz
        } else {
          pace = 0
        }
      }
      u.speed += (pace - u.speed) * (1 - Math.exp(-8 * dt))
      const turn = Math.atan2(faceX, faceZ) - u.heading
      u.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-(u.mode === 'alert' ? 9 : 5) * dt))

      /* pose: walk cycle, then the rifle carried low or raised to fire */
      u.root.position.copy(u.pos)
      u.root.rotation.y = u.heading
      const moving = Math.min(1, u.speed / 1.4)
      const running = Math.min(1, Math.max(0, (u.speed - 2) / 1.4))
      u.acts.idle.setEffectiveWeight(1 - moving)
      u.acts.walk.setEffectiveWeight(moving * (1 - running))
      u.acts.run.setEffectiveWeight(moving * running)
      u.acts.walk.setEffectiveTimeScale(Math.max(0.6, u.speed / 1.55))
      u.mixer.update(dt)
      u.raise += ((u.mode === 'alert' && u.sees ? 1 : 0) - u.raise) * (1 - Math.exp(-7 * dt))
      holdGun(u.holder, HOLDS.rifle.grip, u.raise)
      if (dist < 70) {
        u.root.updateWorldMatrix(true, true)
        const frame = u.root.quaternion
        const [ru, rl, rh, lu, ll, lh] = u.arms
        if (ru && rl && rh) reach(ru, rl, rh, u.gripMark.getWorldPosition(new Vector3()), new Vector3(-0.5, -0.8, -0.35).applyQuaternion(frame))
        if (lu && ll && lh) reach(lu, ll, lh, u.guardMark.getWorldPosition(new Vector3()), new Vector3(0.55, -0.8, 0.1).applyQuaternion(frame))
      }
    }
  })

  return (
    <>
      {units.map((u, i) => (
        <primitive key={i} object={u.root} />
      ))}
      {Array.from({ length: TRACERS }, (_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            tracers.current[i] = m
          }}
          visible={false}
        >
          <boxGeometry args={[0.02, 0.02, 1]} />
          <meshBasicMaterial color={[5, 1.6, 1]} toneMapped={false} transparent opacity={0.75} />
        </mesh>
      ))}
    </>
  )
}

/** Enemies appear when you drop in, unless you chose to play with none. */
export function Enemies() {
  const difficulty = useGame((s) => s.difficulty)
  const playing = useGame((s) => s.phase === 'play')
  if (!playing || difficulty === 'none') return null
  return <Squad key={difficulty} level={LEVELS[difficulty]} />
}
