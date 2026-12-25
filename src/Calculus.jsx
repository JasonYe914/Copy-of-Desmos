import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react'
import { Announcer } from './shared/EquationList.jsx'
import GraphCanvas from './shared/GraphCanvas.jsx'
import { sampleCurve } from './shared/curves.js'
import { formatNumber, parseEquation, parseNumber } from './shared/equations.js'
import { DEFAULT_VIEW, PLOT_COLORS, drawEquation, niceStep } from './shared/plot.js'
import { differentiate, integrate, isPole, riemannSum, sizeNearby } from './math/calculus.js'
import './shared/tools.css'

const [CURVE_COLOR, SLOPE_COLOR, TANGENT_COLOR] = PLOT_COLORS.curves
const ABOVE_FILL = 'rgba(10, 75, 168, 0.25)'
const BELOW_FILL = 'rgba(196, 62, 24, 0.3)'
const GRAB_PIXELS = 22
const KEY_STEPS = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }
const MAX_RECTANGLES = 200
const STACK = { display: 'grid', gap: 'var(--space-2)' }

// Keeps far off-screen points at coordinates the canvas can still draw.
function clampPixel(value) {
  return Math.min(Math.max(value, -1e6), 1e6)
}

function toCanvas(plane, x, y) {
  const point = plane.toPixel(x, y)
  return [clampPixel(point.x), clampPixel(point.y)]
}

// Rounds a dragged position to about a pixel, so that values such as 0 can be hit exactly.
function snap(value, view) {
  const step = niceStep(1 / view.scale)
  return String(Number((Math.round(value / step) * step).toPrecision(12)))
}

// Arrow keys change a number by 0.1, or by 1 with Shift.
function stepped(value, direction, isLarge) {
  return String(Number((value + direction * (isLarge ? 1 : 0.1)).toPrecision(12)))
}

function tangentEquation(x, y, slope, slopeScale) {
  if (!Number.isFinite(slope)) return `x = ${formatNumber(x, 6, 0)}`
  const intercept = y - slope * x
  const slopeText = formatNumber(slope, 6, slopeScale)
  const interceptText = formatNumber(intercept, 6, Math.max(Math.abs(y), Math.abs(slope * x)))
  if (slopeText === '0') return `y = ${interceptText}`
  const term = slopeText === '1' ? 'x' : slopeText === '−1' ? '−x' : `${slopeText}x`
  if (interceptText === '0') return `y = ${term}`
  const sign = interceptText.startsWith('−') ? '−' : '+'
  return `y = ${term} ${sign} ${interceptText.replace(/^−/, '')}`
}

function integralProblem({ status, at }) {
  const place = `x ≈ ${formatNumber(at, 4)}`
  if (status === 'diverges') return `This integral diverges: f(x) has an asymptote at ${place}.`
  if (status === 'undefined') return `This integral is undefined: f(x) has no value near ${place}.`
  if (status === 'overflow') return `f(x) grows too large to calculate with near ${place}, so no value is shown.`
  return `This integral couldn't be calculated reliably near ${place}, so no value is shown.`
}

function formulaText({ formula, isTooLong }) {
  if (formula) return `f′(x) = ${formula}`
  if (isTooLong) return 'The formula for f′(x) is too long to show. Slopes are still worked out.'
  return 'There is no formula for f′(x), so slopes are worked out numerically.'
}

// Like f, but with no value at a pole, even when rounding lands just beside it.
function withoutPoles(f) {
  return x => (isPole(f, x) ? NaN : f(x))
}

// A dashed line that runs to a pole is very slow to draw, so it is cut off just past the screen.
function drawSlopeCurve(ctx, plane, slopeAt) {
  const { yMin, yMax } = plane.bounds
  const margin = yMax - yMin
  const evaluate = x => Math.min(Math.max(slopeAt(x), yMin - margin), yMax + margin)
  drawEquation(ctx, plane, { kind: 'y', evaluate }, SLOPE_COLOR, { dash: [8, 6] })
}

function drawDot(ctx, x, y, radius, color) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, 2 * Math.PI)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.strokeStyle = color
  ctx.lineWidth = 3
  ctx.stroke()
}

function drawTangent(ctx, plane, x, y, slope) {
  const { xMin, xMax, yMin, yMax } = plane.bounds
  const ends = Number.isFinite(slope)
    ? [[xMin, y + slope * (xMin - x)], [xMax, y + slope * (xMax - x)]]
    : [[x, yMin], [x, yMax]]
  ctx.strokeStyle = TANGENT_COLOR
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(...toCanvas(plane, ...ends[0]))
  ctx.lineTo(...toCanvas(plane, ...ends[1]))
  ctx.stroke()
}

