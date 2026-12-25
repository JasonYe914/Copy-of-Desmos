import { describe, expect, it } from 'vitest'
import { findCrossing, sampleCurve, traceImplicit } from './curves.js'
import { parseEquation } from './equations.js'
import { DEFAULT_VIEW, createEquation, createPlane, drawEquation, formatTick, niceStep, zoomView } from './plot.js'

// The same sampling as a 500px wide graph at the default scale
function sample(text, start = -5, end = 5) {
  return sampleCurve(parseEquation(text).evaluate, start, end, 500, 0.06)
}

function spans(segments) {
  return segments.map(segment => [segment[0][0], segment.at(-1)[0]])
}

const bounds = { xMin: -8, xMax: 8, yMin: -6, yMax: 6 }

describe('sampleCurve', () => {
  it('splits tan at every asymptote', () => {
    const asymptotes = [-3, -1, 1, 3].map(multiple => (multiple * Math.PI) / 2)
    const segments = sample('tan(x)')
    expect(segments).toHaveLength(5)
    for (const [first, last] of spans(segments)) {
      expect(asymptotes.some(x => first < x && x < last)).toBe(false)
    }
    // Each branch runs far off the screen
    expect(segments[0].at(-1)[1]).toBeGreaterThan(1000)
    expect(segments[1][0][1]).toBeLessThan(-1000)
  })

  it('splits 1/x but runs 1/x^2 off the top on both sides', () => {
    for (const text of ['1/x', '1/x^2']) {
      const segments = sample(text)
      expect(segments, text).toHaveLength(2)
      expect(Math.abs(segments[0].at(-1)[1])).toBeGreaterThan(1000)
      expect(segments[1][0][1]).toBeGreaterThan(1000)
    }
  })

  it('leaves the steps of floor unjoined, even when a sample misses the integer', () => {
    const segments = sample('floor(x)', -2.503, 2.497)
    expect(segments).toHaveLength(6)
    for (const segment of segments) {
      expect(new Set(segment.map(([, y]) => y)).size).toBe(1)
    }
  })

  it('keeps a steep continuous curve whole', () => {
    expect(sample('1000x^3')).toHaveLength(1)
    expect(sample('x^(1/3)', -5.003, 4.997)).toHaveLength(1)
  })

  it('reaches the edge of the domain', () => {
    expect(sample('sqrt(x)', -5.003, 4.997)[0][0][1]).toBeLessThan(1e-6)
    expect(sample('ln(x)', -5.003, 4.997)[0][0][1]).toBeLessThan(-30)
    expect(sample('sqrt(-x)', -5.003, 4.997)[0].at(-1)[1]).toBeLessThan(1e-6)
  })
})

describe('findCrossing', () => {
  it('finds zeros and rejects poles and jumps', () => {
    const along = f => findCrossing(f, f(0), f(1))
    expect(along(t => t - 0.3)).toBeCloseTo(0.3, 8)
    expect(along(t => t)).toBeCloseTo(0, 8)
    expect(along(t => 1 / (t - 0.3))).toBeNull()
    expect(along(t => (t < 0.3 ? -1 : 1))).toBeNull()
  })
})

describe('traceImplicit', () => {
  const trace = text => traceImplicit(parseEquation(text).evaluate, bounds, 133, 100)

  it('puts every point of a circle at the right radius', () => {
    const segments = trace('x^2+y^2=9')
    expect(segments.length).toBeGreaterThan(50)
    for (const [x0, y0, x1, y1] of segments) {
      expect(Math.abs(Math.hypot(x0, y0) - 3)).toBeLessThan(1e-6)
      expect(Math.abs(Math.hypot(x1, y1) - 3)).toBeLessThan(1e-6)
    }
  })

  it('draws nothing along a pole', () => {
    const segments = trace('tan(x)*y=1')
    expect(segments.length).toBeGreaterThan(0)
    for (const [x0, y0, x1, y1] of segments) {
      expect(Math.abs(Math.tan(x0) * y0 - 1)).toBeLessThan(1e-4)
      expect(Math.abs(Math.tan(x1) * y1 - 1)).toBeLessThan(1e-4)
    }
  })

  it('draws the diamond |x|+|y|=3', () => {
    for (const [x0, y0] of trace('|x|+|y|=3')) expect(Math.abs(x0) + Math.abs(y0)).toBeCloseTo(3, 6)
  })
})

describe('plane', () => {
  it('picks steps of 1, 2 or 5', () => {
    expect([1, 1.2, 3, 7, 0.03, 0.0005, 400].map(niceStep)).toEqual([1, 2, 5, 10, 0.05, 0.0005, 500])
    expect(formatTick(-0.30000000000000004, 0.1)).toBe('−0.3')
    expect(formatTick(0, 0.5)).toBe('0')
  })

  it('has unit grid lines and five minor divisions at the default view', () => {
    const plane = createPlane(DEFAULT_VIEW, { width: 800, height: 600 })
    expect(plane.gridStep).toBe(1)
    expect(plane.minorStep).toBe(0.2)
    expect(plane.bounds).toEqual(bounds)
    expect(plane.toMath(plane.toPixel(2, 3).x, plane.toPixel(2, 3).y)).toEqual({ x: 2, y: 3 })
  })

  it('zooms about the anchor and limits the scale', () => {
    const view = zoomView(DEFAULT_VIEW, 2, { x: 4, y: 2 })
    expect(view).toEqual({ centerX: 2, centerY: 1, scale: 100 })
    expect(zoomView(DEFAULT_VIEW, 1e9, { x: 0, y: 0 }).scale).toBe(100000)
  })

  it('gives each new equation an unused colour', () => {
    const first = createEquation('', [])
    const second = createEquation('', [first])
    const third = createEquation('', [second])
    expect([first.id, second.id, third.id]).toEqual([0, 1, 2])
    expect(third.color).toBe(first.color)
  })
})

describe('nothing to draw', () => {
  const ctx = new Proxy({}, { get: () => () => {} })
  const plane = createPlane(DEFAULT_VIEW, { width: 600, height: 400 })
  const isDrawn = text => drawEquation(ctx, plane, parseEquation(text), 'black')

  it('is reported for equations with no curve in view', () => {
    for (const text of ['(x-y)^2=0', '|x-y|=0', 'y^2=0', '(x^2+y^2-4)^2=0', 'y=100', 'sqrt(-1-x^2)']) {
      expect(isDrawn(text), text).toBe(false)
    }
    for (const text of ['y=x', 'x=1', 'x^2+y^2=4']) expect(isDrawn(text), text).toBe(true)
  })

  it('includes points with no curve on either side', () => {
    expect(sampleCurve(parseEquation('x^x').evaluate, -5, -0.1, 245, 0.06)).toEqual([])
  })
})
