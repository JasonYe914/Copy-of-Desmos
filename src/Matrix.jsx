import { useCallback, useEffect, useMemo, useState } from 'react'
import { Line } from '@react-three/drei'
import { DoubleSide, Quaternion, Vector3 } from 'three'
import GraphCanvas from './shared/GraphCanvas.jsx'
import Scene3D from './shared/Scene3D.jsx'
import { formatNumber, parseNumber } from './shared/equations.js'
import { DEFAULT_VIEW, PLOT_COLORS, niceStep, prefersReducedMotion } from './shared/plot.js'
import {
  add, blend, determinant, eigen, inverse, multiply, reduce, scale, solve, subtract, transpose,
} from './math/matrices.js'
import './shared/tools.css'
import './Matrix.css'

const MAX_SIZE = 6
const PLAY_MILLISECONDS = 2500
const [GRID_COLOR, ...VECTOR_COLORS] = PLOT_COLORS.curves
const EIGEN_COLOR = VECTOR_COLORS[3]
const BASIS_NAMES = ['î', 'ĵ', 'k̂']
const PARAMETER_NAMES = ['s', 't', 'u', 'v', 'w', 'p']

const OPERATIONS = [
  { id: 'multiply', label: 'A × B', uses: ['A', 'B'], run: ({ A, B }) => multiply(A, B) },
  { id: 'add', label: 'A + B', uses: ['A', 'B'], run: ({ A, B }) => add(A, B) },
  { id: 'subtract', label: 'A − B', uses: ['A', 'B'], run: ({ A, B }) => subtract(A, B) },
  { id: 'scale', label: 'k × A', uses: ['k', 'A'], run: ({ k, A }) => scale(k, A) },
  { id: 'transpose', label: 'Transpose of A', uses: ['A'], run: ({ A }) => transpose(A) },
  { id: 'determinant', label: 'Determinant of A', uses: ['A'], run: ({ A }) => determinant(A) },
  { id: 'inverse', label: 'Inverse of A', uses: ['A'], run: ({ A }) => inverse(A) },
  { id: 'reduce', label: 'Row reduce A (rank)', uses: ['A'], run: ({ A }) => reduce(A) },
  { id: 'solve', label: 'Solve Ax = b', uses: ['A', 'b'], run: ({ A, b }) => solve(A, b) },
  { id: 'eigen', label: 'Eigenvalues of A', uses: ['A'], run: ({ A }) => eigen(A) },
]

function createMatrix(entries) {
  const cells = Array.from({ length: MAX_SIZE }, (_, row) =>
    Array.from({ length: MAX_SIZE }, (_, column) => entries[row]?.[column] ?? '0'))
  return { rows: entries.length, cols: entries[0].length, cells }
}

// Returns { value } with the numbers, or { message, invalid } naming the first cell that can't be read.
function readCells(name, cells) {
  const invalid = new Set()
  let message = null
  const value = cells.map((row, i) => row.map((text, j) => {
    const parsed = parseNumber(text)
    if (parsed.message) {
      invalid.add(`${i},${j}`)
      const column = row.length > 1 ? `, column ${j + 1}` : ''
      message ??= `${name}, row ${i + 1}${column}: ${parsed.message}`
    }
    return parsed.value
  }))
  return message ? { message, invalid } : { value, invalid }
}

function shownCells(matrix) {
  return matrix.cells.slice(0, matrix.rows).map(row => row.slice(0, matrix.cols))
}

function formatVector(vector, scale) {
  return `(${vector.map(entry => formatNumber(entry, 4, scale)).join(', ')})`
}

function formatComplex({ re, im }, scale) {
  const real = formatNumber(re, 4, scale)
  const size = formatNumber(Math.abs(im), 4, scale)
  if (size === '0') return real
  const imaginary = `${size === '1' ? '' : size}i`
  if (real === '0') return im < 0 ? `−${imaginary}` : imaginary
  return `${real} ${im < 0 ? '−' : '+'} ${imaginary}`
}

function formatPair({ re, im }, scale) {
  const real = formatNumber(re, 4, scale)
  const imaginary = formatComplex({ re: 0, im }, scale)
  return real === '0' ? `±${imaginary}` : `${real} ± ${imaginary}`
}

