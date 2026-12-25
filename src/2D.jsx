import { useCallback, useMemo, useState } from 'react'
import EquationList from './shared/EquationList.jsx'
import GraphCanvas from './shared/GraphCanvas.jsx'
import { parseEquation } from './shared/equations.js'
import { DEFAULT_VIEW, createEquation, drawEquation } from './shared/plot.js'
import './shared/tools.css'

// Unchanged rows keep the same object, so only the edited one is parsed again.
const parsedEquations = new WeakMap()

function parse(equation) {
  if (!parsedEquations.has(equation)) parsedEquations.set(equation, parseEquation(equation.text))
  return parsedEquations.get(equation)
}

function Graph2d(){
  const [equations, setEquations] = useState(() => [createEquation('', [])])
  const [view, setView] = useState(DEFAULT_VIEW)
  // The ids of valid equations with no curve in the current view, such as "3,5"
  const [undrawn, setUndrawn] = useState('')

  const curves = useMemo(
    () => equations.map(equation => ({ ...equation, parsed: parse(equation) })),
    [equations]
  )
  const messages = Object.fromEntries(
    curves.filter(curve => curve.parsed.kind === 'error').map(curve => [curve.id, curve.parsed.message])
  )

  const notes = Object.fromEntries(undrawn.split(',').map(id => [id, 'Nothing to draw here.']))

  const draw = useCallback((ctx, plane) => {
    const missing = curves.filter(curve => {
      const isDrawn = drawEquation(ctx, plane, curve.parsed, curve.color)
      return !isDrawn && curve.parsed.evaluate
    })
    // The canvas has no size until it has been measured.
    if (plane.width > 0) setUndrawn(missing.map(curve => curve.id).join(','))
  }, [curves])

  return (
    <main className="container">
      <GraphCanvas
        view={view}
        onViewChange={setView}
        draw={draw}
        label="Graph of the entered equations. Drag or use the arrow keys to move, and plus or minus to zoom."
      />

      <aside className="equations-sidebar">
        <EquationList
          title="Equations"
          equations={equations}
          onChange={setEquations}
          messages={messages}
          notes={notes}
          placeholder="y = f(x)"
          hint="Press Enter to add another equation."
        />
      </aside>
    </main>
  )
}

export default Graph2d
