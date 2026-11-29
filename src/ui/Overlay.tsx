import { useEffect, useMemo, useRef } from 'react'
import { CONTACT, STATIONS } from '../data'
import { aiming, queueFire, queueInteract, queueJump, queueReload, queueStance, queueUse, queueWeapon, trigger } from '../input'
import { LEVELS, WEAPONS, WEAPON_ORDER, resetCombat, type Difficulty } from '../game/combat'
import { nav, playerPos, useGame, warp } from '../state'
import { BUILDINGS, LANE, START, WORLD_RADIUS, laneX } from '../village'
import { captureMouse } from './TouchStick'

const coarse = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

const LEVEL_CHOICES: { id: Difficulty; name: string; detail: string }[] = [
  { id: 'none', name: 'None', detail: 'No enemies. Just explore.' },
  { id: 'low', name: 'Low', detail: `${LEVELS.low.count} enemies, slow to react, poor shots.` },
  { id: 'medium', name: 'Medium', detail: `${LEVELS.medium.count} enemies, quicker and more accurate.` },
  { id: 'hard', name: 'Hard', detail: `${LEVELS.hard.count} enemies, fast, accurate, long sight.` },
]

export function Intro() {
  const start = useGame((s) => s.start)
  const setResume = useGame((s) => s.setResume)
  const difficulty = useGame((s) => s.difficulty)
  const setDifficulty = useGame((s) => s.setDifficulty)
  return (
    <div className="intro">
      <div className="intro-copy">
        <h1 className="intro-title">
          Sumit
          <br />
          Chaubey
        </h1>
        <p className="intro-lede">
          Full stack developer in Mumbai. This is my résumé as a place you can explore: every building holds one part
          of my work. Drop in, walk the road, and go inside each one to see what I built.
        </p>
        <fieldset className="levels">
          <legend>Enemies</legend>
          {LEVEL_CHOICES.map((l) => (
            <label key={l.id} className={difficulty === l.id ? 'level level-on' : 'level'}>
              <input type="radio" name="level" checked={difficulty === l.id} onChange={() => setDifficulty(l.id)} />
              <b>{l.name}</b>
              <span>{l.detail}</span>
            </label>
          ))}
        </fieldset>
        <div className="intro-actions">
          <button
            className="btn btn-primary"
            onClick={() => {
              start()
              captureMouse()
            }}
            autoFocus
          >
            Drop in
          </button>
          <button className="btn btn-quiet" onClick={() => setResume(true)}>
            Read the plain résumé
          </button>
        </div>
      </div>
    </div>
  )
}

/** A top-down map: the road, every building, where you are and where to go next. */
function Minimap() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const SIZE = 172
    const el = canvas.current!
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    el.width = el.height = SIZE * ratio
    const g = el.getContext('2d')!
    const k = SIZE / 2 / (WORLD_RADIUS + 8)
    let frame = 0

    const draw = () => {
      const visited = useGame.getState().visited
      g.setTransform(ratio, 0, 0, ratio, 0, 0)
      g.clearRect(0, 0, SIZE, SIZE)
      g.save()
      g.beginPath()
      g.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 1, 0, Math.PI * 2)
      g.clip()
      g.fillStyle = 'rgba(28, 44, 30, 0.82)'
      g.fillRect(0, 0, SIZE, SIZE)
      g.translate(SIZE / 2, SIZE / 2)

      g.strokeStyle = 'rgba(214, 190, 150, 0.85)'
      g.lineWidth = 5 * k + 1.5
      g.beginPath()
      for (let z = LANE.zMin; z <= LANE.zMax; z += 4) g.lineTo(laneX(z) * k, z * k)
      g.stroke()

      for (const b of BUILDINGS) {
        const station = STATIONS.find((s) => s.id === b.id)!
        g.save()
        g.translate(b.x * k, b.z * k)
        g.rotate(-b.rot)
        g.fillStyle = visited[b.id] ? station.color : 'rgba(243, 236, 220, 0.9)'
        g.fillRect((-b.w / 2) * k, (-b.d / 2) * k, b.w * k, b.d * k)
        g.restore()
        if (b.id === nav.id) {
          g.strokeStyle = '#ffb020'
          g.lineWidth = 2
          g.beginPath()
          g.arc(b.x * k, b.z * k, 9 + Math.sin(performance.now() / 220) * 2, 0, Math.PI * 2)
          g.stroke()
        }
      }

      g.translate(playerPos.x * k, playerPos.z * k)
      g.rotate(Math.atan2(-Math.sin(nav.yaw), Math.cos(nav.yaw)))
      g.fillStyle = '#ffffff'
      g.strokeStyle = '#11142e'
      g.lineWidth = 1.5
      g.beginPath()
      g.moveTo(0, -8)
      g.lineTo(5.5, 6)
      g.lineTo(0, 3)
      g.lineTo(-5.5, 6)
      g.closePath()
      g.fill()
      g.stroke()
      g.restore()
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [])

  return <canvas ref={canvas} className="minimap" aria-label="Map of the area" />
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

