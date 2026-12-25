import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { BufferAttribute, BufferGeometry, Color, DoubleSide } from 'three'
import EquationList from './shared/EquationList.jsx'
import Scene3D from './shared/Scene3D.jsx'
import { parseEquation } from './shared/equations.js'
import { createEquation } from './shared/plot.js'
import { buildImplicitSurface, buildSurface } from './math/surfaces.js'
import './shared/tools.css'

const RANGES = [1, 2, 5, 10, 20, 50]

// Unchanged rows keep the same object, so only the edited one is parsed and built again.
const parsedEquations = new WeakMap()

function parse(equation) {
  if (!parsedEquations.has(equation)) parsedEquations.set(equation, parseEquation(equation.text, 3))
  return parsedEquations.get(equation)
}

// Each vertex is shaded by its height: dark at the bottom of the box, the row's colour in the middle, pale at the top.
function heightColors(positions, color, range) {
  const middle = new Color(color)
  const dark = middle.clone().lerp(new Color('#000000'), 0.7)
  const pale = middle.clone().lerp(new Color('#FFFFFF'), 0.6)
  const colors = new Float32Array(positions.length)
  const shade = new Color()
  for (let i = 0; i < positions.length; i += 3) {
    const height = (positions[i + 2] + range) / (2 * range)
    if (height < 0.5) shade.lerpColors(dark, middle, height * 2)
    else shade.lerpColors(middle, pale, height * 2 - 1)
    shade.toArray(colors, i)
  }
  return colors
}

function Surface({ id, parsed, color, range, onBuilt }) {
  const geometry = useMemo(() => {
    const build = parsed.kind === 'z' ? buildSurface : buildImplicitSurface
    const { positions, normals } = build(parsed.evaluate, range)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new BufferAttribute(normals, 3))
    geometry.setAttribute('color', new BufferAttribute(heightColors(positions, color, range), 3))
    return geometry
  }, [parsed, color, range])

  useEffect(() => () => geometry.dispose(), [geometry])

  useEffect(() => onBuilt(id, geometry.attributes.position.count === 0), [id, geometry, onBuilt])

  return (
    <mesh geometry={geometry}>
      <meshLambertMaterial vertexColors side={DoubleSide} />
    </mesh>
  )
}

export default function Graph3d() {
  const [equations, setEquations] = useState(() => [createEquation('z = sin(x) * cos(y)', [])])
  const [range, setRange] = useState(5)
  // The ids of equations whose surface has no part inside the box
  const [emptyIds, setEmptyIds] = useState(() => new Set())
  // Building a surface takes a moment, so typing is drawn first.
  const shownEquations = useDeferredValue(equations)
  const shownRange = useDeferredValue(range)

  const messages = Object.fromEntries(
    equations
      .filter(equation => parse(equation).kind === 'error')
      .map(equation => [equation.id, parse(equation).message])
  )

  const notes = Object.fromEntries(
    equations
      .filter(equation => emptyIds.has(equation.id) && parse(equation).evaluate)
      .map(equation => [equation.id, 'Nothing to draw here.'])
  )

  const handleBuilt = useCallback((id, isEmpty) => {
    setEmptyIds(ids => {
      if (ids.has(id) === isEmpty) return ids
      const next = new Set(ids)
      if (isEmpty) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  return (
    <main className="container">
      <Scene3D
        range={shownRange}
        label="3D graph of the entered equations. Drag or use the arrow keys to turn it, and plus or minus to zoom."
      >
        {shownEquations.map(equation => {
          const parsed = parse(equation)
          if (parsed.kind !== 'z' && parsed.kind !== 'implicit') return null
          return (
            <Surface
              key={equation.id}
              id={equation.id}
              parsed={parsed}
              color={equation.color}
              range={shownRange}
              onBuilt={handleBuilt}
            />
          )
        })}
      </Scene3D>

      <aside className="equations-sidebar">
        <EquationList
          title="Surfaces"
          equations={equations}
          onChange={setEquations}
          messages={messages}
          notes={notes}
          placeholder="z = f(x, y)"
          hint="Press Enter to add another equation."
        />
        <div className="panel-section">
          <label className="field">
            Axis range
            <select value={range} onChange={event => setRange(Number(event.target.value))}>
              {RANGES.map(option => (
                <option key={option} value={option}>−{option} to {option}</option>
              ))}
            </select>
          </label>
          <p className="equations-hint">Darker is lower, lighter is higher.</p>
        </div>
      </aside>
    </main>
  )
}
