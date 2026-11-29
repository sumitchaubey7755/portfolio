import { create } from 'zustand'
import { Vector3 } from 'three'
import { STATIONS } from './data'
import { START } from './village'
import type { Difficulty, WeaponId } from './game/combat'

/** Live position of the walker, read every frame by the 3D scene (not React state). */
export const playerPos = new Vector3(START.x, 0, START.z)

/** Where the next unvisited building is, relative to the way the camera faces, and the camera's own bearing. */
export const nav = { angle: 0, dist: 0, id: '', yaw: 0 }

/** Set this to move the walker somewhere at once (used when testing). */
export const warp: { to: [number, number, number] | null; yaw: number | null; pitch: number | null; fov: number | null } = { to: null, yaw: null, pitch: null, fov: null }

/** The walker's physics body, so shots and the camera can ignore it. */
export const playerBody: { current: unknown } = { current: null }

/** Where the rifle's muzzle is and which way the camera is aiming, updated every frame. */
export const aim = { muzzle: new Vector3(), zoom: 0, reload: 0, heal: 0, drink: 0, moving: 0, crouch: 0, prone: 0 }

export type Stance = 'stand' | 'crouch' | 'prone'

type Game = {
  phase: 'intro' | 'play'
  resume: boolean
  active: string | null
  visited: Record<string, boolean>
  muted: boolean
  /** True on a desktop while the mouse is not captured: the game waits. */
  paused: boolean
  /** True while looking through the rifle's scope. */
  scoped: boolean
  /** True while looking down a gun's iron sights. */
  sights: boolean
  stance: Stance
  ammo: number
  reloading: boolean
  difficulty: Difficulty
  hp: number
  dead: boolean
  boost: number
  healing: boolean
  /** What your hands are busy with, shown on the health bar: '' when free. */
  using: string
  medkits: number
  drinks: number
  weapon: WeaponId
  owned: Record<WeaponId, boolean>
  enemiesLeft: number
  enemiesTotal: number
  driving: boolean
  prompt: string
  toasts: { id: number; text: string }[]
  score: number
  shots: number
  hits: number
  lastHit: number
  lastHurt: number
  celebrated: boolean
  showDone: boolean
  start: () => void
  setResume: (open: boolean) => void
  enter: (id: string | null) => void
  toggleMute: () => void
  setStance: (s: Stance) => void
  setPaused: (paused: boolean) => void
  setScoped: (scoped: boolean) => void
  setDifficulty: (d: Difficulty) => void
  patch: (values: Partial<Game>) => void
  toast: (text: string) => void
  setAmmo: (ammo: number, reloading: boolean) => void
  shot: (points: number) => void
  closeDone: () => void
}

let toastId = 0

export const useGame = create<Game>((set, get) => ({
  phase: 'intro',
  resume: false,
  active: null,
  visited: {},
  muted: false,
  paused: false,
  scoped: false,
  sights: false,
  difficulty: 'low',
  hp: 100,
  dead: false,
  boost: 0,
  healing: false,
  using: '',
  medkits: 0,
  drinks: 0,
  weapon: 'pistol',
  owned: { pistol: true, smg: false, rifle: false, bolt: false },
  enemiesLeft: 0,
  enemiesTotal: 0,
  driving: false,
  prompt: '',
  toasts: [],
  stance: 'stand',
  ammo: 12,
  reloading: false,
  score: 0,
  shots: 0,
  hits: 0,
  lastHit: 0,
  lastHurt: 0,
  celebrated: false,
  showDone: false,
  start: () => set({ phase: 'play' }),
  setResume: (resume) => set({ resume }),
  enter: (id) => {
    const s = get()
    if (s.active === id) return
    const visited = id && !s.visited[id] ? { ...s.visited, [id]: true } : s.visited
    const all = Object.keys(visited).length === STATIONS.length
    set({
      active: id,
      visited,
      ...(all && !s.celebrated ? { celebrated: true, showDone: true } : {}),
    })
  },
  toggleMute: () => set((s) => ({ muted: !s.muted })),
  setStance: (stance) => set({ stance }),
  setPaused: (paused) => set({ paused }),
  setScoped: (scoped) => set({ scoped }),
  setDifficulty: (difficulty) => set({ difficulty }),
  patch: (values) => set(values),
  toast: (text) => {
    const id = ++toastId
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3800)
  },
  setAmmo: (ammo, reloading) => set({ ammo, reloading }),
  shot: (points) =>
    set((s) => ({
      shots: s.shots + 1,
      hits: s.hits + (points > 0 ? 1 : 0),
      score: s.score + points,
      lastHit: points > 0 ? performance.now() : s.lastHit,
    })),
  closeDone: () => set({ showDone: false }),
}))

if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__game = { playerPos, useGame, warp, nav }
