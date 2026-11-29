import { Color, InstancedMesh, Matrix4, type Camera } from 'three'

/** Pieces that are only drawn within a set distance of the camera. */
const ranged = new Set<{ part: InstancedMesh; far: number }>()

/**
 * One instanced mesh is drawn whole or not at all, so a field of grass behind you
 * costs as much as the grass in front. This deals a filled mesh out into one mesh
 * per square of ground, each of which the renderer can skip when it is out of view,
 * and which is hidden altogether beyond `far` metres if that is given.
 * Returns a function that removes the pieces again.
 */
export function splitByArea(mesh: InstancedMesh | null, cell: number, far?: number): () => void {
  if (!mesh || !mesh.parent) return () => {}
  if (import.meta.env.DEV && localStorage.getItem('nosplit')) return () => {}
  const cells = new Map<string, number[]>()
  const m = new Matrix4()
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m)
    const key = `${Math.floor(m.elements[12] / cell)},${Math.floor(m.elements[14] / cell)}`
    const list = cells.get(key)
    if (list) list.push(i)
    else cells.set(key, [i])
  }
  const c = new Color()
  const entries: { part: InstancedMesh; far: number }[] = []
  for (const list of cells.values()) {
    const part = new InstancedMesh(mesh.geometry, mesh.material, list.length)
    list.forEach((from, to) => {
      mesh.getMatrixAt(from, m)
      part.setMatrixAt(to, m)
      if (mesh.instanceColor) {
        mesh.getColorAt(from, c)
        part.setColorAt(to, c)
      }
    })
    part.castShadow = mesh.castShadow
    part.receiveShadow = mesh.receiveShadow
    part.computeBoundingSphere()
    part.matrixAutoUpdate = false
    mesh.parent.add(part)
    const entry = { part, far: far ?? Infinity }
    entries.push(entry)
    if (far !== undefined) ranged.add(entry)
  }
  mesh.visible = false
  return () => {
    for (const entry of entries) {
      ranged.delete(entry)
      entry.part.removeFromParent()
      entry.part.dispose()
    }
    mesh.visible = true
  }
}

/** Call once a frame: shows the distance-limited pieces near the camera and hides the rest. */
export function cullByDistance(camera: Camera) {
  for (const { part, far } of ranged) {
    const at = part.boundingSphere!
    part.visible = Math.hypot(at.center.x - camera.position.x, at.center.z - camera.position.z) < far + at.radius
  }
}
