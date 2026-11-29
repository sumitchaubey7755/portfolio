import { useEffect } from 'react'
import { ACHIEVEMENTS, CONTACT, CREDITS, EDUCATION, EXPERIENCE, SKILLS, STATIONS } from '../data'
import { useGame } from '../state'
import { captureMouse } from './TouchStick'

/** The same content as the game, as an ordinary page. */
export function Resume({ standalone = false }: { standalone?: boolean }) {
  const setResume = useGame((s) => s.setResume)
  const phase = useGame((s) => s.phase)

  useEffect(() => {
    if (standalone) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setResume(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [standalone, setResume])

  return (
    <div className="resume" role={standalone ? undefined : 'dialog'} aria-label="Plain résumé">
      <div className="resume-bar">
        {standalone ? (
          <span>This device cannot run the 3D game, so here is the plain résumé.</span>
        ) : (
          <button
            className="btn btn-ink"
            onClick={() => {
              setResume(false)
              if (phase === 'play') captureMouse()
            }}
            autoFocus
          >
            {phase === 'intro' ? 'Back to the start' : 'Back to the game'}
          </button>
        )}
        <a className="btn btn-outline" href={CONTACT.resumePdf} download>
          Download the PDF
        </a>
      </div>

      <article className="resume-page">
        <header>
          <h1>{CONTACT.name}</h1>
          <p className="resume-sub">
            {CONTACT.title}, {CONTACT.city}
          </p>
          <p>
            <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>
          </p>
          <p className="resume-lede">
            Experienced full stack developer, skilled in improving software performance and user experience through
            efficient coding and system optimisation.
          </p>
        </header>

        <section>
          <h2>Experience</h2>
          {EXPERIENCE.map((e) => (
            <div className="resume-row" key={e.org}>
              <h3>
                {e.role}, {e.org}
              </h3>
              <p className="resume-when">{e.when}</p>
              {e.note && <p>{e.note}</p>}
            </div>
          ))}
        </section>

        <section>
          <h2>Key achievements</h2>
          <ul>
            {ACHIEVEMENTS.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>

        <section>
          <h2>Projects</h2>
          {STATIONS.filter((s) => s.project).map((s) => (
            <div className="resume-row" key={s.id}>
              <h3>{s.name}</h3>
              <p className="resume-when">{s.org}</p>
              <p>{s.summary}</p>
              <ul>
                {s.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              {s.stack && <p className="resume-stack">Built with {s.stack.join(', ')}.</p>}
            </div>
          ))}
        </section>

        <section>
          <h2>Skills</h2>
          <dl className="resume-skills">
            {SKILLS.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section>
          <h2>Education</h2>
          {EDUCATION.map((e) => (
            <div className="resume-row" key={e.what}>
              <h3>{e.what}</h3>
              <p className="resume-when">{e.when}</p>
            </div>
          ))}
        </section>
        <section>
          <h2>Credits</h2>
          <p>
            The game uses these models under the Creative Commons Attribution licence, along with public-domain textures,
            models and skies from Poly Haven and a character from the three.js examples.
          </p>
          <ul>
            {CREDITS.map((c) => (
              <li key={c.url}>
                {c.what}: <a href={c.url}>{c.title}</a> by {c.author} (CC BY 4.0)
              </li>
            ))}
          </ul>
        </section>
      </article>
    </div>
  )
}