function moveBetweenCells(event, row, column, rows, cols) {
  const input = event.currentTarget
  const { selectionStart: start, selectionEnd: end, value } = input
  const allSelected = start === 0 && end === value.length
  // Left and right still move the caret until it reaches the end of the text.
  const target = {
    ArrowUp: [row - 1, column],
    ArrowDown: [row + 1, column],
    ArrowLeft: (allSelected || end === 0) && [row, column - 1],
    ArrowRight: (allSelected || start === value.length) && [row, column + 1],
  }[event.key]
  if (!target) return
  const [nextRow, nextColumn] = target
  if (nextRow < 0 || nextRow >= rows || nextColumn < 0 || nextColumn >= cols) return
  event.preventDefault()
  const next = input.closest('.matrix-grid').querySelectorAll('input')[nextRow * cols + nextColumn]
  next.focus()
  next.select()
}

function MatrixGrid({ name, cells, invalid, onChange }) {
  const rows = cells.length
  const cols = cells[0].length
  return (
    <div className="matrix-grid" style={{ '--columns': cols }}>
      {cells.map((row, i) => row.map((text, j) => (
        <input
          key={`${i},${j}`}
          value={text}
          aria-label={name === 'b' ? `b row ${i + 1}` : `${name} row ${i + 1} column ${j + 1}`}
          aria-invalid={invalid.has(`${i},${j}`) ? true : undefined}
          autoComplete="off"
          spellCheck="false"
          onChange={event => onChange(i, j, event.target.value)}
          onFocus={event => event.target.select()}
          onKeyDown={event => moveBetweenCells(event, i, j, rows, cols)}
        />
      )))}
    </div>
  )
}

function SizeStepper({ name, noun, count, onChange }) {
  return (
    <div className="size-stepper">
      <span>{noun}s</span>
      <button
        type="button"
        className="icon-button"
        aria-label={`Remove a ${noun.toLowerCase()} from ${name}`}
        disabled={count === 1}
        onClick={() => onChange(count - 1)}
      >
        −
      </button>
      <output>{count}</output>
      <button
        type="button"
        className="icon-button"
        aria-label={`Add a ${noun.toLowerCase()} to ${name}`}
        disabled={count === MAX_SIZE}
        onClick={() => onChange(count + 1)}
      >
        +
      </button>
    </div>
  )
}

function MatrixEditor({ name, matrix, invalid, onChange }) {
  function changeCell(row, column, text) {
    const cells = matrix.cells.map(cellRow => [...cellRow])
    cells[row][column] = text
    onChange({ ...matrix, cells })
  }

  return (
    <fieldset className="panel-section matrix-editor">
      <legend>Matrix {name}</legend>
      <div className="size-steppers">
        <SizeStepper name={name} noun="Row" count={matrix.rows} onChange={rows => onChange({ ...matrix, rows })} />
        <SizeStepper name={name} noun="Column" count={matrix.cols} onChange={cols => onChange({ ...matrix, cols })} />
      </div>
      <MatrixGrid name={name} cells={shownCells(matrix)} invalid={invalid} onChange={changeCell} />
    </fieldset>
  )
}

