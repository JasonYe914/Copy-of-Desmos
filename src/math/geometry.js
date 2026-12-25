import { formatNumber } from '../shared/equations.js'

// Shapes are plain objects in maths units, with angles in radians measured anticlockwise.
const TURN = 2 * Math.PI
const TINY = 1e-9
const ROTATE_HANDLE_PIXELS = 32
const OUTLINE_STEPS = 180

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y }
}

function subtract(a, b) {
  return { x: a.x - b.x, y: a.y - b.y }
}

function times(vector, factor) {
  return { x: vector.x * factor, y: vector.y * factor }
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y
}

function cross(a, b) {
  return a.x * b.y - a.y * b.x
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function angleOf(from, to) {
  return Math.atan2(to.y - from.y, to.x - from.x)
}

function positiveAngle(angle) {
  return ((angle % TURN) + TURN) % TURN
}

function direction(angle) {
  return { x: Math.cos(angle), y: Math.sin(angle) }
}

function onCircle(center, radius, angle) {
  return add(center, times(direction(angle), radius))
}

function average(points) {
  return times(points.reduce(add), 1 / points.length)
}

export function snapPoint(point, step) {
  return { x: Math.round(point.x / step) * step, y: Math.round(point.y / step) * step }
}

function polygon(name, points) {
  return { type: 'polygon', name, points }
}

function regularPoints(center, first, sides) {
  const radius = distance(center, first)
  const start = angleOf(center, first)
  return Array.from({ length: sides }, (_, i) => onCircle(center, radius, start + (i * TURN) / sides))
}

function boxCorners(from, to) {
  const left = Math.min(from.x, to.x)
  const right = Math.max(from.x, to.x)
  const bottom = Math.min(from.y, to.y)
  const top = Math.max(from.y, to.y)
  return { left, right, bottom, top, width: right - left, height: top - bottom }
}

// Returns the shape a tool draws between two points, or null if it would have no size.
export function createShape(tool, from, to, options = {}) {
  const box = boxCorners(from, to)
  const length = distance(from, to)
  const flat = box.width < TINY || box.height < TINY

  if (tool === 'point') return { type: 'point', x: to.x, y: to.y }
  if (tool === 'freehand') {
    return options.points.length > 1 ? { type: 'freehand', points: options.points } : null
  }
  if (tool === 'polygon') {
    return options.points.length > 2 ? polygon('polygon', options.points) : null
  }
  if (tool === 'square') {
    const side = Math.max(box.width, box.height)
    if (side < TINY) return null
    const corner = {
      x: from.x + (to.x < from.x ? -side : side),
      y: from.y + (to.y < from.y ? -side : side),
    }
    return { ...createShape('rectangle', from, corner), name: 'square' }
  }
  if (tool === 'rectangle') {
    if (flat) return null
    const { left, right, bottom, top } = box
    return polygon('rectangle', [
      { x: left, y: bottom }, { x: right, y: bottom }, { x: right, y: top }, { x: left, y: top },
    ])
  }
  if (tool === 'triangle') {
    if (flat) return null
    const { left, right, bottom, top } = box
    return polygon('triangle', [
      { x: left, y: bottom }, { x: right, y: bottom }, { x: (left + right) / 2, y: top },
    ])
  }
  if (tool === 'ellipse') {
    if (flat) return null
    return {
      type: 'ellipse', center: average([from, to]),
      radiusX: box.width / 2, radiusY: box.height / 2, rotation: 0,
    }
  }
  if (length < TINY) return null
  if (tool === 'segment' || tool === 'line') return { type: tool, points: [from, to] }
  if (tool === 'regular') return polygon('regular', regularPoints(from, to, options.sides))
  if (tool === 'circle') return { type: 'circle', center: from, radius: length }
  return { type: 'arc', center: from, radius: length, start: angleOf(from, to), sweep: Math.PI / 2 }
}

// The ready-made shape for a plain click. `unit` is one grid square.
export function defaultShape(tool, at, unit, options) {
  const around = (halfWidth, halfHeight) => createShape(
    tool,
    { x: at.x - halfWidth * unit, y: at.y - halfHeight * unit },
    { x: at.x + halfWidth * unit, y: at.y + halfHeight * unit },
    options
  )
  if (tool === 'point') return createShape(tool, at, at)
  if (tool === 'square') return around(1, 1)
  if (tool === 'triangle' || tool === 'rectangle' || tool === 'ellipse') return around(2, 1)
  const towards = tool === 'regular' ? { x: at.x, y: at.y + 2 * unit } : { x: at.x + 2 * unit, y: at.y }
  return createShape(tool, at, towards, options)
}

export function getCenter(shape) {
  if (shape.type === 'point') return { x: shape.x, y: shape.y }
  return shape.center ?? average(shape.points)
}

// The point that snapping keeps on the grid while a shape is moved.
export function getAnchor(shape) {
  return shape.points ? shape.points[0] : getCenter(shape)
}

export function moveShape(shape, offset) {
  if (shape.type === 'point') return { ...shape, ...add(shape, offset) }
  if (shape.center) return { ...shape, center: add(shape.center, offset) }
  return { ...shape, points: shape.points.map(point => add(point, offset)) }
}

export function rotateShape(shape, angle) {
  if (shape.type === 'ellipse') return { ...shape, rotation: positiveAngle(shape.rotation + angle) }
  if (shape.type === 'arc') return { ...shape, start: positiveAngle(shape.start + angle) }
  if (!shape.points) return shape

  const center = getCenter(shape)
  const turn = direction(angle)
  const points = shape.points.map(point => {
    const { x, y } = subtract(point, center)
    return add(center, { x: x * turn.x - y * turn.y, y: x * turn.y + y * turn.x })
  })
  return { ...shape, points }
}

export function scaleShape(shape, factor) {
  if (shape.type === 'point') return shape
  if (shape.type === 'ellipse') {
    return { ...shape, radiusX: shape.radiusX * factor, radiusY: shape.radiusY * factor }
  }
  if (shape.center) return { ...shape, radius: shape.radius * factor }
  const center = getCenter(shape)
  return {
    ...shape,
    points: shape.points.map(point => add(center, times(subtract(point, center), factor))),
  }
}

function ellipsePoint({ center, radiusX, radiusY, rotation }, angle) {
  const along = times(direction(rotation), radiusX * Math.cos(angle))
  const across = times(direction(rotation + Math.PI / 2), radiusY * Math.sin(angle))
  return add(center, add(along, across))
}

// The shape as a chain of points, for hit testing and placing the rotate handle.
function getOutline(shape) {
  const sample = at => Array.from({ length: OUTLINE_STEPS + 1 }, (_, i) => at(i / OUTLINE_STEPS))
  if (shape.type === 'point') return [shape]
  if (shape.type === 'circle') return sample(t => onCircle(shape.center, shape.radius, t * TURN))
  if (shape.type === 'ellipse') return sample(t => ellipsePoint(shape, t * TURN))
  if (shape.type === 'arc') {
    return sample(t => onCircle(shape.center, shape.radius, shape.start + t * shape.sweep))
  }
  return shape.type === 'polygon' ? [...shape.points, shape.points[0]] : shape.points
}

function farthestFrom(center, points) {
  return points.reduce((best, point) => (distance(center, point) > distance(center, best) ? point : best))
}

function isCornered(shape) {
  return shape.name === 'rectangle' || shape.name === 'square'
}

function shapeHandles(shape) {
  if (shape.type === 'circle') {
    return [{ id: 'radius', ...onCircle(shape.center, shape.radius, 0) }]
  }
  if (shape.type === 'ellipse') {
    return [
      { id: 'radiusX', ...ellipsePoint(shape, 0) },
      { id: 'radiusY', ...ellipsePoint(shape, Math.PI / 2) },
    ]
  }
  if (shape.type === 'arc') {
    const at = part => onCircle(shape.center, shape.radius, shape.start + part * shape.sweep)
    return [{ id: 'start', ...at(0) }, { id: 'radius', ...at(0.5) }, { id: 'end', ...at(1) }]
  }
  if (shape.name === 'regular') return [{ id: 'scale', ...shape.points[0] }]
  if (shape.type === 'freehand') {
    return [{ id: 'scale', ...farthestFrom(getCenter(shape), shape.points) }]
  }
  const kind = isCornered(shape) ? 'corner' : 'vertex'
  return shape.points.map((point, i) => ({ id: `${kind}-${i}`, ...point }))
}

export function getHandles(shape, unitsPerPixel) {
  if (shape.type === 'point') return []
  const handles = shapeHandles(shape)
  if (shape.type === 'circle') return handles

  const top = Math.max(...getOutline(shape).map(point => point.y))
  const rotate = { id: 'rotate', x: getCenter(shape).x, y: top + ROTATE_HANDLE_PIXELS * unitsPerPixel }
  return [...handles, rotate]
}

// Resizes in the rectangle's own rotated frame, keeping the opposite corner still.
function moveCorner(shape, index, point) {
  const [first, second] = shape.points
  const across = times(subtract(second, first), 1 / distance(first, second))
  const up = { x: -across.y, y: across.x }
  const fixed = shape.points[(index + 2) % 4]
  const offset = subtract(point, fixed)
  let width = dot(offset, across)
  let height = dot(offset, up)

  if (shape.name === 'square') {
    const side = Math.max(Math.abs(width), Math.abs(height))
    const outwards = subtract(shape.points[index], fixed)
    width = side * Math.sign(width || dot(outwards, across))
    height = side * Math.sign(height || dot(outwards, up))
  }
  if (Math.abs(width) < TINY || Math.abs(height) < TINY) return shape

  const center = add(fixed, add(times(across, width / 2), times(up, height / 2)))
  const corner = (right, top) => add(center, add(
    times(across, right * Math.abs(width) / 2),
    times(up, top * Math.abs(height) / 2)
  ))
  return { ...shape, points: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] }
}

