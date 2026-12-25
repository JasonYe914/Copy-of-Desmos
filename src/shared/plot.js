import { sampleCurve, traceImplicit } from './curves.js'

// The canvas can't read CSS variables, so the plot colours are repeated here.
export const PLOT_COLORS = {
  minorGrid: '#E6F2F7',
  unitGrid: '#A9CBDA',
  axis: '#0B2447',
  label: '#4A6078',
  curves: ['#0A4BA8', '#C43E18', '#0B7F73', '#8A3FB5', '#A66300']
}

export function getColor(index) {
  return PLOT_COLORS.curves[index % PLOT_COLORS.curves.length]
}

// scale is in pixels per unit.
export const DEFAULT_VIEW = { centerX: 0, centerY: 0, scale: 50 }
const SCALE_LIMITS = { min: 0.01, max: 100000 }
const PIXEL_LIMIT = 1e6

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

export function niceStep(minimum) {
  const power = 10 ** Math.floor(Math.log10(minimum))
  // The tolerance stops float noise from skipping a step that equals the minimum.
  return [1, 2, 5, 10].map(multiple => multiple * power).find(step => step >= minimum * (1 - 1e-9))
}

export function formatTick(value, step) {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)))
  const text = value.toFixed(decimals)
  return Number(text) === 0 ? '0' : text.replace('-', '−')
}

export function createPlane(view, size) {
  const { centerX, centerY, scale } = view
  const { width, height } = size
  const gridStep = niceStep(50 / scale)
  const leadingDigit = Math.round(gridStep / 10 ** Math.floor(Math.log10(gridStep)))
  const toPixel = (x, y) => ({
    x: width / 2 + (x - centerX) * scale,
    y: height / 2 - (y - centerY) * scale,
  })
  const toMath = (px, py) => ({
    x: centerX + (px - width / 2) / scale,
    y: centerY - (py - height / 2) / scale,
  })
  const bottomLeft = toMath(0, height)
  const topRight = toMath(width, 0)
  return {
    width,
    height,
    view,
    bounds: { xMin: bottomLeft.x, xMax: topRight.x, yMin: bottomLeft.y, yMax: topRight.y },
    gridStep,
    minorStep: gridStep / (leadingDigit === 2 ? 4 : 5),
    toPixel,
    toMath,
  }
}

export function zoomView(view, factor, anchor) {
  const scale = clamp(view.scale * factor, SCALE_LIMITS.min, SCALE_LIMITS.max)
  const ratio = view.scale / scale
  return {
    centerX: anchor.x + (view.centerX - anchor.x) * ratio,
    centerY: anchor.y + (view.centerY - anchor.y) * ratio,
    scale,
  }
}

function drawLine(ctx, fromX, fromY, toX, toY) {
  ctx.beginPath()
  ctx.moveTo(fromX, fromY)
  ctx.lineTo(toX, toY)
  ctx.stroke()
}

// The multiples of step that lie between min and max
function multiples(min, max, step) {
  const first = Math.ceil(min / step)
  const count = Math.max(0, Math.floor(max / step) - first + 1)
  return Array.from({ length: count }, (_, i) => (first + i) * step)
}