// Fills between the curve and the x axis, in one colour above the axis and another below.
function drawArea(ctx, plane, f, a, b) {
  const start = Math.max(Math.min(a, b), plane.bounds.xMin)
  const end = Math.min(Math.max(a, b), plane.bounds.xMax)
  if (start >= end) return
  const steps = Math.ceil((end - start) * plane.view.scale)
  const segments = sampleCurve(f, start, end, steps, 3 / plane.view.scale)

  for (const [limit, color] of [[Math.max, ABOVE_FILL], [Math.min, BELOW_FILL]]) {
    ctx.fillStyle = color
    ctx.beginPath()
    for (const segment of segments) {
      ctx.moveTo(...toCanvas(plane, segment[0][0], 0))
      segment.forEach(([x, y]) => ctx.lineTo(...toCanvas(plane, x, limit(y, 0))))
      ctx.lineTo(...toCanvas(plane, segment.at(-1)[0], 0))
    }
    ctx.fill()
  }
}

function drawRectangles(ctx, plane, rectangles) {
  ctx.lineWidth = 1
  for (const { x, width, height } of rectangles) {
    if (!Number.isFinite(height)) continue
    const [left, top] = toCanvas(plane, x, height)
    const [right, bottom] = toCanvas(plane, x + width, 0)
    ctx.fillStyle = height >= 0 ? ABOVE_FILL : BELOW_FILL
    ctx.fillRect(left, top, right - left, bottom - top)
    ctx.strokeStyle = height >= 0 ? CURVE_COLOR : SLOPE_COLOR
    ctx.strokeRect(left, top, right - left, bottom - top)
  }
}

function drawBound(ctx, plane, x, name) {
  const px = clampPixel(plane.toPixel(x, 0).x)
  ctx.strokeStyle = PLOT_COLORS.axis
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(px, 0)
  ctx.lineTo(px, plane.height)
  ctx.stroke()
  const handleY = plane.height - GRAB_PIXELS
  drawDot(ctx, px, handleY, 11, PLOT_COLORS.axis)
  ctx.fillStyle = PLOT_COLORS.axis
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, px, handleY)
}

