import { findBreak } from '../shared/curves.js'
import { formatFormula, math } from '../shared/equations.js'

// The slope from the values of f alone: NaN at a corner or jump, Infinity for a vertical tangent.
function numericSlope(f, x) {
  const size = Math.max(1, Math.abs(x))
  const value = f(x)
  const [wide, narrow] = [1e-5 * size, 1e-7 * size].map(step => {
    const leftChange = value - f(x - step)
    const rightChange = f(x + step) - value
    return { leftChange, rightChange, left: leftChange / step, right: rightChange / step }
  })
  if (![wide.left, wide.right, narrow.left, narrow.right].every(Number.isFinite)) return NaN

  // Closing in on a jump doesn't make the change in f any smaller.
  const noise = 1e-9 * Math.max(1, Math.abs(value))
  const jumps = side => Math.abs(narrow[side]) > noise && Math.abs(narrow[side]) > 0.9 * Math.abs(wide[side])
  if (jumps('leftChange') || jumps('rightChange')) return NaN

  const steepens = side => Math.abs(narrow[side]) > 1 && Math.abs(narrow[side]) > 1.2 * Math.abs(wide[side])
  if (steepens('left') && steepens('right')) {
    return Math.sign(narrow.left) === Math.sign(narrow.right) ? Infinity : NaN
  }

  // On a smooth curve the two sides close in on each other; at a corner they stay apart.
  const slope = (narrow.left + narrow.right) / 2
  const gap = Math.abs(narrow.right - narrow.left)
  const isCorner = gap > 1e-4 * Math.max(1, Math.abs(slope)) && gap > 0.2 * Math.abs(wide.right - wide.left)
  return isCorner ? NaN : slope
}

// mathjs would work out ln(10) as 0.434294..., so for the formula a constant base is written as a name.
function withNamedLogBases(node) {
  const mapped = node.map(withNamedLogBases)
  if (!mapped.isFunctionNode) return mapped
  let base = null
  if (mapped.fn.name === 'log10') base = new math.ConstantNode(10)
  else if (mapped.fn.name === 'log' && mapped.args.length === 2) base = mapped.args[1]
  if (!base || base.filter(part => part.isSymbolNode && part.name === 'x').length > 0) return mapped
  return new math.OperatorNode('/', 'divide', [
    new math.FunctionNode('log', [mapped.args[0]]),
    new math.SymbolNode(`ln(${formatFormula(base)})`),
  ])
}

// Whether x is at a pole that rounding stepped just beside, as with tan(pi/2): the value is huge,
// and moving by the smallest amounts changes it completely.
export function isPole(f, x) {
  const value = f(x)
  if (!(Math.abs(value) > 1e10)) return false
  if (!Number.isFinite(value)) return true
  const step = 8 * Number.EPSILON * Math.abs(x)
  if (step === 0) return false
  return [x - step, x + step].some(near => !(Math.abs(f(near) - value) <= 0.1 * Math.abs(value)))
}

// The size of f around x, for telling rounding noise in f(x) from a value that is really tiny.
export function sizeNearby(f, x) {
  const step = 1e-3 * Math.max(1, Math.abs(x))
  const value = f(x)
  const nearby = [f(x - step), f(x + step)].filter(Number.isFinite)
  // A constant, such as 0.1 + 0.2 - 0.3, is judged against ordinary numbers.
  if (nearby.every(near => near === value)) return 1
  return Math.max(...nearby.map(Math.abs))
}

// mathjs has a derivative rule for log with a base, but none for log2.
function withoutLog2(node) {
  const mapped = node.map(withoutLog2)
  if (!mapped.isFunctionNode || mapped.fn.name !== 'log2') return mapped
  return new math.FunctionNode('log', [mapped.args[0], new math.ConstantNode(2)])
}

// Simplifying a long derivative takes many seconds, so only short ones are written out.
const MAX_FORMULA_NODES = 150
const MAX_DERIVATIVE_NODES = 20000