export function drawGrid(ctx, plane, fontFamily) {
  const { width, height, bounds, gridStep, minorStep, toPixel } = plane
  // 1px lines stay sharp when centred on a half pixel
  const sharpen = position => Math.round(position) + 0.5

  ctx.lineWidth = 1
  for (const [spacing, color] of [[minorStep, PLOT_COLORS.minorGrid], [gridStep, PLOT_COLORS.unitGrid]]) {
    ctx.strokeStyle = color
    for (const x of multiples(bounds.xMin, bounds.xMax, spacing)) {
      const px = sharpen(toPixel(x, 0).x)
      drawLine(ctx, px, 0, px, height)
    }
    for (const y of multiples(bounds.yMin, bounds.yMax, spacing)) {
      const py = sharpen(toPixel(0, y).y)
      drawLine(ctx, 0, py, width, py)
    }
  }

  const origin = toPixel(0, 0)
  ctx.strokeStyle = PLOT_COLORS.axis
  ctx.lineWidth = 2
  drawLine(ctx, 0, origin.y, width, origin.y)
  drawLine(ctx, origin.x, 0, origin.x, height)

  const labelSize = 13
  const labelGap = 5
  ctx.font = `${labelSize}px ${fontFamily}`
  ctx.fillStyle = PLOT_COLORS.label

  // Labels stay at the edge of the panel when their axis is off screen.
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  const xLabelTop = clamp(origin.y + labelGap, labelGap, height - labelSize - labelGap)
  // Long labels, far from the origin, are only written on every few lines so that they don't collide.
  const xValues = multiples(bounds.xMin, bounds.xMax, gridStep)
  const widest = Math.max(0, ...xValues.map(value => ctx.measureText(formatTick(value, gridStep)).width))
  const every = Math.max(1, Math.ceil((widest + 8) / (gridStep * plane.view.scale)))
  for (const value of xValues.filter(value => Math.round(value / gridStep) % every === 0)) {
    const text = formatTick(value, gridStep)
    const { x } = toPixel(value, 0)
    const halfWidth = ctx.measureText(text).width / 2
    if (text === '0' || x - halfWidth < 0 || x + halfWidth > width) continue
    ctx.fillText(text, x, xLabelTop)
  }

  ctx.textAlign = 'right'
  ctx.fillText('0', origin.x - labelGap, origin.y + labelGap)

  ctx.textBaseline = 'middle'
  for (const value of multiples(bounds.yMin, bounds.yMax, gridStep)) {
    const text = formatTick(value, gridStep)
    const { y } = toPixel(0, value)
    if (text === '0' || y - labelSize / 2 < 0 || y + labelSize / 2 > height) continue
    const textWidth = ctx.measureText(text).width
    ctx.fillText(text, clamp(origin.x - labelGap, textWidth + labelGap, width - labelGap), y)
  }
}

// Returns whether any of the curve lies within the plane.
export function drawEquation(ctx, plane, equation, color, { lineWidth = 3, dash = [] } = {}) {
  const { kind, evaluate } = equation
  if (kind !== 'y' && kind !== 'x' && kind !== 'implicit') return false

  const { width, height, bounds, view } = plane
  const pixel = (x, y) => {
    const point = plane.toPixel(x, y)
    return [clamp(point.x, -PIXEL_LIMIT, PIXEL_LIMIT), clamp(point.y, -PIXEL_LIMIT, PIXEL_LIMIT)]
  }
  // Only changes of more than a few pixels are checked for being a jump.
  const minJump = 3 / view.scale

  let lines
  if (kind === 'y') {
    lines = sampleCurve(evaluate, bounds.xMin, bounds.xMax, Math.ceil(width), minJump)
      .map(segment => segment.map(([x, y]) => pixel(x, y)))
  } else if (kind === 'x') {
    lines = sampleCurve(evaluate, bounds.yMin, bounds.yMax, Math.ceil(height), minJump)
      .map(segment => segment.map(([y, x]) => pixel(x, y)))
  } else {
    lines = traceImplicit(evaluate, bounds, Math.ceil(width / 6), Math.ceil(height / 6))
      .map(([x0, y0, x1, y1]) => [pixel(x0, y0), pixel(x1, y1)])
  }

  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = lineWidth
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.setLineDash(dash)
  ctx.beginPath()
  for (const [start, ...rest] of lines) {
    ctx.moveTo(...start)
    rest.forEach(point => ctx.lineTo(...point))
  }
  ctx.stroke()
  ctx.restore()

  const reaches = (from, to, length) => Math.max(from, to) >= 0 && Math.min(from, to) <= length
  return lines.some(line => line.slice(1).some(([x, y], i) =>
    reaches(line[i][0], x, width) && reaches(line[i][1], y, height)))
}

export function createEquation(text, existing) {
  const id = Math.max(-1, ...existing.map(equation => equation.id)) + 1
  const used = new Set(existing.map(equation => equation.color))
  const color = PLOT_COLORS.curves.find(candidate => !used.has(candidate)) ?? getColor(id)
  return { id, text, color }
}

export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
