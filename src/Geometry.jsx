import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import GraphCanvas from './shared/GraphCanvas.jsx'
import { DEFAULT_VIEW, PLOT_COLORS, getColor } from './shared/plot.js'
import {
  createShape, defaultShape, distance, emptyHistory, getAnchor, getCenter, getHandles,
  historyReducer, hitTest, measure, moveHandle, moveShape, rotateShape, scaleShape, snapPoint,
  vertexName,
} from './math/geometry.js'
import './shared/tools.css'
import './Geometry.css'

const TOOLS = [
  { id: 'select', label: 'Select', hint: 'Drag a shape or handle to edit it, or drag empty space to pan. Arrows move, [ and ] rotate, Delete removes.' },
  { id: 'point', label: 'Point', hint: 'Click to place a point.' },
  { id: 'segment', label: 'Segment', hint: 'Drag, or click the start and then the end.' },
  { id: 'line', label: 'Line', hint: 'Drag, or click two points the line passes through.' },
  { id: 'freehand', label: 'Freehand', hint: 'Drag to sketch. This tool needs a mouse, pen or finger.' },
  { id: 'polygon', label: 'Polygon', hint: 'Click each corner. Finish on the first corner, with Enter or with Finish shape.' },
  { id: 'triangle', label: 'Triangle', hint: 'Drag to draw, or click for a ready-made one.' },
  { id: 'rectangle', label: 'Rectangle', hint: 'Drag from corner to corner, or click for a ready-made one.' },
  { id: 'square', label: 'Square', hint: 'Drag from corner to corner, or click for a ready-made one.' },
  { id: 'regular', label: 'Regular polygon', hint: 'Drag from the centre to a corner, or click for a ready-made one.' },
  { id: 'circle', label: 'Circle', hint: 'Drag from the centre outwards, or click for a ready-made one.' },
  { id: 'ellipse', label: 'Ellipse', hint: 'Drag across its box, or click for a ready-made one.' },
  { id: 'arc', label: 'Arc', hint: 'Drag from the centre to where the arc starts, or click for a ready-made one.' },
]
const COLOR_NAMES = ['Blue', 'Red', 'Teal', 'Purple', 'Brown']
const SIDE_COUNTS = Array.from({ length: 18 }, (_, i) => i + 3)
const DRAG_PIXELS = 6
const HANDLE_PIXELS = { mouse: 12, touch: 22 }
const FREEHAND_SPACING_PIXELS = 3
const TURN_STEP = Math.PI / 12
const GROWTH = 1.25
const ARROWS = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: -1 },
}

function shapeName(shape) {
  const kind = shape.name === 'regular' ? 'Regular polygon' : shape.name ?? shape.type
  // A shape still being drawn has no number yet.
  if (shape.id === null) return `New ${kind.toLowerCase()}`
  return `${kind[0].toUpperCase()}${kind.slice(1)} ${shape.id}`
}

function nextColor(shapes) {
  const used = new Set(shapes.map(shape => shape.color))
  return PLOT_COLORS.curves.find(color => !used.has(color)) ?? getColor(shapes.length)
}