function countNodes(node) {
  let count = 0
  node.traverse(() => count++)
  return count
}

// equation is a parsed equation of kind 'y'. The slope is NaN where there is no tangent
// and ±Infinity where the tangent is vertical.
export function differentiate(equation) {
  const f = equation.evaluate
  let formula = null
  let isTooLong = false
  let symbolic = () => NaN
  try {
    const node = withoutLog2(equation.node)
    const derivative = math.derivative(node, 'x', { simplify: false })
    const size = countNodes(derivative)
    isTooLong = size > MAX_FORMULA_NODES
    if (size <= MAX_DERIVATIVE_NODES) {
      const code = derivative.compile()
      symbolic = x => {
        try {
          const slope = code.evaluate({ x })
          return typeof slope === 'number' ? slope : NaN
        } catch {
          return NaN
        }
      }
    }
    if (!isTooLong) formula = formatFormula(math.derivative(withNamedLogBases(node), 'x'))
  } catch {
    // mathjs has no rule for functions such as floor and mod, so slopes are worked out numerically.
  }

  function evaluate(x) {
    if (!Number.isFinite(f(x)) || isPole(f, x)) return NaN
    const slope = symbolic(x)
    // A formula can give 0/0 at a point that does have a slope, such as x|x| at 0.
    return Number.isNaN(slope) ? numericSlope(f, x) : slope
  }

  return { formula, isTooLong, evaluate }
}

// Gauss-Kronrod 7/15 nodes and weights
const KRONROD_NODES = [
  0.9914553711208126, 0.9491079123427585,
  0.8648644233597691, 0.7415311855993945,
  0.5860872354676911, 0.4058451513773972,
  0.20778495500789848, 0,
]
const KRONROD_WEIGHTS = [
  0.022935322010529224, 0.06309209262997856,
  0.10479001032225019, 0.14065325971552592,
  0.1690047266392679, 0.19035057806478542,
  0.20443294007529889, 0.20948214108472782,
]
// For every second Kronrod node
const GAUSS_WEIGHTS = [
  0.1294849661688697, 0.27970539148927664,
  0.3818300505051189, 0.4179591836734694,
]

const SCAN_STEPS = 2000
const SHELL_COUNT = 37

class IntegralProblem extends Error {
  constructor(status, at) {
    super(status)
    this.status = status
    this.at = at
  }
}

// The difference between the two rules estimates the error.
function gaussKronrod(f, a, b) {
  const center = (a + b) / 2
  const half = (b - a) / 2
  let kronrod = 0
  let gauss = 0
  let largest = 0
  KRONROD_NODES.forEach((node, i) => {
    const low = f(center - half * node)
    const high = node === 0 ? 0 : f(center + half * node)
    kronrod += KRONROD_WEIGHTS[i] * (low + high)
    if (i % 2 === 1) gauss += GAUSS_WEIGHTS[(i - 1) / 2] * (low + high)
    largest = Math.max(largest, Math.abs(low), Math.abs(high))
  })
  let error = Math.abs(kronrod - gauss) * Math.abs(half)

  // Both rules agree on zero when every node misses a narrow bump, so an end that is far
  // larger than anything the nodes saw counts as error too.
  for (const end of [f(a), f(b)]) {
    if (Number.isFinite(end) && Math.abs(end) > 2 * largest) {
      error = Math.max(error, Math.abs(end * (b - a)))
    }
  }
  return { a, b, value: kronrod * half, error }
}

// The index of the first of the sorted values that is greater than x
function firstAbove(sorted, x) {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (sorted[middle] > x) high = middle
    else low = middle + 1
  }
  return low
}