// Pass the shape as it was when the drag began, not the result of the previous move.
export function moveHandle(shape, handleId, point) {
  const center = getCenter(shape)
  const reach = distance(center, point)

  if (handleId === 'rotate') {
    return reach < TINY ? shape : rotateShape(shape, angleOf(center, point) - Math.PI / 2)
  }
  if (handleId === 'radius') return reach < TINY ? shape : { ...shape, radius: reach }
  if (handleId === 'radiusX' || handleId === 'radiusY') {
    const turn = handleId === 'radiusX' ? shape.rotation : shape.rotation + Math.PI / 2
    const radius = Math.abs(dot(subtract(point, center), direction(turn)))
    return radius < TINY ? shape : { ...shape, [handleId]: radius }
  }
  if (handleId === 'start' || handleId === 'end') {
    const angle = angleOf(center, point)
    const end = shape.start + shape.sweep
    const sweep = positiveAngle(handleId === 'start' ? end - angle : angle - shape.start)
    if (sweep < TINY) return shape
    return { ...shape, start: handleId === 'start' ? positiveAngle(angle) : shape.start, sweep }
  }
  if (handleId === 'scale') {
    const [handle] = shapeHandles(shape)
    return reach < TINY ? shape : scaleShape(shape, reach / distance(center, handle))
  }

  const [kind, index] = handleId.split('-')
  if (kind === 'corner') return moveCorner(shape, Number(index), point)
  const points = shape.points.map((old, i) => (i === Number(index) ? point : old))
  const other = shape.type === 'polygon' ? null : points[1 - Number(index)]
  return other && distance(other, point) < TINY ? shape : { ...shape, points }
}

