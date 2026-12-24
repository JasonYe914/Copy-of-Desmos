import { Link } from 'react-router-dom'
import './Home.css'

const TOOLS = [
  { name: '3D', icon: '/art/tool-3d.svg' },
  { name: 'Graphing', icon: '/art/tool-graphing.svg' },
  { name: 'Geometry', icon: '/art/tool-geometry.svg' },
  { name: 'Matrix', icon: '/art/tool-matrix.svg' },
  { name: 'Four Function', icon: '/art/tool-four-function.svg' },
]

// column and level place a label on the artwork, in cells.
const EQUATIONS = [
  { text: 'x² + y² = 9', column: 178, level: 66, className: 'equation--sun' },
  { text: 'y = 3 − x²/9', column: 142, level: 36, className: 'equation--hill' },
  { text: 'y = 6 − |x|', column: 240, level: 50, className: 'equation--mountain' },
  { text: 'y = sin(πx/3)', column: 100, level: 0.5, className: 'equation--wave' },
]

export default function Home() {
  return (
    <div className="home">
      <section className="hero">
        <div className="hero-text">
          <h1 className="hero-title">Welcome to Visualize</h1>
          <h2 className="hero-subtitle">Bring equations to life in both 2D and 3D!</h2>
          <div className="hero-actions">
            <Link className="button button--primary" to="/2D">2D Graph</Link>
            <Link className="button button--secondary" to="/3D">3D Graph</Link>
          </div>
        </div>
        <div className="hero-wave" aria-hidden="true" />
        {EQUATIONS.map(equation => (
          <span
            key={equation.text}
            className={`equation ${equation.className}`}
            style={{ '--column': equation.column, '--level': equation.level }}
            aria-hidden="true"
          >
            {equation.text}
          </span>
        ))}
      </section>

      <section className="tool-strip">
        <div className="tool-track">
          {[0, 1, 2].map(copy => (
            <div className="tool-group" key={copy} aria-hidden={copy > 0}>
              {TOOLS.map(tool => (
                <figure className="tool" key={tool.name}>
                  <img src={tool.icon} alt="" width="96" height="96" />
                  <figcaption>{tool.name}</figcaption>
                </figure>
              ))}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