// Cuts a to b at every seed in between, keeping the direction from a to b.
function seededEdges(seeds, a, b) {
  const inside = seeds.slice(firstAbove(seeds, Math.min(a, b)), firstAbove(seeds, Math.max(a, b)))
  if (inside.at(-1) === Math.max(a, b)) inside.pop()
  if (a > b) inside.reverse()
  return [a, ...inside, b]
}

// Keeps splitting whichever interval has the largest error. a may be greater than b.
// The seeds are where the first intervals end, so that no one interval is too wide to see a bump.
// A lenient run returns its best answer and leaves the caller to judge the error.
function adapt(f, a, b, seeds, tolerance = 1e-10, lenient = false) {
  const edges = seededEdges(seeds, a, b)
  let parts = edges.slice(1).map((end, i) => gaussKronrod(f, edges[i], end))
  const lastSplit = lenient ? 40 : 399
  for (let split = 0; ; split++) {
    const value = parts.reduce((total, part) => total + part.value, 0)
    const error = parts.reduce((total, part) => total + part.error, 0)
    if (!Number.isFinite(value)) {
      const bad = parts.find(part => !Number.isFinite(part.value))
      const status = Number.isNaN(value) ? 'undefined' : 'diverges'
      throw new IntegralProblem(status, bad ? (bad.a + bad.b) / 2 : (a + b) / 2)
    }
    if (error <= tolerance * Math.max(1e-3, Math.abs(value))) return { value, error, converged: true }

    const worst = parts.reduce((found, part) => (part.error > found.error ? part : found))
    const middle = (worst.a + worst.b) / 2
    if (split === lastSplit || middle === worst.a || middle === worst.b) {
      if (lenient || error <= 1e-6 * Math.max(1, Math.abs(value))) return { value, error }
      throw new IntegralProblem('unreliable', middle)
    }
    parts = parts.filter(part => part !== worst)
    parts.push(gaussKronrod(f, worst.a, middle), gaussKronrod(f, middle, worst.b))
  }
}

// Integrates from a singular point to end, using shells that halve as they close in on the point.
function towards(f, singular, end, seeds) {
  const shells = []
  let error = 0
  for (let k = 0; k < SHELL_COUNT; k++) {
    const near = singular + (end - singular) * 2 ** -(k + 1)
    const far = singular + (end - singular) * 2 ** -k
    let shell
    try {
      shell = adapt(f, near, far, seeds, 1e-8, true)
    } catch (problem) {
      // Overflowing on the way in is the fault of the singular point, not of where it happened.
      if (problem.status === 'diverges') throw new IntegralProblem('diverges', singular)
      throw problem
    }
    shells.push(shell.value)
    error += shell.error
  }

  // Treats the shells beyond shell n as a geometric series.
  function extrapolate(n) {
    const ratios = [4, 3, 2, 1, 0]
      .map(j => (shells[n - j - 1] === 0 ? 0 : Math.abs(shells[n - j] / shells[n - j - 1])))
      .sort((p, q) => p - q)
    const ratio = ratios[2]
    const tail = ratio < 1 ? (shells[n] * ratio) / (1 - ratio) : 0
    const value = shells.slice(0, n + 1).reduce((total, shell) => total + shell, 0) + tail
    return { ratio, value }
  }

  const early = extrapolate(28)
  const late = extrapolate(SHELL_COUNT - 1)
  if (late.ratio >= 0.995) throw new IntegralProblem('diverges', singular)
  if (Math.abs(early.value - late.value) > 1e-6 * Math.max(1, Math.abs(late.value))) {
    throw new IntegralProblem('unreliable', singular)
  }
  return { value: late.value, error }
}

// Golden-section search for the largest |f| between a and b.
function findPeak(f, a, b) {
  const golden = (Math.sqrt(5) - 1) / 2
  let c = b - golden * (b - a)
  let d = a + golden * (b - a)
  let atC = Math.abs(f(c))
  let atD = Math.abs(f(d))
  for (let i = 0; i < 90; i++) {
    if (!Number.isFinite(atC)) return c
    if (!Number.isFinite(atD)) return d
    if (atC > atD) {
      b = d
      d = c
      atD = atC
      c = b - golden * (b - a)
      atC = Math.abs(f(c))
    } else {
      a = c
      c = d
      atC = atD
      d = a + golden * (b - a)
      atD = Math.abs(f(d))
    }
  }
  return atC > atD ? c : d
}

