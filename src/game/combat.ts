import { Vector3 } from 'three'

/* Everything about fighting that changes every frame lives here, outside React. */

export type WeaponId = 'pistol' | 'smg' | 'rifle' | 'bolt'

export type WeaponSpec = {
  name: string
  key: string
  mag: number
  /** Seconds between shots. */
  cooldown: number
  /** Keeps firing while the trigger is held. */
  auto: boolean
  damage: number
  /** Scatter of each shot, in radians. */
  spread: number
  reload: number
  /** Aiming looks through a magnified scope. */
  scope: boolean
  /** How far each shot kicks the view up, in pixels of mouse movement. */
  kick: number
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  pistol: { name: 'Pistol', key: '1', mag: 12, cooldown: 0.2, auto: false, damage: 24, spread: 0.014, reload: 1.4, scope: false, kick: 7 },
  smg: { name: 'UMP 45', key: '2', mag: 30, cooldown: 0.075, auto: true, damage: 15, spread: 0.03, reload: 1.9, scope: false, kick: 4 },
  rifle: { name: 'AK-74M', key: '3', mag: 30, cooldown: 0.105, auto: true, damage: 26, spread: 0.016, reload: 2.2, scope: false, kick: 6 },
  bolt: { name: 'Bolt-action rifle', key: '4', mag: 5, cooldown: 0.9, auto: false, damage: 95, spread: 0.0012, reload: 2.8, scope: true, kick: 18 },
}
export const WEAPON_ORDER: WeaponId[] = ['pistol', 'smg', 'rifle', 'bolt']

export type Difficulty = 'none' | 'low' | 'medium' | 'hard'

/** How many enemies there are and how well they fight at each level. `volley` is how many may fire at you in the same second. */
export const LEVELS: Record<Exclude<Difficulty, 'none'>, { count: number; accuracy: number; react: number; pause: number; damage: number; range: number; health: number; volley: number }> = {
  low: { count: 6, accuracy: 0.12, react: 1.5, pause: 1.6, damage: 7, range: 34, health: 80, volley: 1 },
  medium: { count: 10, accuracy: 0.22, react: 0.9, pause: 1.1, damage: 9, range: 44, health: 100, volley: 2 },
  hard: { count: 15, accuracy: 0.36, react: 0.45, pause: 0.8, damage: 11, range: 55, health: 120, volley: 3 },
}

/** Something a bullet can hit: an enemy, as far as the shooting code is concerned. */
export type Mark = { pos: Vector3; alive: boolean; hit: (damage: number, head: boolean) => boolean }

export const combat = {
  hp: 100,
  dead: false,
  /** Seconds of energy-drink boost left. */
  boost: 0,
  /** Seconds left before a medkit takes effect, or 0. */
  healing: 0,
  /** Seconds left before an energy drink is finished, or 0. */
  drinking: 0,
  medkits: 0,
  drinks: 0,
  weapon: 'pistol' as WeaponId,
  owned: { pistol: true, smg: false, rifle: false, bolt: false } as Record<WeaponId, boolean>,
  ammo: { pistol: 12, smg: 30, rifle: 30, bolt: 5 } as Record<WeaponId, number>,
  /** Seconds of reload left, and how long the whole reload takes. */
  reload: 0,
  reloadTotal: 1,
  marks: [] as Mark[],
  /** Where and when the player last made a loud noise. */
  noise: { x: 0, z: 0, at: -100 },
  /** Set while the player is driving: where the seat is and which way it faces. */
  driving: null as null | { x: number; y: number; z: number; heading: number; speed: number },
  /** Enemies cannot spot you before this time (in seconds), so you are not shot the moment you appear. */
  safeUntil: 0,
}

/** A few seconds of grace after dropping in or getting back up. */
export function shield(seconds = 7) {
  combat.safeUntil = performance.now() / 1000 + seconds
}

if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__combat = combat

export function resetCombat() {
  combat.hp = 100
  combat.dead = false
  combat.boost = 0
  combat.healing = 0
  combat.drinking = 0
  combat.reload = 0
  combat.driving = null
  shield()
}
