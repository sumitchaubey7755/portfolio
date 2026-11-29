import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CuboidCollider, RigidBody, useRapier } from '@react-three/rapier'
import { AdditiveBlending, CanvasTexture, Color, DoubleSide, Object3D, SRGBColorSpace, Vector3, type Group, type InstancedMesh, type Mesh, type PointLight, type Sprite } from 'three'
import { consumeFire, consumeReload, consumeUse, consumeWeapon, look, trigger } from '../input'
import { aim, playerBody, useGame } from '../state'
import { sound } from '../sound'
import { BUILDINGS, RANGE, toWorld } from '../village'
import { WEAPONS, WEAPON_ORDER, combat, type WeaponId } from './combat'
import { pbr, scaledBox } from './textures'

/* The rifle's shots, and the range of knock-down targets behind every building. */

const MEDKIT_TIME = 3
const DRINK_TIME = 2.6
const BOARD = { w: 0.62, h: 1.05, base: 0.75 }
const SPARKS = 64
const HOLES = 60
const SPARK = new Color(4, 2.6, 1)
const BLOOD = new Color(1.6, 0.08, 0.06)
const normal = new Vector3()

/** A soft star of light for the muzzle flash. */
function flashTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const glow = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  glow.addColorStop(0, 'rgba(255,250,220,1)')
  glow.addColorStop(0.25, 'rgba(255,200,90,0.85)')
  glow.addColorStop(1, 'rgba(255,120,20,0)')
  g.fillStyle = glow
  g.fillRect(0, 0, 128, 128)
  g.globalCompositeOperation = 'lighter'
  g.strokeStyle = 'rgba(255,230,170,0.9)'
  g.lineWidth = 5
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3
    g.beginPath()
    g.moveTo(64, 64)
    g.lineTo(64 + Math.cos(a) * 60, 64 + Math.sin(a) * 60)
    g.stroke()
  }
  return new CanvasTexture(c)
}

type Target = { x: number; z: number; nx: number; nz: number; yaw: number; down: number; want: number; resetAt: number }

const origin = new Vector3()
const dir = new Vector3()
const point = new Vector3()
const dummy = new Object3D()