// Evenly spaced inputs from a to b
function scanPoints(a, b) {
  return Array.from({ length: SCAN_STEPS + 1 }, (_, i) =>
    i === SCAN_STEPS ? b : a + ((b - a) * i) / SCAN_STEPS)
}

// Whether the scan sees f turn round at sample i, as it does beside a bump.
function turnsAt(ys, i) {
  const before = ys[i] - ys[i - 1]
  const after = ys[i + 1] - ys[i]
  return before * after <= 0 && before !== after
}

// Some scan points, enough for most curves and much quicker than using them all: every tenth,
// all of them around a turn, where a bump may be, and all of them where f is flat, where a
// bump can hide between samples.
function thinScan(xs, ys) {
  return xs.filter((_, i) =>
    i % 10 === 0 ||
    turnsAt(ys, i - 1) || turnsAt(ys, i) || turnsAt(ys, i + 1) ||
    (ys[i] === ys[i - 1] && ys[i] === ys[i + 1]))
}

// Where the first intervals of the integration end: the given scan points, plus points packed
// ever closer around 0 and the bounds, as on a very wide range the scan steps right over
// anything narrow there.
function seedPoints(points, a, b) {
  const seeds = [...points]
  for (const center of [0, a, b]) {
    for (let offset = 1e-6; offset < b - a; offset *= 1.25) {
      seeds.push(center - offset, center + offset)
    }
  }
  return seeds.filter(x => x >= a && x <= b).sort((p, q) => p - q)
}

// The inputs between a and b where f is non-finite, jumps or spikes.
function findSingularPoints(f, xs, ys) {
  const points = []

  for (let i = 0; i <= SCAN_STEPS; i++) {
    const y = ys[i]
    if (!Number.isFinite(y)) {
      if (Number.isNaN(y) && Number.isNaN(ys[i + 1])) throw new IntegralProblem('undefined', xs[i])
      // Beside a pole f is only huge very close by. Where it is huge well to both sides too, f has
      // simply overflowed, as e^800 does.
      const reach = 0.01 * Math.max(1, Math.abs(xs[i]))
      const overflows = [y, f(xs[i] - reach), f(xs[i] + reach)].every(value => Math.abs(value) > 1e300)
      if (overflows) throw new IntegralProblem('overflow', xs[i])
      points.push(xs[i])
      continue
    }
    if (i < SCAN_STEPS && Number.isFinite(ys[i + 1]) && y !== ys[i + 1]) {
      const gap = findBreak(f, xs[i], y, xs[i + 1], ys[i + 1])
      if (gap) {
        points.push((gap.x0 + gap.x1) / 2)
        continue
      }
    }
    const size = Math.abs(y)
    if (i > 0 && i < SCAN_STEPS && size >= Math.abs(ys[i - 1]) && size >= Math.abs(ys[i + 1])) {
      // A pole between two samples shows up as a peak that keeps growing when looked at closely.
      const peak = findPeak(f, xs[i - 1], xs[i + 1])
      if (!(Math.abs(f(peak)) <= 3 * size)) points.push(peak)
    }
  }
  return points
}

// Whether |f| keeps growing as x closes in on the point from either side.
function isAsymptote(f, point, a, b) {
  const size = Math.max(1, Math.abs(point))
  return [-1, 1].some(side => {
    const near = point + side * 1e-6 * size
    const nearer = point + side * 1e-9 * size
    return near >= a && near <= b && Math.abs(f(nearer)) > 1.2 * Math.abs(f(near))
  })
}

