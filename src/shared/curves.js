// All of these rest on one idea: bisecting an interval shrinks a continuous function's change,
// but not the change across a pole or a jump.

// Returns the tiny interval around a jump or pole between x0 and x1, or null if f is continuous there.
export function findBreak(f, x0, y0, x1, y1) {
  const startChange = Math.abs(y1 - y0)
  for (let i = 0; i < 60; i++) {
    let middle = (x0 + x1) / 2
    if (middle === x0 || middle === x1) break
    let value = f(middle)
    if (!Number.isFinite(value)) {
      // The middle may be a single hole in an otherwise continuous curve.
      middle = x0 + (x1 - x0) * 0.51
      value = f(middle)
      if (!Number.isFinite(value)) return { x0, y0, x1, y1 }
    }
    if (Math.abs(value - y0) > Math.abs(y1 - value)) {
      x1 = middle
      y1 = value
    } else {
      x0 = middle
      y0 = value
    }
    if (Math.abs(y1 - y0) < startChange * 0.01) return null
  }
  return Math.abs(y1 - y0) > startChange * 0.5 ? { x0, y0, x1, y1 } : null
}

// g runs over t from 0 to 1 and changes sign. Returns where it is zero, or null for a pole or jump.
export function findCrossing(g, g0, g1, iterations = 30) {
  let low = 0
  let high = 1
  let lowValue = g0
  let highValue = g1
  for (let i = 0; i < iterations; i++) {
    const middle = (low + high) / 2
    const value = g(middle)
    if (!Number.isFinite(value)) return null
    if ((value >= 0) === (lowValue >= 0)) {
      low = middle
      lowValue = value
    } else {
      high = middle
      highValue = value
    }
  }
  const shrank = Math.max(Math.abs(lowValue), Math.abs(highValue)) <= 0.5 * Math.max(Math.abs(g0), Math.abs(g1))
  return shrank ? (low + high) / 2 : null
}

// The last point where f is still finite, going from a finite input towards a non-finite one.
function findDomainEdge(f, finite, value, other) {
  for (let i = 0; i < 50; i++) {
    const middle = (finite + other) / 2
    const middleValue = f(middle)
    if (Number.isFinite(middleValue)) {
      finite = middle
      value = middleValue
    } else {
      other = middle
    }
  }
  return [finite, value]
}

export function sampleCurve(f, start, end, steps, minJump) {
  const segments = []
  let segment = []
  let lastInput
  let lastOutput

  // x^x has a value at x = -0.2 but none on either side. Drawing from such a point would leave a fragment.
  const beside = (Math.abs(end - start) / steps) * 1e-6
  const isLonePoint = input => !Number.isFinite(f(input - beside)) && !Number.isFinite(f(input + beside))

  function endSegment() {
    if (segment.length > 1) segments.push(segment)
    segment = []
  }

  for (let step = 0; step <= steps; step++) {
    const input = start + ((end - start) * step) / steps
    let output = f(input)
    if (Number.isFinite(output) && !Number.isFinite(lastOutput) && isLonePoint(input)) output = NaN

    if (Number.isFinite(output)) {
      if (step > 0 && !Number.isFinite(lastOutput)) {
        segment.push(findDomainEdge(f, input, output, lastInput))
      } else if (step > 0 && Math.abs(output - lastOutput) > minJump) {
        const gap = findBreak(f, lastInput, lastOutput, input, output)
        if (gap) {
          segment.push([gap.x0, gap.y0])
          endSegment()
          segment.push([gap.x1, gap.y1])
        }
      }
      segment.push([input, output])
    } else if (Number.isFinite(lastOutput)) {
      segment.push(findDomainEdge(f, lastInput, lastOutput, input))
      endSegment()
    }

    lastInput = input
    lastOutput = output
  }
  endSegment()
  return segments
}

// Marching squares: the line segments where F(x, y) = 0.
export function traceImplicit(F, bounds, columns, rows) {
  const { xMin, xMax, yMin, yMax } = bounds
  const xs = Array.from({ length: columns + 1 }, (_, i) => xMin + ((xMax - xMin) * i) / columns)
  const ys = Array.from({ length: rows + 1 }, (_, i) => yMin + ((yMax - yMin) * i) / rows)
  const values = ys.map(y => xs.map(x => F(x, y)))
  const segments = []

  function crossing(from, to) {
    if ((from.value >= 0) === (to.value >= 0)) return null
    const xAt = t => from.x + (to.x - from.x) * t
    const yAt = t => from.y + (to.y - from.y) * t
    const t = findCrossing(position => F(xAt(position), yAt(position)), from.value, to.value)
    return t === null ? null : [xAt(t), yAt(t)]
  }

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const corner = (right, up) => ({
        x: xs[column + right],
        y: ys[row + up],
        value: values[row + up][column + right],
      })
      const corners = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)]
      if (!corners.every(({ value }) => Number.isFinite(value))) continue

      const edges = corners.map((from, i) => crossing(from, corners[(i + 1) % 4]))
      const points = edges.filter(Boolean)
      if (points.length === 2) {
        segments.push([...points[0], ...points[1]])
      } else if (points.length === 4) {
        const [bottom, right, top, left] = edges
        // At a saddle, the middle says which pair of opposite corners is joined.
        const center = F((xs[column] + xs[column + 1]) / 2, (ys[row] + ys[row + 1]) / 2)
        const joinsBottomLeft = (center >= 0) === (corners[0].value >= 0)
        const pairs = joinsBottomLeft ? [[bottom, right], [top, left]] : [[left, bottom], [right, top]]
        pairs.forEach(([from, to]) => segments.push([...from, ...to]))
      }
    }
  }
  return segments
}