function distanceToSegment(point, start, end) {
  const along = subtract(end, start)
  const lengthSquared = dot(along, along)
  const t = lengthSquared === 0 ? 0 : dot(subtract(point, start), along) / lengthSquared
  return distance(point, add(start, times(along, Math.min(Math.max(t, 0), 1))))
}

function isNearChain(point, chain, tolerance) {
  return chain.slice(1).some((end, i) => distanceToSegment(point, chain[i], end) <= tolerance)
}

// Even-odd rule, which also matches how the canvas fills a crossing polygon.
function isInside(point, corners) {
  let inside = false
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length]
    if ((a.y > point.y) === (b.y > point.y)) return
    if (point.x < a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x)) inside = !inside
  })
  return inside
}

export function hitTest(shape, point, tolerance) {
  if (shape.type === 'point') return distance(shape, point) <= tolerance
  if (shape.type === 'line') {
    const [start, end] = shape.points
    const along = subtract(end, start)
    return Math.abs(cross(along, subtract(point, start))) / distance(start, end) <= tolerance
  }
  if (shape.type === 'circle') return distance(shape.center, point) <= shape.radius + tolerance

  const outline = getOutline(shape)
  if (isNearChain(point, outline, tolerance)) return true
  return (shape.type === 'polygon' || shape.type === 'ellipse') && isInside(point, outline)
}