// Adds up the pieces between neighbouring edges.
function integratePieces(f, edges, singular, seeds) {
  let value = 0
  let converged = true
  let shellError = 0
  let worstShells = { error: 0, at: edges[0] }

  // end is one edge of a piece, and middle the middle of it.
  function addHalf(end, middle) {
    const sign = end < middle ? 1 : -1
    if (!singular.has(end)) {
      const half = adapt(f, end, middle, seeds)
      value += sign * half.value
      converged &&= half.converged === true
      return
    }
    const half = towards(f, end, middle, seeds)
    value += sign * half.value
    shellError += half.error
    if (half.error > worstShells.error) worstShells = { error: half.error, at: end }
  }

  for (let i = 0; i + 1 < edges.length; i++) {
    const left = edges[i]
    const right = edges[i + 1]
    if (right - left < 1e-12 * Math.max(1, Math.abs(left))) continue
    // Each half is separate, so the two sides of a pole can never cancel each other out.
    addHalf(left, (left + right) / 2)
    addHalf(right, (left + right) / 2)
  }

  if (shellError > 1e-6 * Math.max(1, Math.abs(value))) {
    return { status: 'unreliable', at: worstShells.at }
  }
  return { status: 'ok', value, converged }
}

function finish(f, value, singular, a, b) {
  const asymptotes = [...singular]
    .filter(point => isAsymptote(f, point, a, b))
    .sort((p, q) => p - q)
    .filter((point, i, points) => i === 0 || point - points[i - 1] > 1e-9)
  return { status: 'ok', value, asymptotes }
}

// Returns { status: 'ok' | 'diverges' | 'undefined' | 'overflow' | 'unreliable', value, at, asymptotes }.
// value is only given when the status is 'ok', and at says where the trouble is otherwise.
export function integrate(f, a, b) {
  if (a === b) return { status: 'ok', value: 0, asymptotes: [] }
  if (a > b) {
    const result = integrate(f, b, a)
    return result.status === 'ok' ? { ...result, value: -result.value } : result
  }

  try {
    const xs = scanPoints(a, b)
    const ys = xs.map(x => f(x))
    const singular = new Set(findSingularPoints(f, xs, ys))
    const edges = [...new Set([a, ...singular, b])].sort((p, q) => p - q)

    // A quick attempt is trusted only if every ordinary piece reaches full accuracy. Otherwise
    // the work is done again, starting from every scan point.
    try {
      const quick = integratePieces(f, edges, singular, seedPoints(thinScan(xs, ys), a, b))
      if (quick.status === 'ok' && quick.converged) return finish(f, quick.value, singular, a, b)
    } catch (problem) {
      if (!(problem instanceof IntegralProblem)) throw problem
    }

    const full = integratePieces(f, edges, singular, seedPoints(xs, a, b))
    if (full.status !== 'ok') return { status: full.status, at: full.at, asymptotes: [] }
    return finish(f, full.value, singular, a, b)
  } catch (problem) {
    if (!(problem instanceof IntegralProblem)) throw problem
    return { status: problem.status, at: problem.at, asymptotes: [] }
  }
}

const SAMPLE_OFFSETS = { left: 0, midpoint: 0.5, right: 1 }

// rule is 'left', 'right' or 'midpoint'. sum is null if f has no finite value at a sample.
export function riemannSum(f, a, b, count, rule) {
  const width = (b - a) / count
  const rectangles = Array.from({ length: count }, (_, i) => {
    const position = i + SAMPLE_OFFSETS[rule]
    // Using b itself stops rounding from stepping just outside the domain.
    const sample = position === count ? b : a + position * width
    return { x: a + i * width, width, height: f(sample) }
  })
  const isComplete = rectangles.every(({ height }) => Number.isFinite(height))
  const sum = isComplete ? rectangles.reduce((total, { height }) => total + height * width, 0) : null
  return { sum, rectangles }
}
