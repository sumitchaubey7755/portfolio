const keys = new Set<string>()

/** Set by the on-screen drag control; each axis is in the range -1 to 1. */
export const stick = { x: 0, z: 0 }

/** Camera look movement gathered since the last frame, in pixels. */
export const look = { dx: 0, dy: 0 }

let jumpQueued = false
let fireQueued = false
let reloadQueued = false
let stanceQueued: 'crouch' | 'prone' | null = null

let weaponQueued: string | null = null
let useQueued: 'medkit' | 'drink' | null = null
let interactQueued = false

/** True while the trigger is held down, for automatic fire. */
export const trigger = { held: false }

export function queueWeapon(key: string) {
  weaponQueued = key
}
export function consumeWeapon() {
  const w = weaponQueued
  weaponQueued = null
  return w
}
export function queueUse(what: 'medkit' | 'drink') {
  useQueued = what
}
export function consumeUse() {
  const u = useQueued
  useQueued = null
  return u
}
export function queueInteract() {
  interactQueued = true
}
export function consumeInteract() {
  const i = interactQueued
  interactQueued = false
  return i
}

/** True while the aim button or key is held. */
export const aiming = { held: false, toggled: false }

export function queueFire() {
  fireQueued = true
}
export function consumeFire() {
  const f = fireQueued
  fireQueued = false
  return f
}
export function queueReload() {
  reloadQueued = true
}
export function consumeReload() {
  const r = reloadQueued
  reloadQueued = false
  return r
}
export function queueStance(s: 'crouch' | 'prone') {
  stanceQueued = s
}
export function consumeStance() {
  const s = stanceQueued
  stanceQueued = null
  return s
}

/** Ask for a jump on the next frame (used by the on-screen Jump button). */
export function queueJump() {
  jumpQueued = true
}

/** Returns true once for each jump request. */
export function consumeJump() {
  const j = jumpQueued
  jumpQueued = false
  return j
}

export function initInput() {
  const down = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const k = e.key.toLowerCase()
    const onControl = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement
    if (k === ' ' && !onControl) {
      if (!e.repeat) jumpQueued = true
      e.preventDefault()
    }
    if (k.startsWith('arrow')) e.preventDefault()
    if (!e.repeat) {
      if (k === 'f') {
        fireQueued = true
        trigger.held = true
      }
      if ('1234'.includes(k) && k.length === 1) weaponQueued = k
      if (k === '5') useQueued = 'medkit'
      if (k === '6') useQueued = 'drink'
      if (k === 'e') interactQueued = true
      if (k === 'r') reloadQueued = true
      if (k === 'c') stanceQueued = 'crouch'
      if (k === 'z') stanceQueued = 'prone'
      if (k === 'q') aiming.toggled = !aiming.toggled
    }
    keys.add(k)
  }
  const up = (e: KeyboardEvent) => {
    if (e.key.toLowerCase() === 'f') trigger.held = false
    keys.delete(e.key.toLowerCase())
  }
  const clear = () => {
    keys.clear()
    trigger.held = false
  }
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', clear)
  return () => {
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', clear)
  }
}

/** x is strafe (right is positive), z is forward (forward is positive). */
export function getMove() {
  let x = stick.x
  let z = -stick.z
  if (keys.has('a') || keys.has('arrowleft')) x -= 1
  if (keys.has('d') || keys.has('arrowright')) x += 1
  if (keys.has('w') || keys.has('arrowup')) z += 1
  if (keys.has('s') || keys.has('arrowdown')) z -= 1
  const len = Math.hypot(x, z)
  if (len > 1) {
    x /= len
    z /= len
  }
  return { x, z, run: keys.has('shift') }
}