/** A buff board with a dark figure and scoring rings, like a real range target. */
function targetTexture() {
  const W = 256
  const H = Math.round((W * BOARD.h) / BOARD.w)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  g.fillStyle = '#c9b48a'
  g.fillRect(0, 0, W, H)
  g.fillStyle = '#23262a'
  g.beginPath()
  g.arc(W / 2, H * 0.16, H * 0.115, 0, Math.PI * 2)
  g.fill()
  g.beginPath()
  g.moveTo(W * 0.06, H)
  g.lineTo(W * 0.06, H * 0.42)
  g.quadraticCurveTo(W * 0.08, H * 0.29, W * 0.38, H * 0.27)
  g.lineTo(W * 0.62, H * 0.27)
  g.quadraticCurveTo(W * 0.92, H * 0.29, W * 0.94, H * 0.42)
  g.lineTo(W * 0.94, H)
  g.closePath()
  g.fill()
  g.strokeStyle = 'rgba(240, 232, 210, 0.85)'
  g.lineWidth = 3
  for (const r of [0.07, 0.14, 0.21]) {
    g.beginPath()
    g.ellipse(W / 2, H * 0.55, H * r, H * r * 1.15, 0, 0, Math.PI * 2)
    g.stroke()
  }
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Points for where a shot lands on the board: u across, v up, both from its centre. */
function scoreAt(u: number, v: number) {
  const h = BOARD.h
  if (Math.hypot(u, v - h * 0.34) < h * 0.115) return 10
  if (v < h * 0.23 && Math.abs(u) < BOARD.w * 0.44) return Math.hypot(u, (v + h * 0.05) / 1.15) < h * 0.14 ? 8 : 5
  return 2
}

export function Shooting() {
  const { world, rapier } = useRapier()
  const camera = useThree((s) => s.camera)
  const groups = useRef<(Group | null)[]>([])
  const sparks = useRef<InstancedMesh>(null)
  const tracer = useRef<Mesh>(null)
  const flash = useRef<PointLight>(null)
  const burst = useRef<Sprite>(null)
  const holes = useRef<InstancedMesh>(null)
  const nextHole = useRef(0)
  const flare = useMemo(flashTexture, [])
  const state = useRef({ cooldown: 0, tracer: 0, flash: 0, hudClock: 0 })
  const bits = useMemo(() => Array.from({ length: SPARKS }, () => ({ p: new Vector3(0, -50, 0), v: new Vector3(), life: 0 })), [])
  const nextBit = useRef(0)

  const targets = useMemo<Target[]>(
    () =>
      BUILDINGS.flatMap((b) =>
        RANGE.targets.map(([lx, back]) => {
          const [x, z] = toWorld(b, lx, -(b.d / 2 + back))
          const nx = Math.sin(b.rot)
          const nz = Math.cos(b.rot)
          return { x, z, nx, nz, yaw: b.rot, down: 0, want: 0, resetAt: 0 }
        }),
      ),
    [],
  )

  const board = useMemo(targetTexture, [])
  const earth = useMemo(() => pbr('dirt'), [])
  const wood = useMemo(() => pbr('weathered_brown_planks'), [])
  const bermGeo = useMemo(() => scaledBox(16, 2.6, 2.4, 2.5), [])

  useLayoutEffect(() => {
    if (tracer.current) tracer.current.visible = false
    dummy.scale.setScalar(0)
    dummy.updateMatrix()
    for (let i = 0; i < HOLES; i++) holes.current?.setMatrixAt(i, dummy.matrix)
    for (let i = 0; i < SPARKS; i++) sparks.current?.setColorAt(i, SPARK)
    dummy.scale.setScalar(1)
  }, [])

  const startReload = (id: WeaponId) => {
    if (combat.reload > 0 || combat.ammo[id] >= WEAPONS[id].mag) return
    combat.reload = combat.reloadTotal = WEAPONS[id].reload
    sound.reload()
    useGame.getState().setAmmo(combat.ammo[id], true)
  }

  const fire = (now: number) => {
    const st = state.current
    const id = combat.weapon
    const gun = WEAPONS[id]
    camera.getWorldPosition(origin)
    camera.getWorldDirection(dir)

    /* shots scatter more when you move or fire from the hip, less when you are low or aiming */
    const steady = (1 - aim.zoom * 0.65) * (1 + aim.moving * 0.9) * (1 - aim.crouch * 0.3) * (1 - aim.prone * 0.5)
    const scatter = gun.spread * steady
    dir.x += (Math.random() - 0.5) * 2 * scatter
    dir.y += (Math.random() - 0.5) * 2 * scatter
    dir.z += (Math.random() - 0.5) * 2 * scatter
    dir.normalize()

    /* how far the shot travels before it meets something solid */
    const hit = world.castRayAndGetNormal(new rapier.Ray(origin, dir), 500, true, undefined, undefined, undefined, playerBody.current as never)
    const wall = hit ? ((hit as unknown as { timeOfImpact?: number; toi?: number }).timeOfImpact ?? (hit as unknown as { toi: number }).toi) : 500

    /* does it cross a standing target first? */
    let best = wall
    let struck: Target | null = null
    let points = 0
    for (const t of targets) {
      if (t.want > 0) continue
      const facing = dir.x * t.nx + dir.z * t.nz
      if (Math.abs(facing) < 0.05) continue
      const dist = ((t.x - origin.x) * t.nx + (t.z - origin.z) * t.nz) / facing
      if (dist <= 0 || dist >= best) continue
      point.copy(origin).addScaledVector(dir, dist)
      const u = (point.x - t.x) * t.nz - (point.z - t.z) * t.nx
      const v = point.y - (BOARD.base + BOARD.h / 2)
      if (Math.abs(u) > BOARD.w / 2 || Math.abs(v) > BOARD.h / 2) continue
      best = dist
      struck = t
      points = scoreAt(u, v)
    }

    /* or an enemy? each is treated as an upright cylinder, with the head on top */
    let victim: (typeof combat.marks)[number] | null = null
    let head = false
    const flat = dir.x * dir.x + dir.z * dir.z
    if (flat > 1e-6) {
      for (const m of combat.marks) {
        if (!m.alive) continue
        const along = ((m.pos.x - origin.x) * dir.x + (m.pos.z - origin.z) * dir.z) / flat
        if (along <= 0 || along >= best) continue
        point.copy(origin).addScaledVector(dir, along)
        if (Math.hypot(point.x - m.pos.x, point.z - m.pos.z) > 0.36) continue
        const up = point.y - m.pos.y
        if (up < 0 || up > 1.82) continue
        best = along
        victim = m
        head = up > 1.48
        struck = null
      }
    }

    point.copy(origin).addScaledVector(dir, best)
    const game = useGame.getState()
    if (victim) {
      const killed = victim.hit(gun.damage * (head ? 2.2 : 1), head)
      points = killed ? 50 : 2
      game.patch({ lastHit: performance.now() })
      if (killed) game.toast(head ? 'Enemy down with a headshot' : 'Enemy down')
    } else if (struck) {
      struck.want = 1
      struck.resetAt = now + 3.5
      sound.ding()
    }
    game.shot(points)
    combat.noise.x = origin.x
    combat.noise.z = origin.z
    combat.noise.at = now

    /* a bullet hole where it hits something solid */
    if (!victim && !struck && hit && holes.current) {
      normal.set(hit.normal.x, hit.normal.y, hit.normal.z)
      const i = nextHole.current++ % HOLES
      dummy.position.copy(point).addScaledVector(normal, 0.012)
      dummy.lookAt(point.x + normal.x, point.y + normal.y, point.z + normal.z)
      dummy.scale.setScalar(0.8 + Math.random() * 0.5)
      dummy.updateMatrix()
      holes.current.setMatrixAt(i, dummy.matrix)
      holes.current.instanceMatrix.needsUpdate = true
      dummy.rotation.set(0, 0, 0)
    }

    /* sparks (or a red puff on an enemy) where it lands, a tracer, a flash, and a kick upwards */
    for (let i = 0; i < (victim ? 9 : 6); i++) {
      const slot = nextBit.current % SPARKS
      sparks.current?.setColorAt(slot, victim ? BLOOD : SPARK)
      const b = bits[nextBit.current++ % SPARKS]
      b.p.copy(point)
      b.v.set((Math.random() - 0.5) * 4, 1 + Math.random() * 3.5, (Math.random() - 0.5) * 4).addScaledVector(dir, -2)
      b.life = 0.3 + Math.random() * 0.3
    }
    if (tracer.current) {
      const len = aim.muzzle.distanceTo(point)
      tracer.current.position.copy(aim.muzzle).lerp(point, 0.5)
      tracer.current.lookAt(point)
      tracer.current.scale.set(1, 1, len)
      tracer.current.visible = true
    }
    if (sparks.current?.instanceColor) sparks.current.instanceColor.needsUpdate = true
    st.tracer = 0.05
    st.flash = 0.06
    if (burst.current) {
      burst.current.material.rotation = Math.random() * Math.PI
      burst.current.scale.setScalar((id === 'bolt' ? 0.85 : id === 'pistol' ? 0.4 : 0.6) * (0.8 + Math.random() * 0.4))
    }
    look.dy -= gun.kick
    look.dx += (Math.random() - 0.5) * gun.kick * 0.6
    sound.shot(id)

    combat.ammo[id] -= 1
    st.cooldown = gun.cooldown
    if (combat.ammo[id] <= 0) startReload(id)
    else if (id === 'bolt') sound.bolt()
    game.setAmmo(combat.ammo[id], combat.reload > 0)
  }

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const st = state.current
    const game = useGame.getState()
    const playing = game.phase === 'play' && !game.resume && !game.showDone && !game.paused && !combat.dead
    const armed = playing && !combat.driving
    const now = clock.elapsedTime
    const id = combat.weapon

    st.cooldown = Math.max(0, st.cooldown - dt)
    if (combat.reload > 0) {
      combat.reload -= dt
      if (combat.reload <= 0) {
        combat.reload = 0
        combat.ammo[id] = WEAPONS[id].mag
        game.setAmmo(combat.ammo[id], false)
      }
    }
    aim.reload = combat.reload > 0 ? 1 - combat.reload / combat.reloadTotal : 0
    aim.heal = combat.healing > 0 ? 1 - combat.healing / MEDKIT_TIME : 0
    aim.drink = combat.drinking > 0 ? 1 - combat.drinking / DRINK_TIME : 0

    /* switching guns cancels a reload and takes a moment */
    const key = consumeWeapon()
    if (armed && key) {
      const next = WEAPON_ORDER.find((w) => WEAPONS[w].key === key)
      if (next && combat.owned[next] && next !== id) {
        combat.weapon = next
        combat.reload = 0
        st.cooldown = 0.35
        game.patch({ weapon: next, ammo: combat.ammo[next], reloading: false })
        sound.bolt()
      }
    }

    const wantsReload = consumeReload()
    const pressed = consumeFire()
    if (armed && wantsReload && !(combat.healing > 0 || combat.drinking > 0)) startReload(combat.weapon)
    const pulling = pressed || (WEAPONS[combat.weapon].auto && trigger.held)
    const busy = combat.healing > 0 || combat.drinking > 0
    if (armed && pulling && !busy) {
      if (combat.reload > 0 || combat.ammo[combat.weapon] <= 0) {
        if (pressed) sound.empty()
      } else if (st.cooldown <= 0) fire(now)
    }

    /* medkits take a moment to apply; energy drinks work at once and wear off */
    const use = consumeUse()
    const free = combat.healing <= 0 && combat.drinking <= 0 && combat.reload <= 0
    if (playing && free && use === 'medkit' && combat.medkits > 0 && combat.hp < 100) {
      combat.medkits -= 1
      combat.healing = MEDKIT_TIME
      game.patch({ medkits: combat.medkits, healing: true, using: 'Using medkit' })
    }
    if (playing && free && use === 'drink' && combat.drinks > 0) {
      combat.drinks -= 1
      combat.drinking = DRINK_TIME
      game.patch({ drinks: combat.drinks, healing: true, using: 'Drinking' })
    }
    if (combat.drinking > 0) {
      combat.drinking -= dt
      if (combat.drinking <= 0) {
        combat.drinking = 0
        combat.boost = Math.min(90, combat.boost + 40)
        sound.pickup()
        game.patch({ healing: false, using: '' })
        game.toast('Energy drink: faster and slowly healing for 40 seconds')
      }
    }
    if (combat.healing > 0) {
      combat.healing -= dt
      if (combat.healing <= 0) {
        combat.healing = 0
        combat.hp = Math.min(100, combat.hp + 75)
        sound.heal()
        game.patch({ healing: false, using: '', hp: Math.round(combat.hp) })
      }
    }
    if (combat.boost > 0 && !combat.dead) {
      combat.boost = Math.max(0, combat.boost - dt)
      combat.hp = Math.min(100, combat.hp + 1.3 * dt)
    }
    st.hudClock -= dt
    if (st.hudClock <= 0) {
      st.hudClock = 0.25
      const hp = Math.round(combat.hp)
      const boost = Math.ceil(combat.boost)
      if (hp !== game.hp || boost !== game.boost) game.patch({ hp, boost })
    }

    /* targets fall when hit and stand back up a few seconds later */
    targets.forEach((t, i) => {
      if (t.want > 0 && now > t.resetAt) t.want = 0
      t.down += (t.want - t.down) * (1 - Math.exp(-(t.want ? 16 : 4) * dt))
      const g = groups.current[i]
      if (g) g.rotation.x = -t.down * 1.5
    })

    if (st.tracer > 0) {
      st.tracer -= dt
      if (st.tracer <= 0 && tracer.current) tracer.current.visible = false
    }
    st.flash = Math.max(0, st.flash - dt)
    if (flash.current) {
      flash.current.position.copy(aim.muzzle)
      flash.current.intensity = st.flash > 0 ? 40 : 0
    }
    if (burst.current) {
      burst.current.position.copy(aim.muzzle)
      burst.current.visible = st.flash > 0.02 && !game.scoped
    }
    if (sparks.current) {
      bits.forEach((b, i) => {
        if (b.life > 0) {
          b.life -= dt
          b.v.y -= 12 * dt
          b.p.addScaledVector(b.v, dt)
        }
        dummy.position.copy(b.p)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.setScalar(b.life > 0 ? 0.045 : 0)
        dummy.updateMatrix()
        sparks.current!.setMatrixAt(i, dummy.matrix)
      })
      sparks.current.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <>
      {targets.map((t, i) => (
        <group key={i} position={[t.x, 0, t.z]} rotation={[0, t.yaw, 0]}>
          <mesh position={[0, BOARD.base / 2, -0.04]} castShadow>
            <boxGeometry args={[0.09, BOARD.base, 0.09]} />
            <meshStandardMaterial {...wood} color="#9a7a5c" />
          </mesh>
          <group
            ref={(g) => {
              groups.current[i] = g
            }}
            position={[0, BOARD.base, 0]}
          >
            <mesh position={[0, BOARD.h / 2, 0]} castShadow>
              <boxGeometry args={[BOARD.w, BOARD.h, 0.025]} />
              <meshStandardMaterial map={board} roughness={0.85} side={DoubleSide} />
            </mesh>
          </group>
        </group>
      ))}

      {/* an earth bank behind each row of targets stops the bullets */}
      {BUILDINGS.map((b) => {
        const [x, z] = toWorld(b, 0, -(b.d / 2 + RANGE.berm))
        return (
          <RigidBody key={b.id} type="fixed" colliders={false} position={[x, 0, z]} rotation={[0, b.rot, 0]}>
            <mesh geometry={bermGeo} position={[0, 1.1, 0]} castShadow receiveShadow>
              <meshStandardMaterial {...earth} color="#b89f84" />
            </mesh>
            <CuboidCollider args={[8, 1.3, 1.2]} position={[0, 1.1, 0]} />
          </RigidBody>
        )
      })}

      <instancedMesh ref={sparks} args={[undefined, undefined, SPARKS]} frustumCulled={false}>
        <boxGeometry />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={holes} args={[undefined, undefined, HOLES]} frustumCulled={false}>
        <circleGeometry args={[0.045, 10]} />
        <meshBasicMaterial color="#0c0b0a" transparent opacity={0.85} polygonOffset polygonOffsetFactor={-4} />
      </instancedMesh>
      <sprite ref={burst} visible={false}>
        <spriteMaterial map={flare} blending={AdditiveBlending} depthWrite={false} toneMapped={false} color={[2.2, 1.9, 1.4]} />
      </sprite>
      <mesh ref={tracer}>
        <boxGeometry args={[0.02, 0.02, 1]} />
        <meshBasicMaterial color={[5, 3.6, 1.6]} toneMapped={false} transparent opacity={0.7} />
      </mesh>
      <pointLight ref={flash} color="#ffc878" intensity={0} distance={14} decay={2} />
    </>
  )
}