/** A strip across the top showing which way you are facing, as in most shooters. */
function Bearing() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const W = 440
    const H = 34
    const el = canvas.current!
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    el.width = W * ratio
    el.height = H * ratio
    const g = el.getContext('2d')!
    let frame = 0
    const draw = () => {
      /* north is up the map (towards the far end of the road) */
      const facing = (((-nav.yaw * 180) / Math.PI) % 360 + 360) % 360
      g.setTransform(ratio, 0, 0, ratio, 0, 0)
      g.clearRect(0, 0, W, H)
      g.textAlign = 'center'
      g.textBaseline = 'top'
      const span = 110
      for (let deg = Math.ceil((facing - span) / 5) * 5; deg <= facing + span; deg += 5) {
        const x = W / 2 + ((deg - facing) / span) * (W / 2)
        const fade = 1 - Math.abs(deg - facing) / span
        const d = ((deg % 360) + 360) % 360
        g.globalAlpha = Math.max(0, fade) * 0.95
        g.fillStyle = '#fff'
        if (d % 45 === 0) {
          g.font = `${d % 90 === 0 ? 700 : 500} ${d % 90 === 0 ? 14 : 11}px "Instrument Sans", system-ui, sans-serif`
          g.fillText(POINTS[d / 45], x, 13)
          g.fillRect(x - 0.75, 0, 1.5, 9)
        } else if (d % 15 === 0) {
          g.fillRect(x - 0.5, 0, 1, 6)
        }
      }
      /* which way to the next building */
      if (nav.id) {
        const offset = Math.max(-1, Math.min(1, ((nav.angle * 180) / Math.PI) / span))
        g.globalAlpha = 1
        g.fillStyle = '#ffb020'
        const x = W / 2 + offset * (W / 2 - 6)
        g.beginPath()
        g.moveTo(x, 12)
        g.lineTo(x - 5, 2)
        g.lineTo(x + 5, 2)
        g.closePath()
        g.fill()
      }
      g.globalAlpha = 1
      g.fillStyle = '#fff'
      g.fillRect(W / 2 - 1, 0, 2, 12)
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [])

  return <canvas ref={canvas} className="bearing" aria-hidden="true" />
}