function tracePoints(ctx, plane, points) {
  points.forEach((point, i) => {
    const { x, y } = plane.toPixel(point.x, point.y)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
}

function drawDot(ctx, plane, point, radius) {
  const { x, y } = plane.toPixel(point.x, point.y)
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, 2 * Math.PI)
  ctx.fill()
}

function drawShape(ctx, plane, shape, selected) {
  ctx.save()
  ctx.strokeStyle = shape.color
  ctx.fillStyle = shape.color
  ctx.lineWidth = selected ? 4.5 : 2.5
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  if (shape.type === 'point') {
    drawDot(ctx, plane, shape, selected ? 8 : 5)
    ctx.restore()
    return
  }

  ctx.beginPath()
  if (shape.center) {
    const center = plane.toPixel(shape.center.x, shape.center.y)
    const { scale } = plane.view
    const radiusX = (shape.radiusX ?? shape.radius) * scale
    const radiusY = (shape.radiusY ?? shape.radius) * scale
    // The canvas y axis points down, so maths angles are negated.
    if (shape.type === 'arc') {
      ctx.arc(center.x, center.y, radiusX, -shape.start, -(shape.start + shape.sweep), true)
    } else {
      ctx.ellipse(center.x, center.y, radiusX, radiusY, -(shape.rotation ?? 0), 0, 2 * Math.PI)
    }
  } else if (shape.type === 'line') {
    const [start, end] = shape.points
    const length = distance(start, end)
    const middle = { x: plane.view.centerX, y: plane.view.centerY }
    const reach = distance(start, middle) + (plane.width + plane.height) / plane.view.scale
    const along = amount => ({
      x: start.x + ((end.x - start.x) / length) * amount,
      y: start.y + ((end.y - start.y) / length) * amount,
    })
    tracePoints(ctx, plane, [along(-reach), along(reach)])
  } else {
    tracePoints(ctx, plane, shape.points)
    if (shape.type === 'polygon') ctx.closePath()
  }

  if (shape.type === 'polygon' || shape.type === 'circle' || shape.type === 'ellipse') {
    ctx.globalAlpha = 0.12
    ctx.fill('evenodd')
    ctx.globalAlpha = 1
  }
  ctx.stroke()
  ctx.restore()
}

// Letters that match the side and angle names in the measurements
function drawVertexNames(ctx, plane, shape) {
  const center = plane.toPixel(getCenter(shape).x, getCenter(shape).y)
  ctx.save()
  ctx.font = 'bold 16px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = PLOT_COLORS.axis
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineWidth = 4
  shape.points.forEach((point, i) => {
    const { x, y } = plane.toPixel(point.x, point.y)
    const length = Math.hypot(x - center.x, y - center.y) || 1
    const labelX = x + ((x - center.x) / length) * 18
    const labelY = y + ((y - center.y) / length) * 18
    ctx.strokeText(vertexName(i), labelX, labelY)
    ctx.fillText(vertexName(i), labelX, labelY)
  })
  ctx.restore()
}

function drawHandles(ctx, plane, shape) {
  const handles = getHandles(shape, 1 / plane.view.scale)
  ctx.save()
  ctx.lineWidth = 2
  ctx.strokeStyle = PLOT_COLORS.axis
  ctx.fillStyle = '#FFFFFF'
  for (const handle of handles) {
    const { x, y } = plane.toPixel(handle.x, handle.y)
    ctx.beginPath()
    if (handle.id === 'rotate') {
      ctx.moveTo(x, y + 7)
      ctx.lineTo(x, y + 22)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y, 7, 0, 2 * Math.PI)
    } else {
      ctx.rect(x - 6, y - 6, 12, 12)
    }
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}

function drawPending(ctx, plane, points, hover, color) {
  if (points.length === 0) return
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 2.5
  ctx.setLineDash([6, 5])
  ctx.beginPath()
  tracePoints(ctx, plane, hover ? [...points, hover] : points)
  ctx.stroke()
  points.forEach(point => drawDot(ctx, plane, point, 5))
  ctx.restore()
}

function drawCrosshair(ctx, plane, point) {
  const { x, y } = plane.toPixel(point.x, point.y)
  ctx.save()
  ctx.strokeStyle = PLOT_COLORS.axis
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(x, y, 8, 0, 2 * Math.PI)
  ctx.moveTo(x - 16, y)
  ctx.lineTo(x + 16, y)
  ctx.moveTo(x, y - 16)
  ctx.lineTo(x, y + 16)
  ctx.stroke()
  ctx.restore()
}

export default function Geometry() {
  const [history, dispatch] = useReducer(historyReducer, emptyHistory)
  const [view, setView] = useState(DEFAULT_VIEW)
  const [tool, setTool] = useState('segment')
  const [selectedId, setSelectedId] = useState(null)
  const [snap, setSnap] = useState(true)
  const [sides, setSides] = useState(5)
  // The corners placed so far by clicking
  const [pending, setPending] = useState([])
  const [hover, setHover] = useState(null)
  const [crosshair, setCrosshair] = useState(null)
  // The shape being dragged, before it is committed to the history
  const [draft, setDraft] = useState(null)
  const gestureRef = useRef(null)

  const shapes = history.present
  const selected = shapes.find(shape => shape.id === selectedId)
  const shown = draft && draft.id === selectedId ? draft : selected
  const canTransform = selected !== undefined && selected.type !== 'point'

  function commit(next) {
    dispatch({ type: 'commit', present: next })
  }

  function replaceShape(next) {
    commit(shapes.map(shape => (shape.id === next.id ? next : shape)))
  }

  function addShape(shape) {
    if (!shape) return
    const id = Math.max(0, ...shapes.map(other => other.id)) + 1
    commit([...shapes, { ...shape, id, color: nextColor(shapes) }])
    setSelectedId(id)
    setPending([])
  }

  function deleteSelected() {
    if (!selected) return
    commit(shapes.filter(shape => shape !== selected))
    setSelectedId(null)
  }

  function chooseTool(id) {
    setTool(id)
    setPending([])
    setCrosshair(null)
  }

  function undo() {
    if (pending.length > 0) setPending(pending.slice(0, -1))
    else dispatch({ type: 'undo' })
  }

  function redo() {
    setPending([])
    dispatch({ type: 'redo' })
  }

  function cancel() {
    if (gestureRef.current || pending.length > 0) {
      gestureRef.current = null
      setDraft(null)
      setPending([])
    } else {
      setSelectedId(null)
      setCrosshair(null)
    }
  }

  function finishPolygon() {
    addShape(createShape('polygon', pending[0], pending[0], { points: pending }))
  }

  // A click, or Enter at the keyboard crosshair, with a drawing tool
  function placeAt(point, plane, tolerance) {
    if (tool === 'freehand') return
    if (tool === 'segment' || tool === 'line') {
      if (pending.length === 0) setPending([point])
      else addShape(createShape(tool, pending[0], point))
    } else if (tool === 'polygon') {
      if (pending.length > 2 && distance(point, pending[0]) <= tolerance) finishPolygon()
      else if (!pending.some(corner => distance(corner, point) < plane.minorStep / 2)) {
        setPending([...pending, point])
      }
    } else {
      addShape(defaultShape(tool, point, plane.gridStep, { sides }))
    }
  }

  function snapped(point, plane) {
    return snap ? snapPoint(point, plane.minorStep) : point
  }

  function handleAt(point, tolerance, plane) {
    if (!selected) return undefined
    return getHandles(selected, 1 / plane.view.scale)
      .find(handle => distance(handle, point) <= tolerance)
  }

  function handlePointerDown(point, event, plane) {
    const reach = event.pointerType === 'touch' ? HANDLE_PIXELS.touch : HANDLE_PIXELS.mouse
    const tolerance = reach / plane.view.scale
    const pixel = { x: event.clientX, y: event.clientY }
    setCrosshair(null)

    if (tool !== 'select') {
      const start = tool === 'freehand' ? point : snapped(point, plane)
      gestureRef.current = { kind: 'draw', start, pixel, tolerance, points: [start], moved: false }
      return true
    }

    const handle = handleAt(point, tolerance, plane)
    const shape = handle ? selected : shapes.findLast(other => hitTest(other, point, tolerance))
    if (!shape) return false
    setSelectedId(shape.id)
    gestureRef.current = { kind: 'edit', original: shape, handleId: handle?.id, start: point, pixel, moved: false }
    return true
  }

  function editedShape({ original, handleId, start }, point, plane) {
    if (handleId) {
      return moveHandle(original, handleId, handleId === 'rotate' ? point : snapped(point, plane))
    }
    const anchor = getAnchor(original)
    const target = snapped(
      { x: anchor.x + point.x - start.x, y: anchor.y + point.y - start.y },
      plane
    )
    return moveShape(original, { x: target.x - anchor.x, y: target.y - anchor.y })
  }

  function handlePointerMove(point, event, plane) {
    const gesture = gestureRef.current
    if (!gesture) {
      if (event.buttons === 0 && pending.length > 0) setHover(snapped(point, plane))
      return
    }
    const travelled = distance(gesture.pixel, { x: event.clientX, y: event.clientY })
    gesture.moved ||= travelled > DRAG_PIXELS
    if (!gesture.moved) return

    if (gesture.kind === 'edit') {
      gesture.result = editedShape(gesture, point, plane)
    } else if (tool === 'freehand') {
      const last = gesture.points.at(-1)
      if (distance(last, point) * plane.view.scale >= FREEHAND_SPACING_PIXELS) {
        gesture.points = [...gesture.points, point]
      }
      gesture.result = createShape(tool, gesture.start, point, { points: gesture.points })
    } else if (tool === 'polygon') {
      setHover(snapped(point, plane))
      return
    } else if (tool === 'point') {
      return
    } else {
      const from = pending[0] ?? gesture.start
      gesture.result = createShape(tool, from, snapped(point, plane), { sides })
    }
    setDraft(gesture.result && { id: null, color: nextColor(shapes), ...gesture.result })
  }

  function handlePointerUp(point, event, plane) {
    const gesture = gestureRef.current
    if (!gesture) return
    gestureRef.current = null
    setDraft(null)

    if (gesture.kind === 'edit') {
      if (gesture.result && gesture.result !== gesture.original) replaceShape(gesture.result)
    } else if (gesture.moved && tool !== 'point' && tool !== 'polygon') {
      addShape(gesture.result)
    } else {
      placeAt(snapped(point, plane), plane, gesture.tolerance)
    }
  }

  function handlePointerCancel() {
    gestureRef.current = null
    setDraft(null)
  }

  function moveCrosshair(arrow, step, plane) {
    const from = crosshair ?? snapPoint({ x: view.centerX, y: view.centerY }, plane.minorStep)
    const next = { x: from.x + arrow.x * step, y: from.y + arrow.y * step }
    const { xMin, xMax, yMin, yMax } = plane.bounds
    if (next.x < xMin || next.x > xMax || next.y < yMin || next.y > yMax) {
      setView({ ...view, centerX: next.x, centerY: next.y })
    }
    setCrosshair(next)
    setHover(next)
  }

  function handleCanvasKey(event, plane) {
    if (event.ctrlKey || event.metaKey || event.altKey) return false
    const arrow = ARROWS[event.key]
    const step = event.shiftKey ? plane.gridStep : plane.minorStep

    if (tool === 'select') {
      if (!arrow || !selected) return false
      replaceShape(moveShape(selected, { x: arrow.x * step, y: arrow.y * step }))
    } else if (tool === 'freehand') {
      return false
    } else if (arrow) {
      moveCrosshair(arrow, step, plane)
    } else if (event.key === 'Enter') {
      const near = point => distance(point, crosshair) < plane.minorStep / 2
      // Enter a second time on the same spot, or back on the first corner, closes the polygon.
      const closes = tool === 'polygon' && pending.length > 2 &&
        (!crosshair || near(pending[0]) || near(pending.at(-1)))
      if (closes) {
        finishPolygon()
      } else {
        const at = crosshair ?? snapPoint({ x: view.centerX, y: view.centerY }, plane.minorStep)
        setCrosshair(at)
        placeAt(at, plane, plane.minorStep / 2)
      }
    } else {
      return false
    }
    event.preventDefault()
    return true
  }

  function transform(change) {
    if (canTransform) replaceShape(change(selected))
  }

  const rotateBy = angle => transform(shape => rotateShape(shape, angle))

  // Shortcuts work wherever focus is on the page, so this listens on the window.
  useEffect(() => {
    function handleShortcut(event) {
      if (event.target.closest?.('input:not([type="checkbox"]), select, textarea')) return
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
        if (key === 'y' || event.shiftKey) redo()
        else undo()
      } else if (event.ctrlKey || event.metaKey || event.altKey) {
        return
      } else if (event.key === 'Backspace' && pending.length > 0) {
        undo()
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        deleteSelected()
      } else if (event.key === 'Escape') {
        cancel()
      } else if (event.key === '[' || event.key === ']') {
        rotateBy(event.key === '[' ? TURN_STEP : -TURN_STEP)
      } else {
        return
      }
      event.preventDefault()
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  })

  const draw = useCallback((ctx, plane) => {
    shapes.forEach(shape => {
      const current = draft && draft.id === shape.id ? draft : shape
      drawShape(ctx, plane, current, shape.id === selectedId)
    })
    if (draft && draft.id === null) drawShape(ctx, plane, draft, false)
    if (shown?.type === 'polygon') drawVertexNames(ctx, plane, shown)
    if (shown && tool === 'select') drawHandles(ctx, plane, shown)
    drawPending(ctx, plane, pending, hover, nextColor(shapes))
    if (crosshair && tool !== 'select') drawCrosshair(ctx, plane, crosshair)
  }, [shapes, draft, selectedId, shown, tool, pending, hover, crosshair])

  return (
    <main className="container">
      <GraphCanvas
        view={view}
        onViewChange={setView}
        draw={draw}
        label="Geometry drawing area. With a drawing tool, arrows move a crosshair and Enter places. With select, arrows move the shape. Plus and minus zoom."
        cursor={tool === 'select' ? 'default' : 'crosshair'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleCanvasKey}
      >
        {tool === 'polygon' && pending.length > 2 && (
          <button type="button" className="finish-shape" onClick={finishPolygon}>Finish shape</button>
        )}
      </GraphCanvas>

      <aside className="equations-sidebar geometry-sidebar">
        <h2>Geometry</h2>
        <div className="panel-body">
          <section className="panel-section">
            <div className="tool-grid" role="group" aria-label="Tool">
              {TOOLS.map(({ id, label }) => (
                <button key={id} type="button" aria-pressed={tool === id} onClick={() => chooseTool(id)}>
                  {label}
                </button>
              ))}
            </div>
            <p className="equations-hint" aria-live="polite">{TOOLS.find(({ id }) => id === tool).hint}</p>
            {tool === 'regular' && (
              <label className="field">
                Sides
                <select value={sides} onChange={event => setSides(Number(event.target.value))}>
                  {SIDE_COUNTS.map(count => <option key={count}>{count}</option>)}
                </select>
              </label>
            )}
            <label className="snap-toggle">
              <input type="checkbox" checked={snap} onChange={event => setSnap(event.target.checked)} />
              Snap to grid
            </label>
          </section>

          <section className="panel-section">
            <div className="action-grid" role="group" aria-label="Edit">
              <button type="button" disabled={!canTransform} onClick={() => transform(shape => scaleShape(shape, GROWTH))}>Bigger</button>
              <button type="button" disabled={!canTransform} onClick={() => transform(shape => scaleShape(shape, 1 / GROWTH))}>Smaller</button>
              <button type="button" disabled={!canTransform} onClick={() => rotateBy(TURN_STEP)}>Rotate left</button>
              <button type="button" disabled={!canTransform} onClick={() => rotateBy(-TURN_STEP)}>Rotate right</button>
              <button type="button" disabled={!selected} onClick={deleteSelected}>Delete</button>
              <button type="button" disabled={history.past.length === 0 && pending.length === 0} onClick={undo}>Undo</button>
              <button type="button" disabled={history.future.length === 0} onClick={redo}>Redo</button>
            </div>
          </section>

          {shown && (
            <section className="panel-section" aria-label="Measurements">
              <h3>{shapeName(shown)}</h3>
              <div className="color-row" role="group" aria-label="Colour">
                {PLOT_COLORS.curves.map((color, i) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={COLOR_NAMES[i]}
                    aria-pressed={shown.color === color}
                    style={{ background: color }}
                    onClick={() => shown.color !== color && replaceShape({ ...selected, color })}
                  />
                ))}
              </div>
              <dl className="measurements">
                {measure(shown).map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {shapes.length > 0 && (
            <section className="panel-section">
              <h3>Shapes</h3>
              <ul className="shape-list">
                {shapes.map(shape => (
                  <li key={shape.id}>
                    <button type="button" aria-pressed={shape.id === selectedId} onClick={() => setSelectedId(shape.id)}>
                      <span className="swatch" style={{ background: shape.color }} />
                      {shapeName(shape)}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </aside>
    </main>
  )
}