function MatrixOutput({ matrix, scale, label }) {
  return (
    <div className="matrix-scroll">
      <table className="matrix-output" aria-label={label}>
        <tbody>
          {matrix.map((row, i) => (
            <tr key={i}>
              {row.map((value, j) => <td key={j}>{formatNumber(value, 6, scale)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SolveResult({ result }) {
  if (result.kind === 'none') return <p className="notice">There is no solution.</p>
  if (result.kind === 'one') {
    return (
      <>
        <p>One solution:</p>
        <p className="result">x = {formatVector(result.solution, result.scale)}</p>
      </>
    )
  }
  const terms = result.directions.map((direction, i) => ` + ${PARAMETER_NAMES[i]}·${formatVector(direction, result.scale)}`)
  const names = PARAMETER_NAMES.slice(0, terms.length).join(', ')
  return (
    <>
      <p>Infinitely many solutions, one for each choice of {names}:</p>
      <p className="result">x = {formatVector(result.solution, result.scale)}{terms.join('')}</p>
    </>
  )
}

function ReduceResult({ result }) {
  return (
    <>
      <p className="result">Rank {result.rank}</p>
      <p>Row-reduced A:</p>
      <MatrixOutput matrix={result.matrix} scale={result.scale} label="Row-reduced A" />
      {result.nullSpace.length === 0
        ? <p>Only x = 0 gives Ax = 0.</p>
        : (
          <>
            <p>Ax = 0 for every mix of:</p>
            {result.nullSpace.map((vector, i) => <p className="result" key={i}>{formatVector(vector, result.scale)}</p>)}
          </>
        )}
    </>
  )
}

function EigenResult({ result }) {
  const noRealValues = result.values.every(entry => typeof entry.value !== 'number')
  // A conjugate pair is listed once, under the value with the positive imaginary part.
  const listed = result.values.filter(entry => typeof entry.value === 'number' || entry.value.im > 0)
  return (
    <>
      {listed.map(({ value, multiplicity, vectors }, i) => (
        <div className="eigen-value" key={i}>
          <p className="result">
            λ = {typeof value === 'number' ? formatNumber(value, 6, result.scale) : formatPair(value, result.scale)}
            {multiplicity > 1 && <span> ({multiplicity} times)</span>}
          </p>
          {typeof value === 'number'
            ? vectors.map((vector, j) => <p key={j}>v = {formatVector(vector)}</p>)
            : vectors.map((vector, j) => (
              <div key={j}>
                <p>for {formatComplex(value, result.scale)}: v = ({vector.map(part => formatComplex(part)).join(', ')})</p>
                <p>
                  for {formatComplex({ re: value.re, im: -value.im }, result.scale)}: v = (
                  {vector.map(({ re, im }) => formatComplex({ re, im: -im })).join(', ')})
                </p>
              </div>
            ))}
        </div>
      ))}
      {result.defective && <p className="notice">This matrix doesn't have enough independent eigenvectors.</p>}
      {noRealValues && <p className="notice">No real direction stays the same.</p>}
    </>
  )
}

function Result({ operation, result }) {
  if (!result.ok) return <p className="notice">{result.message}</p>
  if (operation === 'solve') return <SolveResult result={result} />
  if (operation === 'reduce') return <ReduceResult result={result} />
  if (operation === 'eigen') return <EigenResult result={result} />
  if (operation === 'determinant') return <p className="result">det A = {formatNumber(result.value, 6, result.scale)}</p>
  return <MatrixOutput matrix={result.matrix} scale={result.scale} label="Result" />
}

// The directions worth drawing. When every direction is an eigenvector, no line stands out.
function eigenLines(eigenResult, dimension) {
  if (!eigenResult.ok) return { directions: [], note: eigenResult.message }
  const real = eigenResult.values.filter(entry => typeof entry.value === 'number')
  if (real.some(entry => entry.vectors.length === dimension)) {
    return { directions: [], note: 'Every direction is an eigenvector, so no single line stands out.' }
  }
  if (real.length === 0) {
    return { directions: [], note: 'There are no real eigenvector lines: every direction gets turned.' }
  }
  return {
    directions: real.flatMap(entry => entry.vectors),
    note: 'Dashed lines are eigenvector directions. Vectors on them stay on them.',
  }
}

function column(matrix, index) {
  return matrix.map(row => row[index])
}

function strokePath(ctx, plane, points) {
  ctx.beginPath()
  points.forEach(([x, y], i) => {
    const pixel = plane.toPixel(x, y)
    if (i === 0) ctx.moveTo(pixel.x, pixel.y)
    else ctx.lineTo(pixel.x, pixel.y)
  })
  ctx.stroke()
}

function drawText(ctx, text, { x, y }, color) {
  ctx.lineWidth = 4
  ctx.strokeStyle = '#FFFFFF'
  ctx.strokeText(text, x, y)
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
}

function drawArrow(ctx, plane, [x, y], color, name) {
  const start = plane.toPixel(0, 0)
  const end = plane.toPixel(x, y)
  const length = Math.hypot(end.x - start.x, end.y - start.y)
  if (length < 1) return
  const along = { x: (end.x - start.x) / length, y: (end.y - start.y) / length }
  const head = Math.min(12, length)
  const base = { x: end.x - along.x * head, y: end.y - along.y * head }

  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(start.x, start.y)
  ctx.lineTo(base.x, base.y)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(end.x, end.y)
  ctx.lineTo(base.x - along.y * head / 2, base.y + along.x * head / 2)
  ctx.lineTo(base.x + along.y * head / 2, base.y - along.x * head / 2)
  ctx.fill()
  drawText(ctx, name, { x: end.x + along.x * 14, y: end.y + along.y * 14 }, color)
}

function drawTransformation(ctx, plane, matrix, directions, area) {
  const { bounds, gridStep, width, height, view } = plane
  const [i, j] = [column(matrix, 0), column(matrix, 1)]
  const map = (x, y) => [i[0] * x + j[0] * y, i[1] * x + j[1] * y]

  // Enough original grid lines to cover twice what is on screen.
  const reach = 2 * Math.max(...Object.values(bounds).map(Math.abs))
  const count = Math.min(Math.ceil(reach / gridStep), 30)
  const end = count * gridStep
  ctx.save()
  ctx.strokeStyle = GRID_COLOR
  ctx.globalAlpha = 0.45
  ctx.lineWidth = 1
  for (let k = -count; k <= count; k++) {
    strokePath(ctx, plane, [map(k * gridStep, -end), map(k * gridStep, end)])
    strokePath(ctx, plane, [map(-end, k * gridStep), map(end, k * gridStep)])
  }

  const square = [map(0, 0), map(1, 0), map(1, 1), map(0, 1), map(0, 0)]
  ctx.globalAlpha = 0.3
  ctx.fillStyle = GRID_COLOR
  strokePath(ctx, plane, square)
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.lineWidth = 2
  strokePath(ctx, plane, square)

  const far = (width + height) / view.scale + Math.hypot(view.centerX, view.centerY)
  ctx.strokeStyle = EIGEN_COLOR
  ctx.lineWidth = 2.5
  ctx.setLineDash([9, 7])
  for (const [x, y] of directions) strokePath(ctx, plane, [[-far * x, -far * y], [far * x, far * y]])
  ctx.setLineDash([])

  ctx.font = `600 16px ${getComputedStyle(ctx.canvas).fontFamily}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  drawArrow(ctx, plane, i, VECTOR_COLORS[0], BASIS_NAMES[0])
  drawArrow(ctx, plane, j, VECTOR_COLORS[1], BASIS_NAMES[1])
  const [middleX, middleY] = map(0.5, 0.5)
  drawText(ctx, `area ${area}`, plane.toPixel(middleX, middleY), PLOT_COLORS.axis)
  ctx.restore()
}

function PlanePicture({ matrix, directions, area }) {
  const [view, setView] = useState(DEFAULT_VIEW)
  const draw = useCallback(
    (ctx, plane) => drawTransformation(ctx, plane, matrix, directions, area),
    [matrix, directions, area]
  )
  return (
    <GraphCanvas
      view={view}
      onViewChange={setView}
      draw={draw}
      label="What the matrix does to the plane. Drag or use the arrow keys to move, and plus or minus to zoom."
    />
  )
}

function Arrow({ tip, color, range }) {
  const length = Math.hypot(...tip)
  const head = Math.min(range * 0.08, length)
  const { position, quaternion } = useMemo(() => {
    const direction = new Vector3(...tip).normalize()
    return {
      // A cone is centred on its middle and points along y.
      position: new Vector3(...tip).addScaledVector(direction, -head / 2),
      quaternion: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction),
    }
  }, [tip, head])

  if (length === 0) return null
  return (
    <>
      <Line points={[[0, 0, 0], tip]} color={color} lineWidth={4} />
      <mesh position={position} quaternion={quaternion}>
        <coneGeometry args={[head / 3, head, 16]} />
        <meshBasicMaterial color={color} />
      </mesh>
    </>
  )
}

// The unit cube's corners are numbered by their bits: 1 is x, 2 is y and 4 is z.
const CUBE_CORNERS = Array.from({ length: 8 }, (_, n) => [n & 1, (n >> 1) & 1, (n >> 2) & 1])
const CUBE_EDGES = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(n => [1, 2, 4].filter(bit => !(n & bit)).map(bit => [n, n | bit]))
const CUBE_FACES = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]

function SpaceShapes({ matrix, directions, range }) {
  const map = point => matrix.map(row => row[0] * point[0] + row[1] * point[1] + row[2] * point[2])

  const gridStep = niceStep(range / 5)
  const offsets = [-2, -1, 0, 1, 2].map(k => k * gridStep)
  const end = 2 * gridStep
  const gridPoints = [[0, 1], [0, 2], [1, 2]].flatMap(axes => offsets.flatMap(offset => (
    [0, 1].flatMap(along => [-end, end].map(distance => {
      const point = [0, 0, 0]
      point[axes[along]] = distance
      point[axes[1 - along]] = offset
      return map(point)
    }))
  )))

  const corners = CUBE_CORNERS.map(map)
  const faces = new Float32Array(CUBE_FACES.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap(n => corners[n])))

  return (
    <>
      <Line points={gridPoints} segments color={GRID_COLOR} lineWidth={1} transparent opacity={0.45} />
      <mesh frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[faces, 3]} />
        </bufferGeometry>
        <meshBasicMaterial color={GRID_COLOR} transparent opacity={0.18} side={DoubleSide} depthWrite={false} />
      </mesh>
      <Line points={CUBE_EDGES.flatMap(([a, b]) => [corners[a], corners[b]])} segments color={GRID_COLOR} lineWidth={2} />
      {directions.map((direction, i) => (
        <Line
          key={i}
          points={[direction.map(value => -range * value), direction.map(value => range * value)]}
          color={EIGEN_COLOR}
          lineWidth={2.5}
          dashed
          dashSize={range * 0.05}
          gapSize={range * 0.035}
        />
      ))}
      {[0, 1, 2].map(index => (
        <Arrow key={index} tip={column(matrix, index)} color={VECTOR_COLORS[index]} range={range} />
      ))}
    </>
  )
}

function Picture({ picture, t, directions, area }) {
  const blended = useMemo(() => picture.matrix && blend(picture.matrix, t), [picture.matrix, t])

  if (!picture.matrix) {
    return (
      <div className="graph-panel">
        <p className="notice">{picture.reason}</p>
      </div>
    )
  }
  if (picture.matrix.length === 2) return <PlanePicture matrix={blended} directions={directions} area={area} />

  // Fits the unit cube both before and after, so the box doesn't change while playing.
  const extent = Math.max(1, ...picture.matrix.map(row => row.reduce((sum, value) => sum + Math.abs(value), 0)))
  const range = niceStep(Math.max(2, extent * 1.1))
  return (
    <Scene3D range={range} label="What the matrix does to space. Use the arrow keys to turn it, and plus or minus to zoom.">
      <SpaceShapes matrix={blended} directions={directions} range={range} />
    </Scene3D>
  )
}

export default function Matrix() {
  const [operationId, setOperationId] = useState('multiply')
  const [matrixA, setMatrixA] = useState(() => createMatrix([['2', '1'], ['1', '2']]))
  const [matrixB, setMatrixB] = useState(() => createMatrix([['0', '-1'], ['1', '0']]))
  const [vectorB, setVectorB] = useState(() => Array(MAX_SIZE).fill('1'))
  const [factor, setFactor] = useState('2')
  const [shown, setShown] = useState('A')
  const [t, setT] = useState(1)
  const [playing, setPlaying] = useState(false)

  const operation = OPERATIONS.find(candidate => candidate.id === operationId)
  const inputs = useMemo(() => ({
    A: readCells('A', shownCells(matrixA)),
    B: readCells('B', shownCells(matrixB)),
    b: readCells('b', vectorB.slice(0, matrixA.rows).map(text => [text])),
    k: parseNumber(factor),
  }), [matrixA, matrixB, vectorB, factor])

  const result = useMemo(() => {
    const unreadable = operation.uses.find(name => inputs[name].message)
    if (unreadable) {
      const { message } = inputs[unreadable]
      return { ok: false, message: unreadable === 'k' ? `k: ${message}` : message }
    }
    return operation.run({
      A: inputs.A.value,
      B: inputs.B.value,
      b: inputs.b.value?.map(row => row[0]),
      k: inputs.k.value,
    })
  }, [operation, inputs])

  const picture = useMemo(() => {
    const matrix = shown === 'result' ? result.matrix : inputs[shown].value
    const name = shown === 'result' ? 'The result' : shown
    if (!matrix) {
      if (shown !== 'result') return { reason: `Fix the marked cell to see ${name}.` }
      return { reason: "There is no result matrix to draw. Choose A or B." }
    }
    const rows = matrix.length
    const cols = matrix[0].length
    if (rows !== cols || rows < 2 || rows > 3) {
      return { reason: `There is a picture only for 2×2 and 3×3 matrices. ${name} is ${rows}×${cols}.` }
    }
    return { matrix }
  }, [shown, result, inputs])

  const dimension = picture.matrix?.length
  const lines = useMemo(
    () => (picture.matrix ? eigenLines(eigen(picture.matrix), picture.matrix.length) : null),
    [picture.matrix]
  )
  const { value: det, scale: detScale } = picture.matrix ? determinant(blend(picture.matrix, t)) : {}
  const area = picture.matrix ? formatNumber(Math.abs(det), 4, detScale) : ''

  const running = playing && t < 1 && Boolean(picture.matrix)

  useEffect(() => {
    if (!running) return
    let previous = null
    let frame = requestAnimationFrame(function step(now) {
      const elapsed = previous === null ? 0 : now - previous
      previous = now
      setT(current => Math.min(1, current + elapsed / PLAY_MILLISECONDS))
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [running])

  function togglePlay() {
    if (running) {
      setPlaying(false)
    } else if (prefersReducedMotion()) {
      setT(1)
    } else {
      if (t >= 1) setT(0)
      setPlaying(true)
    }
  }

  return (
    <main className="container">
      <Picture picture={picture} t={t} directions={lines?.directions} area={area} />

      <aside className="equations-sidebar matrix-sidebar">
        <h2>Matrix</h2>
        <div className="panel-body">
          <section className="panel-section" aria-label="Picture">
            <div className="segmented" role="group" aria-label="Matrix to draw">
              {[['A', 'A'], ['B', 'B'], ['result', 'Result']].map(([id, text]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={shown === id}
                  onClick={() => {
                    setShown(id)
                    setPlaying(false)
                  }}
                >
                  {text}
                </button>
              ))}
            </div>
            {picture.matrix && (
              <>
                <div className="play-row">
                  <button type="button" className="button button--primary" onClick={togglePlay}>
                    {running ? 'Pause' : 'Play'}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={t}
                    aria-label="t, from doing nothing to the whole matrix"
                    onChange={event => {
                      setPlaying(false)
                      setT(Number(event.target.value))
                    }}
                  />
                  <output>t = {t.toFixed(2)}</output>
                </div>
                <p className="result">det = {formatNumber(det, 4, detScale)}</p>
                <p>{dimension === 2 ? 'Area of the unit square' : 'Volume of the unit cube'}: {area}</p>
                {det < 0 && (
                  <p className="notice">
                    Negative determinant: {dimension === 2 ? 'the plane is flipped over.' : 'space is turned into its mirror image.'}
                  </p>
                )}
                {det === 0 && (
                  <p className="notice">
                    Determinant 0: {dimension === 2 ? 'the plane' : 'space'} is flattened.
                  </p>
                )}
                <p className="equations-hint">{lines.note}</p>
                <ul className="matrix-legend">
                  {BASIS_NAMES.slice(0, dimension).map((name, i) => (
                    <li key={name} style={{ color: VECTOR_COLORS[i] }}>
                      {name} goes to column {i + 1}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <MatrixEditor name="A" matrix={matrixA} invalid={inputs.A.invalid} onChange={setMatrixA} />
          <MatrixEditor name="B" matrix={matrixB} invalid={inputs.B.invalid} onChange={setMatrixB} />

          <section className="panel-section matrix-operation">
            <label className="field">
              Operation
              <select value={operationId} onChange={event => setOperationId(event.target.value)}>
                {OPERATIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            {operation.uses.includes('k') && (
              <label className="field">
                k
                <input
                  value={factor}
                  aria-invalid={inputs.k.message ? true : undefined}
                  autoComplete="off"
                  onChange={event => setFactor(event.target.value)}
                />
              </label>
            )}
            {operation.uses.includes('b') && (
              <fieldset className="matrix-editor">
                <legend>b</legend>
                <MatrixGrid
                  name="b"
                  cells={vectorB.slice(0, matrixA.rows).map(text => [text])}
                  invalid={inputs.b.invalid}
                  onChange={(row, _, text) => setVectorB(vectorB.map((old, i) => (i === row ? text : old)))}
                />
              </fieldset>
            )}
            <div aria-live="polite">
              <Result operation={operationId} result={result} />
            </div>
          </section>
        </div>
      </aside>
    </main>
  )
}