/** Points to the next building that has not been visited yet. */
function Compass() {
  const arrow = useRef<HTMLSpanElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let frame = 0
    const tick = () => {
      const station = STATIONS.find((s) => s.id === nav.id)
      if (box.current) box.current.style.visibility = station ? 'visible' : 'hidden'
      if (station) {
        if (arrow.current) arrow.current.style.transform = `rotate(${nav.angle}rad)`
        const text = `${station.sign}, ${Math.max(1, Math.round(nav.dist))} m`
        if (label.current && label.current.textContent !== text) label.current.textContent = text
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div className="compass" ref={box}>
      <span className="compass-arrow" ref={arrow} aria-hidden="true" />
      <span>
        <span className="compass-kicker">Next building</span>
        <span className="compass-label" ref={label} />
      </span>
    </div>
  )
}

export function Hud() {
  const visited = useGame((s) => s.visited)
  const muted = useGame((s) => s.muted)
  const toggleMute = useGame((s) => s.toggleMute)
  const setResume = useGame((s) => s.setResume)
  const count = Object.keys(visited).length
  const touch = useMemo(coarse, [])
  const ammo = useGame((s) => s.ammo)
  const reloading = useGame((s) => s.reloading)
  const score = useGame((s) => s.score)
  const hits = useGame((s) => s.hits)
  const shots = useGame((s) => s.shots)
  const stance = useGame((s) => s.stance)
  const lastHit = useGame((s) => s.lastHit)
  const scoped = useGame((s) => s.scoped)
  const sights = useGame((s) => s.sights)
  const hp = useGame((s) => s.hp)
  const boost = useGame((s) => s.boost)
  const using = useGame((s) => s.using)
  const medkits = useGame((s) => s.medkits)
  const drinks = useGame((s) => s.drinks)
  const weapon = useGame((s) => s.weapon)
  const owned = useGame((s) => s.owned)
  const enemiesLeft = useGame((s) => s.enemiesLeft)
  const enemiesTotal = useGame((s) => s.enemiesTotal)
  const driving = useGame((s) => s.driving)
  const prompt = useGame((s) => s.prompt)
  const toasts = useGame((s) => s.toasts)
  const lastHurt = useGame((s) => s.lastHurt)

  return (
    <div className="hud">
      <div className="hud-id">
        <strong>{CONTACT.name}</strong>
        <span>Full stack developer, Mumbai</span>
      </div>

      <div className="hud-actions">
        <button className="btn btn-glass" onClick={toggleMute} aria-pressed={!muted}>
          {muted ? 'Sound off' : 'Sound on'}
        </button>
        <button className="btn btn-glass" onClick={() => setResume(true)}>
          Plain résumé
        </button>
      </div>

      <div className="hud-progress" aria-live="polite">
        <div className="hud-count">
          <b>{count}</b> of {STATIONS.length} buildings visited
        </div>
        <div className="hud-dots" aria-hidden="true">
          {STATIONS.map((s) => (
            <i key={s.id} style={visited[s.id] ? { background: s.color, borderColor: s.color } : undefined} />
          ))}
        </div>
        <Compass />
      </div>

      <Minimap />

      {scoped && <div className="scope" aria-hidden="true" />}
      <div className={scoped ? 'crosshair crosshair-scope' : sights ? 'crosshair crosshair-sights' : 'crosshair'} aria-hidden="true">
        {lastHit > 0 && <i key={lastHit} className="hitmark" />}
      </div>

      <Bearing />
      {!touch && <p className="hud-esc">Esc pauses and frees your mouse</p>}

      {lastHurt > 0 && <div key={lastHurt} className="hurt" aria-hidden="true" />}

      <div className="hud-status" aria-live="polite">
        {enemiesTotal > 0 && (
          <div className="hud-enemies">
            <b>{enemiesLeft}</b> of {enemiesTotal} enemies left
          </div>
        )}
        {toasts.map((t) => (
          <p key={t.id} className="toast">
            {t.text}
          </p>
        ))}
      </div>

      {prompt && <p className="hud-prompt">{prompt}</p>}

      <div className="hud-weapon" aria-live="polite">
        <div className="health" role="img" aria-label={`Health ${hp} of 100`}>
          <i style={{ width: `${hp}%` }} className={hp < 35 ? 'health-low' : undefined} />
          <span>{using || `Health ${hp}`}</span>
        </div>
        {boost > 0 && (
          <div className="boost">
            <i style={{ width: `${Math.min(100, (boost / 90) * 100)}%` }} />
          </div>
        )}
        {!driving && (
          <>
            <div className="hud-ammo">
              <b>{reloading ? 'Reloading' : ammo}</b>
              {!reloading && <span> of {WEAPONS[weapon].mag}</span>}
            </div>
            <div className="slots">
              {WEAPON_ORDER.map((w) => (
                <span key={w} className={w === weapon ? 'slot slot-on' : owned[w] ? 'slot' : 'slot slot-off'}>
                  <b>{WEAPONS[w].key}</b> {WEAPONS[w].name}
                </span>
              ))}
            </div>
          </>
        )}
        <div className="slots">
          <span className={medkits ? 'slot' : 'slot slot-off'}>
            <b>5</b> Medkit × {medkits}
          </span>
          <span className={drinks ? 'slot' : 'slot slot-off'}>
            <b>6</b> Energy drink × {drinks}
          </span>
          <span className="slot slot-plain">
            Score {score}, {hits}/{shots} hits, {stance === 'stand' ? 'standing' : stance === 'crouch' ? 'crouching' : 'prone'}
          </span>
        </div>
      </div>

      {touch && (
        <div className="pad">
          <button
            className="btn pad-fire"
            onPointerDown={() => {
              queueFire()
              trigger.held = true
            }}
            onPointerUp={() => (trigger.held = false)}
            onPointerLeave={() => (trigger.held = false)}
          >
            Fire
          </button>
          <button className="btn" onPointerDown={queueJump}>
            Jump
          </button>
          <button className="btn" onPointerDown={() => (aiming.toggled = !aiming.toggled)}>
            Aim
          </button>
          <button className="btn" onPointerDown={() => queueStance('crouch')}>
            Crouch
          </button>
          <button className="btn" onPointerDown={() => queueStance('prone')}>
            Prone
          </button>
          <button className="btn" onPointerDown={queueReload}>
            Reload
          </button>
          <button
            className="btn"
            onPointerDown={() => {
              const have = WEAPON_ORDER.filter((w) => owned[w])
              queueWeapon(WEAPONS[have[(have.indexOf(weapon) + 1) % have.length]].key)
            }}
          >
            Swap gun
          </button>
          <button className="btn" onPointerDown={() => queueUse('medkit')}>
            Medkit
          </button>
          <button className="btn" onPointerDown={() => queueUse('drink')}>
            Drink
          </button>
          <button className="btn pad-fire" onPointerDown={queueInteract}>
            Drive / get out
          </button>
        </div>
      )}

      <p className="hud-hint">
        {touch
          ? 'Drag on the left to move and on the right to look. Go inside a building to open it. Targets are behind each one.'
          : 'Left click fires, right click aims. 1 to 4 switch guns, R reloads, 5 medkit, 6 energy drink, E drives a buggy. Guns and supplies are inside the buildings.'}
      </p>
    </div>
  )
}

export function Panel() {
  const active = useGame((s) => s.active)
  const station = STATIONS.find((s) => s.id === active)
  if (!station) return null
  const isContact = station.id === 'contact'

  return (
    <aside className="slip panel" key={station.id} style={{ ['--accent' as string]: station.color }}>
      <div className="stamp" aria-hidden="true">
        Visited
      </div>
      {station.org && <p className="slip-org">{station.org}</p>}
      <h2 className="slip-title">{station.name}</h2>
      <p className="slip-summary">{station.summary}</p>

      {station.stats && (
        <dl className="stats">
          {station.stats.map((s) => (
            <div key={s.label}>
              <dt>{s.value}</dt>
              <dd>{s.label}</dd>
            </div>
          ))}
        </dl>
      )}

      {station.points.length > 0 && (
        <ul className="slip-points">
          {station.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      {station.stack && (
        <ul className="chips" aria-label="Technologies">
          {station.stack.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}

      {isContact && <ContactActions />}
    </aside>
  )
}

function ContactActions() {
  return (
    <div className="contact-actions">
      <a className="btn btn-ink" href={`mailto:${CONTACT.email}`}>
        Email {CONTACT.email}
      </a>
      <a className="btn btn-outline" href={CONTACT.resumePdf} download>
        Download the PDF résumé
      </a>
    </div>
  )
}

export function Done() {
  const closeDone = useGame((s) => s.closeDone)
  const setResume = useGame((s) => s.setResume)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeDone()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeDone])

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="done-title">
      <div className="slip done">
        <div className="stamp stamp-big" aria-hidden="true">
          All visited
        </div>
        <p className="slip-org">The whole map</p>
        <h2 className="slip-title" id="done-title">
          You have seen it all
        </h2>
        <p className="slip-summary">
          You went through all {STATIONS.length} buildings, which is everything I have built so far. If it looks like a fit, I’d
          like to hear from you.
        </p>
        <ContactActions />
        <div className="done-more">
          <button
            className="btn btn-text"
            onClick={() => {
              closeDone()
              setResume(true)
            }}
          >
            Read the plain résumé
          </button>
          <button
            className="btn btn-text"
            onClick={() => {
              closeDone()
              captureMouse()
            }}
            autoFocus
          >
            Keep exploring
          </button>
        </div>
      </div>
    </div>
  )
}

const CONTROLS: [string, string][] = [
  ['Move', 'W A S D'],
  ['Sprint', 'Hold Shift'],
  ['Look and aim', 'Move the mouse'],
  ['Fire', 'Left click'],
  ['Aim down the sights (scope on the bolt-action)', 'Hold right click, or Q'],
  ['Switch gun', '1, 2, 3, 4'],
  ['Reload', 'R'],
  ['Medkit / energy drink', '5 / 6'],
  ['Drive or leave the buggy', 'E'],
  ['Jump', 'Space'],
  ['Crouch', 'C'],
  ['Go prone', 'Z'],
  ['Pause, free the mouse', 'Esc'],
]

/** Shown on a desktop whenever the mouse is not captured, so the pointer never just vanishes. */
export function Pause() {
  const setResume = useGame((s) => s.setResume)
  const muted = useGame((s) => s.muted)
  const toggleMute = useGame((s) => s.toggleMute)
  const active = useGame((s) => s.active)

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="pause-title">
      <div className="slip pause">
        <p className="slip-org">The game has your mouse while you play</p>
        <h2 className="slip-title" id="pause-title">
          Paused
        </h2>
        <p className="slip-summary">
          Resume to hide the pointer and aim with the mouse. Press Esc at any time to pause and get the pointer back.
        </p>
        <dl className="controls">
          {CONTROLS.map(([what, how]) => (
            <div key={what}>
              <dt>{what}</dt>
              <dd>{how}</dd>
            </div>
          ))}
        </dl>
        <div className="contact-actions">
          <button className="btn btn-ink" onClick={captureMouse} autoFocus>
            Resume
          </button>
          {active === 'contact' && (
            <a className="btn btn-outline" href={`mailto:${CONTACT.email}`}>
              Email {CONTACT.email}
            </a>
          )}
        </div>
        <div className="done-more">
          <button className="btn btn-text" onClick={() => setResume(true)}>
            Read the plain résumé
          </button>
          <button className="btn btn-text" onClick={toggleMute}>
            {muted ? 'Turn sound on' : 'Turn sound off'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Shown when your health runs out. */
export function Dead() {
  const patch = useGame((s) => s.patch)
  const setResume = useGame((s) => s.setResume)
  const difficulty = useGame((s) => s.difficulty)

  const respawn = () => {
    resetCombat()
    warp.to = [START.x, 0.3, START.z]
    warp.yaw = 0
    patch({ dead: false, hp: 100, boost: 0, healing: false, driving: false, prompt: '' })
    captureMouse()
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dead-title">
      <div className="slip pause">
        <p className="slip-org">Level: {difficulty}</p>
        <h2 className="slip-title" id="dead-title">
          You were taken down
        </h2>
        <p className="slip-summary">
          You go back to the start with full health. Your guns, your supplies, the buildings you have visited and the
          enemies you have already beaten all stay as they are.
        </p>
        <div className="contact-actions">
          <button className="btn btn-ink" onClick={respawn} autoFocus>
            Get back in
          </button>
          <button className="btn btn-outline" onClick={() => window.location.reload()}>
            Start over and pick another level
          </button>
        </div>
        <div className="done-more">
          <button className="btn btn-text" onClick={() => setResume(true)}>
            Read the plain résumé
          </button>
        </div>
      </div>
    </div>
  )
}
