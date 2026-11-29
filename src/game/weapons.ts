import { Vector3 } from 'three'
import type { WeaponId } from './combat'

/* Where the hands go on each gun. Every gun model points along +x (see guns.tsx). */

/** Where the trigger hand and the supporting hand hold each gun. */
export const HOLDS: Record<WeaponId, { grip: Vector3; guard: Vector3; mag: Vector3; fore?: Vector3 }> = {
  pistol: { grip: new Vector3(-0.07, -0.02, 0), guard: new Vector3(-0.045, -0.055, 0.03), mag: new Vector3(-0.07, -0.09, 0) },
  smg: { grip: new Vector3(-0.105, -0.09, 0), guard: new Vector3(0.17, -0.03, 0), mag: new Vector3(0.085, -0.16, 0) },
  /* `fore` is the vertical foregrip, held like a second pistol grip */
  rifle: { grip: new Vector3(-0.095, -0.075, 0), guard: new Vector3(0.21, -0.015, 0), mag: new Vector3(0.07, -0.12, 0), fore: new Vector3(0.25, -0.06, 0) },
  bolt: { grip: new Vector3(-0.36, -0.065, 0), guard: new Vector3(0.06, -0.06, 0), mag: new Vector3(-0.2, -0.09, 0) },
}