// Includes edges that only touch.
function segmentsMeet(a, b, c, d) {
  const side = (from, to, point) => {
    const value = cross(subtract(to, from), subtract(point, from))
    return Math.abs(value) < TINY ? 0 : Math.sign(value)
  }
  const sides = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)]
  if (sides[0] * sides[1] < 0 && sides[2] * sides[3] < 0) return true
  const touches = [[c, a, b], [d, a, b], [a, c, d], [b, c, d]]
  return touches.some(([point, from, to], i) => sides[i] === 0 && distanceToSegment(point, from, to) < TINY)
}

function edgesCross(points) {
  const count = points.length
  const edge = i => [points[i], points[(i + 1) % count]]
  for (let i = 0; i < count; i++) {
    // Neighbouring edges share a corner, so only the others are compared.
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue
      if (segmentsMeet(...edge(i), ...edge(j))) return true
    }
  }
  return false
}

function signedArea(points) {
  return points.reduce((sum, point, i) => sum + cross(point, points[(i + 1) % points.length]), 0) / 2
}

function interiorAngles(points) {
  const orientation = Math.sign(signedArea(points)) || 1
  return points.map((point, i) => {
    const previous = points[(i + points.length - 1) % points.length]
    const next = points[(i + 1) % points.length]
    return positiveAngle(orientation * (angleOf(point, previous) - angleOf(point, next)))
  })
}

export function vertexName(index) {
  return String.fromCharCode('A'.charCodeAt(0) + index % 26) + (index < 26 ? '' : Math.floor(index / 26))
}

function chainLength(points) {
  return points.slice(1).reduce((sum, point, i) => sum + distance(points[i], point), 0)
}

function degrees(angle) {
  return `${formatNumber((angle * 180) / Math.PI, 4)}°`
}

function coordinates({ x, y }) {
  return `(${formatNumber(x)}, ${formatNumber(y)})`
}

// " + 2" or " − 2" for appending to an expression, and nothing for zero
function signedTerm(value) {
  const text = formatNumber(value)
  if (text === '0') return ''
  return text.startsWith('−') ? ` − ${text.slice(1)}` : ` + ${text}`
}

function squared(name, centre) {
  const shift = signedTerm(-centre)
  return shift ? `(${name}${shift})²` : `${name}²`
}

function isVertical([start, end]) {
  return Math.abs(end.x - start.x) <= TINY * Math.max(1, Math.abs(end.y - start.y))
}

function slopeOf([start, end]) {
  return (end.y - start.y) / (end.x - start.x)
}

