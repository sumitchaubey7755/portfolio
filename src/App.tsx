import { useEffect, useMemo } from 'react'
import { Scene } from './game/Scene'
import { initInput } from './input'
import { useGame } from './state'
import { Dead, Done, Hud, Intro, Panel, Pause } from './ui/Overlay'
import { Resume } from './ui/Resume'
import { TouchStick, releaseMouse } from './ui/TouchStick'

function canRun3d() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

export default function App() {
  const phase = useGame((s) => s.phase)
  const resume = useGame((s) => s.resume)
  const showDone = useGame((s) => s.showDone)
  const paused = useGame((s) => s.paused)
  const dead = useGame((s) => s.dead)
  const supported = useMemo(canRun3d, [])

  /* any screen you need the pointer for gives it back */
  useEffect(() => {
    if (resume || showDone || dead) releaseMouse()
  }, [resume, showDone, dead])

  useEffect(() => initInput(), [])

  if (!supported) return <Resume standalone />

  return (
    <>
      <Scene />
      {phase === 'play' && <TouchStick />}
      {phase === 'play' && !showDone && <Panel />}
      {phase === 'play' && <Hud />}
      {phase === 'intro' && <Intro />}
      {phase === 'play' && paused && !showDone && !resume && !dead && <Pause />}
      {dead && !resume && <Dead />}
      {showDone && <Done />}
      {resume && <Resume />}
    </>
  )
}