function NumberField({ id, label, text, onChange, error }) {
  function handleKeyDown(event) {
    const { value } = parseNumber(text)
    if ((event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || value === undefined) return
    event.preventDefault()
    onChange(stepped(value, KEY_STEPS[event.key], event.shiftKey))
  }

  return (
    <>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          value={text}
          autoComplete="off"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={event => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
        />
      </div>
      {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
    </>
  )
}

export default function Calculus() {
  const [functionText, setFunctionText] = useState('x^3 - 3x')
  const [mode, setMode] = useState('derivative')
  const [pointText, setPointText] = useState('1.5')
  const [aText, setAText] = useState('0')
  const [bText, setBText] = useState('2')
  const [showRiemann, setShowRiemann] = useState(false)
  const [countText, setCountText] = useState('8')
  const [rule, setRule] = useState('midpoint')
  const [view, setView] = useState(DEFAULT_VIEW)
  // What the current drag moves: 'point', 'a' or 'b'
  const dragRef = useRef(null)

  const parsed = useMemo(() => parseEquation(functionText), [functionText])
  const equation = parsed.kind === 'y' ? parsed : null
  const functionError = parsed.kind === 'error'
    ? parsed.message
    : !equation && parsed.kind !== 'empty' && 'Type a function of x, like x^2 or sin(x).'
  const f = equation?.evaluate
  const derivative = useMemo(() => equation && differentiate(equation), [equation])

  const point = parseNumber(pointText)
  const boundA = parseNumber(aText)
  const boundB = parseNumber(bText)
  const x = point.value
  const a = boundA.value
  const b = boundB.value
  const hasBounds = a !== undefined && b !== undefined
  // The values at x, each with the size used to tell rounding noise from a tiny result
  const { y, yScale, slope, slopeScale } = useMemo(() => {
    if (!derivative || x === undefined) return { y: NaN, yScale: 1, slope: NaN, slopeScale: 1 }
    return {
      y: isPole(f, x) ? NaN : f(x),
      yScale: sizeNearby(f, x),
      slope: derivative.evaluate(x),
      slopeScale: sizeNearby(derivative.evaluate, x),
    }
  }, [f, derivative, x])
  const count = Number(countText)
  const isCountValid = Number.isInteger(count) && count >= 1 && count <= MAX_RECTANGLES

  // Deferred, so that dragging stays smooth while a slow integral is worked out.
  const deferredA = useDeferredValue(a)
  const deferredB = useDeferredValue(b)
  const result = useMemo(
    () => mode === 'integral' && f && deferredA !== undefined && deferredB !== undefined
      ? integrate(f, deferredA, deferredB)
      : null,
    [mode, f, deferredA, deferredB]
  )
  const riemann = useMemo(
    () => mode === 'integral' && showRiemann && isCountValid && f && a !== undefined && b !== undefined
      ? riemannSum(withoutPoles(f), a, b, count, rule)
      : null,
    [mode, showRiemann, isCountValid, f, a, b, count, rule]
  )
  // The size of the areas being added up, beside which a tiny total is only rounding noise
  const areaScale = useMemo(
    () => result?.status === 'ok'
      ? Math.abs(riemannSum(at => Math.abs(f(at)), deferredA, deferredB, 50, 'midpoint').sum ?? 1)
      : 1,
    [result, f, deferredA, deferredB]
  )

  const draw = useCallback((ctx, plane) => {
    if (!equation) return
    if (mode === 'derivative') {
      drawEquation(ctx, plane, equation, CURVE_COLOR)
      drawSlopeCurve(ctx, plane, derivative.evaluate)
      if (!Number.isFinite(y)) return
      if (!Number.isNaN(slope)) drawTangent(ctx, plane, x, y, slope)
      drawDot(ctx, ...toCanvas(plane, x, y), 7, TANGENT_COLOR)
    } else {
      if (riemann) drawRectangles(ctx, plane, riemann.rectangles)
      else if (a !== undefined && b !== undefined) drawArea(ctx, plane, equation.evaluate, a, b)
      drawEquation(ctx, plane, equation, CURVE_COLOR)
      if (a !== undefined) drawBound(ctx, plane, a, 'a')
      if (b !== undefined) drawBound(ctx, plane, b, 'b')
    }
  }, [equation, derivative, mode, x, y, slope, a, b, riemann])

  // Which draggable thing is under the pointer, if any
  function findHandle(position, plane) {
    const pointer = plane.toPixel(position.x, position.y)
    if (mode === 'integral') {
      const nearest = [['b', b], ['a', a]]
        .filter(([, value]) => value !== undefined)
        .map(([name, value]) => ({ name, distance: Math.abs(plane.toPixel(value, 0).x - pointer.x) }))
        .sort((first, second) => first.distance - second.distance)[0]
      return nearest?.distance <= GRAB_PIXELS ? nearest.name : null
    }
    if (!equation) return null
    // Either the point itself or anywhere on the curve
    const isNear = atX => {
      const target = plane.toPixel(atX, f(atX))
      return Math.hypot(target.x - pointer.x, target.y - pointer.y) <= GRAB_PIXELS
    }
    return (x !== undefined && isNear(x)) || isNear(position.x) ? 'point' : null
  }

  function moveHandle(position) {
    const setters = { point: setPointText, a: setAText, b: setBText }
    setters[dragRef.current]?.(snap(position.x, view))
  }

  function handlePointerDown(position, event, plane) {
    dragRef.current = findHandle(position, plane)
    if (!dragRef.current) return false
    moveHandle(position)
    return true
  }

  function handlePointerMove(position, event) {
    if (event.buttons !== 0) moveHandle(position)
  }

  function stopDragging() {
    dragRef.current = null
  }

  // Left and right move the tangent point. With Shift they pan the graph as usual.
  function handleKeyDown(event) {
    const isSideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
    if (mode !== 'derivative' || !isSideways || event.shiftKey || x === undefined) return false
    event.preventDefault()
    setPointText(stepped(x, KEY_STEPS[event.key], false))
    return true
  }

  const canvasLabel = mode === 'derivative'
    ? 'Graph of f and its derivative. Drag the point along the curve, or use the left and right arrow keys to move it.'
    : 'Graph of the area under f. Drag the lines a and b to change the bounds.'

  const errors = [
    functionError,
    mode === 'derivative' ? point.message : boundA.message,
    mode === 'integral' && boundB.message,
  ].filter(Boolean).join(' ')

  return (
    <main className="container">
      <GraphCanvas
        view={view}
        onViewChange={setView}
        draw={draw}
        label={canvasLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={stopDragging}
        onPointerCancel={stopDragging}
        onKeyDown={handleKeyDown}
      />

      <aside className="equations-sidebar">
        <h2>Calculus</h2>
        <Announcer message={errors} />
        <div className="panel-body">
          <section className="panel-section" style={STACK}>
            <div className="field">
              <label htmlFor="function">f(x) =</label>
              <input
                id="function"
                value={functionText}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-invalid={Boolean(functionError)}
                aria-describedby={functionError ? 'function-error' : undefined}
                onChange={event => setFunctionText(event.target.value)}
              />
            </div>
            {functionError && <p className="field-error" id="function-error">{functionError}</p>}
            <div className="segmented" role="group" aria-label="Tool">
              {[['derivative', 'Derivative'], ['integral', 'Integral']].map(([value, name]) => (
                <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>
                  {name}
                </button>
              ))}
            </div>
          </section>

          {mode === 'derivative' ? (
            <>
              <section className="panel-section" style={STACK}>
                {derivative && <p className="result">{formulaText(derivative)}</p>}
                <p className="equations-hint">The solid curve is f and the dashed curve is f′.</p>
                <NumberField id="point" label="x =" text={pointText} onChange={setPointText} error={point.message} />
              </section>

              {equation && x !== undefined && (
                <section className="panel-section" style={STACK} aria-live="polite">
                  {!Number.isFinite(y) ? (
                    <p className="notice">f(x) isn&apos;t defined at x = {formatNumber(x, 6, 0)}, so there is no tangent.</p>
                  ) : (
                    <>
                      <p className="result">f(x) = {formatNumber(y, 6, yScale)}</p>
                      {Number.isNaN(slope) ? (
                        <p className="notice">
                          There is no tangent here: the curve has a corner or jump, or stops.
                        </p>
                      ) : (
                        <>
                          <p className="result">
                            {Number.isFinite(slope)
                              ? `Slope = ${formatNumber(slope, 6, slopeScale)}`
                              : 'Vertical tangent: the slope is infinite.'}
                          </p>
                          <p className="result">Tangent: {tangentEquation(x, y, slope, slopeScale)}</p>
                        </>
                      )}
                    </>
                  )}
                </section>
              )}
            </>
          ) : (
            <>
              <section className="panel-section" style={STACK}>
                <NumberField id="bound-a" label="a =" text={aText} onChange={setAText} error={boundA.message} />
                <NumberField id="bound-b" label="b =" text={bText} onChange={setBText} error={boundB.message} />
                <p className="equations-hint">Blue area is above the x axis, and orange area is below it.</p>
              </section>

              <section className="panel-section" style={STACK} aria-live="polite">
                {result && hasBounds && (result.status === 'ok' ? (
                  <>
                    <p className="result">∫ f(x) dx ≈ {formatNumber(result.value, 6, areaScale)} (approximate)</p>
                    {result.asymptotes.length > 0 && (
                      <p className="notice">
                        f(x) has an asymptote at x ≈ {result.asymptotes.map(at => formatNumber(at, 4)).join(', ')},
                        but the area is still finite.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="notice">{integralProblem(result)}</p>
                ))}
                {riemann && (riemann.sum === null ? (
                  <p className="notice">No Riemann sum: f(x) has no finite value at one of the sample points.</p>
                ) : (
                  <p className="result">
                    Riemann sum ≈ {formatNumber(riemann.sum, 6, riemann.rectangles.reduce(
                      (total, { width, height }) => total + Math.abs(width * height), 0))}
                  </p>
                ))}
              </section>

              <section className="panel-section" style={STACK}>
                <div className="segmented">
                  <button type="button" aria-pressed={showRiemann} onClick={() => setShowRiemann(!showRiemann)}>
                    Show Riemann sum
                  </button>
                </div>
                {showRiemann && (
                  <>
                    <div className="field">
                      <label htmlFor="count">Rectangles</label>
                      <input
                        id="count"
                        type="number"
                        min="1"
                        max={MAX_RECTANGLES}
                        value={countText}
                        aria-invalid={!isCountValid}
                        aria-describedby={isCountValid ? undefined : 'count-error'}
                        onChange={event => setCountText(event.target.value)}
                      />
                    </div>
                    {!isCountValid && (
                      <p className="field-error" id="count-error">
                        Use a whole number from 1 to {MAX_RECTANGLES}.
                      </p>
                    )}
                    <div className="field">
                      <label htmlFor="rule">Rule</label>
                      <select id="rule" value={rule} onChange={event => setRule(event.target.value)}>
                        <option value="left">Left</option>
                        <option value="midpoint">Midpoint</option>
                        <option value="right">Right</option>
                      </select>
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </main>
  )
}
