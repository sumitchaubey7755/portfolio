import { useEffect, useRef, type PointerEvent } from 'react'
import { aiming, look, queueFire, stick, trigger } from '../input'
import { useGame } from '../state'

const REACH = 64

type Drag = { id: number; x: number; y: number; mode: 'move' | 'look' }

/** True on devices with a mouse, where the game captures the pointer to aim. */
export const usesMouse = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches

/** Capture the mouse for aiming. Must be called from a click or key press. */
export function captureMouse() {
  if (usesMouse() && !document.pointerLockElement) void document.body.requestPointerLock?.()
}

export function releaseMouse() {
  if (document.pointerLockElement) document.exitPointerLock()
}

/**
 * Pointer control over the whole game.
 * Mouse: while captured, move to aim, left button fires, right button looks
 * through the scope. Esc lets go, which pauses the game.
 * Touch: drag on the left half to move, on the right half to look.
 */
export function TouchStick() {
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const drags = useRef<Drag[]>([])

  useEffect(() => {
    const locked = () => !!document.pointerLockElement
    const onMove = (e: MouseEvent) => {
      if (!locked()) return
      look.dx += e.movementX
      look.dy += e.movementY
    }
    const onDown = (e: MouseEvent) => {
      if (!locked()) return
      if (e.button === 0) {
        queueFire()
        trigger.held = true
      }
      if (e.button === 2) aiming.held = true
    }
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) trigger.held = false
      if (e.button === 2) aiming.held = false
    }
    /* on a desktop the game runs only while the mouse is captured */
    const onChange = () => {
      if (!locked()) {
        trigger.held = false
        aiming.held = false
        aiming.toggled = false
      }
      if (usesMouse()) useGame.getState().setPaused(!locked())
    }
    const noMenu = (e: Event) => locked() && e.preventDefault()
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('mouseup', onUp)
    document.addEventListener('pointerlockchange', onChange)
    document.addEventListener('pointerlockerror', onChange)
    document.addEventListener('contextmenu', noMenu)
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('mouseup', onUp)
      document.removeEventListener('pointerlockchange', onChange)
      document.removeEventListener('pointerlockerror', onChange)
      document.removeEventListener('contextmenu', noMenu)
      releaseMouse()
    }
  }, [])

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') return
    const mode = e.clientX > window.innerWidth / 2 ? 'look' : 'move'
    if (mode === 'move' && drags.current.some((d) => d.mode === 'move')) return
    drags.current.push({ id: e.pointerId, x: e.clientX, y: e.clientY, mode })
    e.currentTarget.setPointerCapture(e.pointerId)
    if (mode === 'move' && base.current) {
      base.current.style.opacity = '1'
      base.current.style.left = `${e.clientX}px`
      base.current.style.top = `${e.clientY}px`
      if (knob.current) knob.current.style.transform = 'translate(-50%, -50%)'
    }
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drags.current.find((x) => x.id === e.pointerId)
    if (!d) return
    if (d.mode === 'look') {
      look.dx += e.clientX - d.x
      look.dy += e.clientY - d.y
      d.x = e.clientX
      d.y = e.clientY
      return
    }
    let dx = e.clientX - d.x
    let dy = e.clientY - d.y
    const len = Math.hypot(dx, dy)
    if (len > REACH) {
      dx = (dx / len) * REACH
      dy = (dy / len) * REACH
    }
    stick.x = dx / REACH
    stick.z = dy / REACH
    if (knob.current) knob.current.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`
  }

  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drags.current.find((x) => x.id === e.pointerId)
    if (!d) return
    drags.current = drags.current.filter((x) => x !== d)
    if (d.mode === 'move') {
      stick.x = 0
      stick.z = 0
      if (base.current) base.current.style.opacity = '0'
    }
  }

  return (
    <div className="stick-layer" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div ref={base} className="stick-base">
        <div ref={knob} className="stick-knob" />
      </div>
    </div>
  )
}