function lineEquation(points) {
  const [start] = points
  if (isVertical(points)) return `x = ${formatNumber(start.x)}`

  const slope = slopeOf(points)
  const intercept = start.y - slope * start.x
  const slopeText = formatNumber(slope)
  if (slopeText === '0') return `y = ${formatNumber(intercept)}`
  const coefficient = { 1: '', '−1': '−' }[slopeText] ?? slopeText
  return `y = ${coefficient}x${signedTerm(intercept)}`
}

function ellipseEquation({ center, radiusX, radiusY, rotation }) {
  const quarterTurns = rotation / (Math.PI / 2)
  if (Math.abs(quarterTurns - Math.round(quarterTurns)) > 1e-6) return null
  const [a, b] = Math.round(quarterTurns) % 2 === 0 ? [radiusX, radiusY] : [radiusY, radiusX]
  return `${squared('x', center.x)}/${formatNumber(a * a)} + ${squared('y', center.y)}/${formatNumber(b * b)} = 1`
}

export function ellipsePerimeter(a, b) {
  const h = ((a - b) / (a + b)) ** 2
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)))
}

export function measure(shape) {
  const row = (label, value) => ({ label, value: typeof value === 'number' ? formatNumber(value) : value })

  if (shape.type === 'point') return [row('Position', coordinates(shape))]

  if (shape.type === 'segment' || shape.type === 'line') {
    const rows = [
      row('Slope', isVertical(shape.points) ? 'undefined (vertical)' : slopeOf(shape.points)),
      row('Equation', lineEquation(shape.points)),
    ]
    return shape.type === 'line' ? rows : [row('Length', distance(...shape.points)), ...rows]
  }

  if (shape.type === 'freehand') return [row('Length', chainLength(shape.points))]

  if (shape.type === 'polygon') {
    const { points } = shape
    const sides = points.map((point, i) => {
      const next = (i + 1) % points.length
      return row(`Side ${vertexName(i)}${vertexName(next)}`, distance(point, points[next]))
    })
    const perimeter = row('Perimeter', chainLength(getOutline(shape)))
    if (edgesCross(points)) {
      return [...sides, perimeter, row('Area', 'none, because the edges cross')]
    }
    const angles = interiorAngles(points).map((angle, i) => row(`Angle ${vertexName(i)}`, degrees(angle)))
    return [...sides, ...angles, perimeter, row('Area', Math.abs(signedArea(points)))]
  }

  const { center, radius } = shape
  if (shape.type === 'circle') {
    return [
      row('Centre', coordinates(center)),
      row('Radius', radius),
      row('Circumference', TURN * radius),
      row('Area', Math.PI * radius ** 2),
      row('Equation', `${squared('x', center.x)} + ${squared('y', center.y)} = ${formatNumber(radius ** 2)}`),
    ]
  }

  if (shape.type === 'arc') {
    return [
      row('Centre', coordinates(center)),
      row('Radius', radius),
      row('Angle', degrees(shape.sweep)),
      row('Arc length', radius * shape.sweep),
      row('Sector area', (radius ** 2 * shape.sweep) / 2),
    ]
  }

  const { radiusX, radiusY } = shape
  const equation = ellipseEquation(shape)
  return [
    row('Centre', coordinates(center)),
    row('Radius x', radiusX),
    row('Radius y', radiusY),
    row('Perimeter', `≈ ${formatNumber(ellipsePerimeter(radiusX, radiusY))}`),
    row('Area', Math.PI * radiusX * radiusY),
    ...(equation ? [row('Equation', equation)] : []),
  ]
}

export const emptyHistory = { past: [], present: [], future: [] }

export function historyReducer(history, action) {
  const { past, present, future } = history
  if (action.type === 'commit' && action.present !== present) {
    return { past: [...past, present], present: action.present, future: [] }
  }
  if (action.type === 'undo' && past.length > 0) {
    return { past: past.slice(0, -1), present: past.at(-1), future: [present, ...future] }
  }
  if (action.type === 'redo' && future.length > 0) {
    return { past: [...past, present], present: future[0], future: future.slice(1) }
  }
  return history
}
