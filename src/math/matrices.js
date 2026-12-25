// Matrices are arrays of rows of finite numbers. Rounding noise is turned into exact zeros here, where
// the numbers it came from are known. Results say with their scale how formatNumber should treat them:
// 0 shows every value as it is.
import { det, eigs } from 'mathjs'

const ZERO_TOLERANCE = 1e-12
const RESIDUAL_TOLERANCE = 1e-10
// An eigenvalue this much smaller than the terms that made it is what rounding left behind.
const EIGEN_NOISE = 1e-12
// Repeated eigenvalues come back split apart, so nearby ones are tried as one, from loose to strict.
const MERGE_TOLERANCES = [1e-3, 1e-5, 1e-7]
const EIGEN_TOLERANCE = 1e-9
// mathjs fails to converge on some ordinary matrices, such as permutations. It is then given S·A·S⁻¹, which
// has the same eigenvalues, for a few fixed S. Adding a multiple of I wouldn't help: its own shifts cancel it.
const EIGEN_TWISTS = [1, -0.7, 2.3, 0.4, 1.7, -1.3]
const QR_STEPS = 500
const REFINE_STEPS = 4
const EIGEN_PRECISIONS = [1e-12, 1e-9]

function size(matrix) {
  return `${matrix.length}×${matrix[0].length}`
}

function isSquare(matrix) {
  return matrix.length === matrix[0].length
}

function largest(matrix) {
  return Math.max(...matrix.flat().map(Math.abs))
}

function failure(message) {
  return { ok: false, message }
}

// The sum of the terms, or 0 if all that is left of it is rounding, as in 0.1 + 0.2 − 0.3. Whole
// numbers add up exactly, so their sum is always kept.
function cancelled(...terms) {
  const sum = terms.reduce((total, term) => total + term, 0)
  const size = terms.reduce((total, term) => total + Math.abs(term), 0)
  if (terms.every(Number.isInteger) && size <= Number.MAX_SAFE_INTEGER) return sum
  return Math.abs(sum) <= (Number.EPSILON * terms.length * size) / 2 ? 0 : sum
}

export function identity(n) {
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)))
}

// The largest entry of each row within the first columns, or 1 for a row of zeros
function rowSizes(rows, columns) {
  return rows.map(row => Math.max(...row.slice(0, columns).map(Math.abs)) || 1)
}

// Gauss–Jordan elimination. Only the first pivotColumns columns are searched for pivots, so an appended
// b or identity can't change the rank. Without a tolerance, every row is first scaled to the same size,
// so that a row of small numbers isn't mistaken for a row of zeros.
export function rowReduce(rows, pivotColumns = rows[0].length, tolerance) {
  const sizes = tolerance === undefined ? rowSizes(rows, pivotColumns) : rows.map(() => 1)
  const reduced = rows.map((row, i) => row.map(value => value / sizes[i]))
  // How far rounding may have moved each entry from its exact value. An entry no bigger than that is 0.
  const errors = reduced.map((row, i) => row.map(value => (sizes[i] === 1 ? 0 : Number.EPSILON * Math.abs(value))))
  const zero = tolerance ?? ZERO_TOLERANCE
  const pivots = []

  for (let column = 0; column < pivotColumns && pivots.length < reduced.length; column++) {
    const top = pivots.length
    let best = top
    for (let row = top + 1; row < reduced.length; row++) {
      if (Math.abs(reduced[row][column]) > Math.abs(reduced[best][column])) best = row
    }
    if (Math.abs(reduced[best][column]) <= zero) {
      for (let row = top; row < reduced.length; row++) {
        reduced[row][column] = 0
        errors[row][column] = 0
      }
      continue
    }
    [reduced[top], reduced[best]] = [reduced[best], reduced[top]]
    ;[errors[top], errors[best]] = [errors[best], errors[top]]
    const pivot = reduced[top][column]
    const pivotError = errors[top][column] / Math.abs(pivot)
    reduced[top] = reduced[top].map(value => value / pivot)
    errors[top] = errors[top].map((error, j) => (pivot === 1
      ? error
      : error / Math.abs(pivot) + Math.abs(reduced[top][j]) * (pivotError + Number.EPSILON)))
    for (let row = 0; row < reduced.length; row++) {
      if (row === top) continue
      const factor = reduced[row][column]
      const factorError = errors[row][column]
      for (let j = 0; j < reduced[row].length; j++) {
        const value = reduced[row][j]
        const term = factor * reduced[top][j]
        const error = errors[row][j] + Math.abs(factor) * errors[top][j] + Math.abs(reduced[top][j]) * factorError +
          (term === 0 ? 0 : Number.EPSILON * (Math.abs(value) + Math.abs(term)) / 2)
        const isNoiseOnly = j === column || Math.abs(value - term) <= error
        reduced[row][j] = isNoiseOnly ? 0 : value - term
        errors[row][j] = isNoiseOnly ? 0 : error
      }
    }
    pivots.push(column)
  }
  return { reduced, pivots }
}

// One direction for each column without a pivot
function freeDirections({ reduced, pivots }, columns) {
  const free = Array.from({ length: columns }, (_, column) => column).filter(column => !pivots.includes(column))
  return free.map(freeColumn => {
    const direction = Array(columns).fill(0)
    direction[freeColumn] = 1
    pivots.forEach((pivot, row) => {
      direction[pivot] = 0 - reduced[row][freeColumn]
    })
    return direction
  })
}

function sameSize(A, B, verb) {
  if (A.length === B.length && A[0].length === B[0].length) return null
  return failure(`A is ${size(A)} and B is ${size(B)}. To ${verb}, they need to be the same size.`)
}

export function add(A, B) {
  return sameSize(A, B, 'add') ?? {
    ok: true,
    matrix: A.map((row, i) => row.map((value, j) => cancelled(value, B[i][j]))),
    scale: 0,
  }
}

export function subtract(A, B) {
  return sameSize(A, B, 'subtract') ?? {
    ok: true,
    matrix: A.map((row, i) => row.map((value, j) => cancelled(value, -B[i][j]))),
    scale: 0,
  }
}

export function multiply(A, B) {
  if (A[0].length !== B.length) {
    return failure(`A is ${size(A)} and B is ${size(B)}. To multiply, A needs as many columns as B has rows.`)
  }
  const matrix = A.map(row => B[0].map((_, j) => cancelled(...row.map((value, k) => value * B[k][j]))))
  return { ok: true, matrix, scale: 0 }
}

export function scale(factor, A) {
  return { ok: true, matrix: A.map(row => row.map(value => factor * value)), scale: 0 }
}

export function transpose(A) {
  return { ok: true, matrix: A[0].map((_, j) => A.map(row => row[j])), scale: 0 }
}

export function determinant(A) {
  if (!isSquare(A)) return failure(`A is ${size(A)}. Only a square matrix has a determinant.`)
  const singular = rowReduce(A).pivots.length < A.length
  // No determinant can be larger than the product of the lengths of the rows.
  const bound = A.reduce((product, row) => product * Math.hypot(...row), 1)
  return { ok: true, value: singular ? 0 : det(A), scale: bound }
}

export function inverse(A) {
  if (!isSquare(A)) return failure(`A is ${size(A)}. Only a square matrix has an inverse.`)
  const n = A.length
  const unit = identity(n)
  const { reduced, pivots } = rowReduce(A.map((row, i) => [...row, ...unit[i]]), n)
  if (pivots.length < n) return failure('The determinant is 0, so there is no inverse.')
  return { ok: true, matrix: reduced.map(row => row.slice(n)), scale: 0 }
}

export function reduce(A) {
  const result = rowReduce(A)
  return {
    ok: true,
    matrix: result.reduced,
    scale: 0,
    rank: result.pivots.length,
    nullSpace: freeDirections(result, A[0].length),
  }
}

// kind is 'one', 'none' or 'many'. With 'many', solution is one of them and any mix of directions can be added.
export function solve(A, b) {
  if (b.length !== A.length) {
    return failure(`A is ${size(A)}, so b needs ${A.length} entries. It has ${b.length}.`)
  }
  const columns = A[0].length
  const result = rowReduce(A.map((row, i) => [...row, b[i]]), columns)
  const { reduced, pivots } = result
  const sizes = rowSizes(A, columns)
  const noise = RESIDUAL_TOLERANCE * Math.max(...b.map((value, i) => Math.abs(value) / sizes[i]))
  if (reduced.slice(pivots.length).some(row => Math.abs(row[columns]) > noise)) return { ok: true, kind: 'none' }

  const solution = Array(columns).fill(0)
  pivots.forEach((pivot, row) => {
    solution[pivot] = reduced[row][columns]
  })
  const directions = freeDirections(result, columns)
  return { ok: true, kind: directions.length ? 'many' : 'one', solution, directions, scale: 0 }
}

function distance(a, b) {
  return Math.hypot(a.re - b.re, a.im - b.im)
}

// Groups values that are linked by steps no bigger than tolerance.
function cluster(values, tolerance) {
  let groups = []
  for (const value of values) {
    const near = groups.filter(group => group.some(other => distance(value, other) <= tolerance))
    groups = [...groups.filter(group => !near.includes(group)), [value, ...near.flat()]]
  }
  return groups
}

function mean(values) {
  const sum = part => values.reduce((total, value) => total + value[part], 0) / values.length
  return { re: sum('re'), im: sum('im') }
}

function addToDiagonal(A, amount) {
  return A.map((row, i) => row.map((entry, j) => (i === j ? entry + amount : entry)))
}

function eigenspace(A, value, scaleOfA) {
  return freeDirections(rowReduce(addToDiagonal(A, -value), A.length, EIGEN_TOLERANCE * scaleOfA), A.length)
}

// A value repeated m times has m independent solutions of (A − value·I)^m v = 0. Without this check, the
// middle one of three evenly spaced values would pass for all three.
function hasMultiplicity(A, value, multiplicity, scaleOfA) {
  const shifted = addToDiagonal(A, -value)
  let power = shifted
  for (let i = 1; i < multiplicity; i++) power = multiply(power, shifted).matrix
  // Close values leave only tiny entries in a high power, so this has to be near rounding noise.
  const zero = ZERO_TOLERANCE * scaleOfA ** multiplicity
  return A.length - rowReduce(power, A.length, zero).pivots.length === multiplicity
}

function toComplex(value) {
  return typeof value === 'number' ? { re: value, im: 0 } : { re: value.re, im: value.im }
}

// S·A·S⁻¹, and a way to turn its eigenvectors back into eigenvectors of A.
function twisted(A, twist) {
  const S = identity(A.length).map((row, i) => row.map((value, j) => value + 0.5 * Math.sin(twist * (3 * i + 7 * j + 1))))
  const back = inverse(S).matrix
  const turnBack = vector => {
    const parts = vector.map(toComplex)
    const times = part => back.map(row => row.reduce((sum, value, j) => sum + value * parts[j][part], 0))
    const [re, im] = [times('re'), times('im')]
    return re.map((value, i) => ({ re: value, im: im[i] }))
  }
  return { matrix: multiply(multiply(S, A).matrix, back).matrix, turnBack }
}

// The values and eigenvectors from mathjs, or null if it can't find them.
function findEigs(A) {
  for (const precision of EIGEN_PRECISIONS) {
    for (const twist of [null, ...EIGEN_TWISTS]) {
      const { matrix, turnBack } = twist === null ? { matrix: A, turnBack: vector => vector } : twisted(A, twist)
      try {
        const { values, eigenvectors } = eigs(matrix, { precision })
        return {
          values: values.map(toComplex),
          eigenvectors: eigenvectors.map(({ value, vector }) => ({ value: toComplex(value), vector: turnBack(vector) })),
        }
      } catch {
        // Try the next one.
      }
    }
  }
  const values = qrEigenvalues(A)
  return values && { values, eigenvectors: [] }
}

// The eigenvalues by the shifted QR method, for the few matrices that mathjs still can't do. Null if it
// doesn't settle. Each step rotates A − shift·I to triangular form R and multiplies back as R·Q.
function qrEigenvalues(A) {
  const H = A.map(row => row.map(toComplex))
  const conjugate = ({ re, im }) => ({ re, im: -im })
  const plus = (a, b) => ({ re: a.re + b.re, im: a.im + b.im })
  const magnitude = ({ re, im }) => Math.hypot(re, im)
  const values = []
  let size = A.length

  for (let step = 0; step < QR_STEPS && size > 0; step++) {
    const last = size - 1
    // Once the last row is zero left of the diagonal, its diagonal entry is an eigenvalue.
    if (H[last].slice(0, last).every(entry => magnitude(entry) <= 1e-13 * largest(A))) {
      values.push(H[last][last])
      size--
      continue
    }

    // Wilkinson's shift: the eigenvalue of the bottom 2×2 block that is nearer the last entry
    const [a, b, c, d] = [H[last - 1][last - 1], H[last - 1][last], H[last][last - 1], H[last][last]]
    const half = times(minus(a, d), { re: 0.5, im: 0 })
    const square = plus(times(half, half), times(b, c))
    const radius = Math.sqrt(magnitude(square))
    const angle = Math.atan2(square.im, square.re) / 2
    const root = { re: radius * Math.cos(angle), im: radius * Math.sin(angle) }
    const roots = [plus(plus(d, half), root), minus(plus(d, half), root)]
    let shift = magnitude(minus(roots[0], d)) < magnitude(minus(roots[1], d)) ? roots[0] : roots[1]
    // An unusual shift now and then breaks the cycle that a symmetrical matrix can fall into.
    if (step % 15 === 14) shift = plus(d, { re: magnitude(c), im: magnitude(c) })

    for (let i = 0; i < size; i++) H[i][i] = minus(H[i][i], shift)
    const rotations = []
    for (let column = 0; column < last; column++) {
      for (let row = column + 1; row < size; row++) {
        const [top, below] = [H[column][column], H[row][column]]
        const length = Math.hypot(magnitude(top), magnitude(below))
        if (length === 0) continue
        const cos = { re: top.re / length, im: top.im / length }
        const sin = { re: below.re / length, im: below.im / length }
        for (let j = column; j < size; j++) {
          const [upper, lower] = [H[column][j], H[row][j]]
          H[column][j] = plus(times(conjugate(cos), upper), times(conjugate(sin), lower))
          H[row][j] = minus(times(cos, lower), times(sin, upper))
        }
        rotations.push({ column, row, cos, sin })
      }
    }
    for (const { column, row, cos, sin } of rotations) {
      for (let i = 0; i < size; i++) {
        const [left, right] = [H[i][column], H[i][row]]
        H[i][column] = plus(times(left, cos), times(right, sin))
        H[i][row] = minus(times(right, conjugate(cos)), times(left, conjugate(sin)))
      }
    }
    for (let i = 0; i < size; i++) H[i][i] = plus(H[i][i], shift)
  }
  return size === 0 ? values : null
}

// Unit length, turned so that the biggest component is a positive real number.
function normalise(vector) {
  const parts = vector.map(entry => (typeof entry === 'number' ? { re: entry, im: 0 } : entry))
  const length = Math.hypot(...parts.flatMap(({ re, im }) => [re, im]))
  let biggest = parts[0]
  for (const part of parts) {
    // The margin makes the first of several equally big components win despite float noise.
    if (Math.hypot(part.re, part.im) > Math.hypot(biggest.re, biggest.im) * (1 + 1e-9)) biggest = part
  }
  const turn = Math.hypot(biggest.re, biggest.im) * length
  return parts.map(({ re, im }) => ({
    re: (re * biggest.re + im * biggest.im) / turn,
    im: (im * biggest.re - re * biggest.im) / turn,
  }))
}

function realVector(vector) {
  return normalise(vector).map(part => part.re)
}

const times = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re })
const minus = (a, b) => ({ re: a.re - b.re, im: a.im - b.im })

function dividedBy(a, b) {
  const size = b.re * b.re + b.im * b.im
  return { re: (a.re * b.re + a.im * b.im) / size, im: (a.im * b.re - a.re * b.im) / size }
}

function timesVector(A, vector) {
  return A.map(row => row.reduce(
    (sum, entry, j) => ({ re: sum.re + entry * vector[j].re, im: sum.im + entry * vector[j].im }),
    { re: 0, im: 0 },
  ))
}

// Solves (A − shift·I)x = b with complex numbers. The matrix is singular when the shift is exactly an
// eigenvalue, so a zero pivot is replaced by a tiny one: x then grows along the eigenvector.
function solveShifted(A, shift, b, scaleOfA) {
  const n = A.length
  const rows = A.map((row, i) => [
    ...row.map((entry, j) => (i === j ? minus({ re: entry, im: 0 }, shift) : { re: entry, im: 0 })),
    b[i],
  ])
  const magnitude = ({ re, im }) => Math.hypot(re, im)

  for (let column = 0; column < n; column++) {
    let best = column
    for (let row = column + 1; row < n; row++) {
      if (magnitude(rows[row][column]) > magnitude(rows[best][column])) best = row
    }
    [rows[column], rows[best]] = [rows[best], rows[column]]
    if (magnitude(rows[column][column]) === 0) rows[column][column] = { re: Number.EPSILON * scaleOfA, im: 0 }
    for (let row = column + 1; row < n; row++) {
      const factor = dividedBy(rows[row][column], rows[column][column])
      rows[row] = rows[row].map((entry, j) => minus(entry, times(factor, rows[column][j])))
    }
  }

  const x = Array(n)
  for (let row = n - 1; row >= 0; row--) {
    let rest = rows[row][n]
    for (let j = row + 1; j < n; j++) rest = minus(rest, times(rows[row][j], x[j]))
    x[row] = dividedBy(rest, rows[row][row])
  }
  return x
}

// Inverse iteration: sharpens a simple eigenvalue and its eigenvector, which mathjs gives only roughly.
function refine(A, value, start, scaleOfA) {
  const residual = pair => Math.hypot(...timesVector(A, pair.vector)
    .map((entry, i) => Math.hypot(...Object.values(minus(entry, times(pair.value, pair.vector[i]))))))
  let best = { value, vector: normalise(start ?? A.map((_, i) => 1 / (i + 1))) }
  let current = best

  for (let step = 0; step < REFINE_STEPS; step++) {
    const vector = normalise(solveShifted(A, current.value, current.vector, scaleOfA))
    // The Rayleigh quotient, the best eigenvalue to go with this vector
    const image = timesVector(A, vector)
    const conjugate = vector.map(({ re, im }) => ({ re, im: -im }))
    const sum = terms => terms.reduce((total, term) => ({ re: total.re + term.re, im: total.im + term.im }))
    const quotient = dividedBy(
      sum(conjugate.map((entry, i) => times(entry, image[i]))),
      sum(conjugate.map((entry, i) => times(entry, vector[i]))),
    )
    current = { value: quotient, vector }
    if (residual(current) < residual(best)) best = current
  }
  return best
}

// Whether the real part of an eigenvalue is only rounding noise. A·v is made of terms as large as
// |A|·|v|, so a value far smaller than those cancelled out. It is measured against this eigenvector's
// own terms, so that 1e-7 beside an entry of 1000000 is kept.
function isNoise(A, value, vector, scaleOfA) {
  const terms = A.map(row => row.reduce((sum, entry, j) => {
    const { re, im } = toComplex(vector?.[j] ?? 1)
    return sum + Math.abs(entry) * Math.hypot(re, im)
  }, 0))
  return Math.abs(value) <= Math.max(EIGEN_NOISE * Math.hypot(...terms), Number.EPSILON * scaleOfA)
}

// values: [{ value, multiplicity, vectors }]. A real value is a number and its vectors are arrays of
// numbers; a complex value is { re, im } and so are the entries of its vectors.
export function eigen(A) {
  if (!isSquare(A)) return failure(`A is ${size(A)}. Only a square matrix has eigenvalues.`)
  const scaleOfA = largest(A) || 1
  const found = findEigs(A)
  if (!found) return failure("The eigenvalues of this matrix couldn't be worked out.")

  const isSingular = rowReduce(A).pivots.length < A.length
  const isReal = value => Math.abs(value.im) <= EIGEN_TOLERANCE * scaleOfA
  const ownVectors = value => found.eigenvectors
    .filter(pair => distance(pair.value, value) <= EIGEN_TOLERANCE * scaleOfA)
    .map(pair => pair.vector)

  function simpleRealEntry(value) {
    const start = eigenspace(A, value.re, scaleOfA)[0] ?? ownVectors(value)[0]?.map(entry => toComplex(entry).re)
    const refined = refine(A, { re: value.re, im: 0 }, start, scaleOfA)
    return realEntry(refined.value.re, 1, [refined.vector.map(entry => entry.re)], [value])
  }

  function realEntry(value, multiplicity, space, group) {
    let vectors = space.map(realVector)
    if (!vectors.length) {
      vectors = group.flatMap(ownVectors).slice(0, multiplicity).map(realVector)
    }
    // Only a singular matrix has an eigenvalue of 0.
    const snapped = isSingular && isNoise(A, value, vectors[0], scaleOfA) ? 0 : value
    return { value: snapped, multiplicity, vectors }
  }

  const values = []
  let remaining = found.values
  for (const tolerance of MERGE_TOLERANCES) {
    for (const group of cluster(remaining, tolerance * scaleOfA)) {
      if (group.length === 1) continue
      const middle = mean(group)
      if (!isReal(middle)) continue
      const space = eigenspace(A, middle.re, scaleOfA)
      if (!space.length || !hasMultiplicity(A, middle.re, group.length, scaleOfA)) continue
      values.push(realEntry(middle.re, group.length, space, group))
      remaining = remaining.filter(value => !group.includes(value))
    }
  }

  const complex = remaining.filter(value => !isReal(value))
  // Complex values come in conjugate pairs, so only one of each pair is worked out.
  const upperHalf = complex.filter(value => value.im > 0)
  for (const value of remaining.filter(isReal)) {
    values.push(simpleRealEntry(value))
  }
  const conjugate = ({ re, im }) => ({ re, im: -im })
  for (const group of cluster(upperHalf, EIGEN_TOLERANCE * scaleOfA)) {
    const own = ownVectors(group[0]).slice(0, group.length).map(normalise)
    let value = mean(group)
    let vectors = own
    if (group.length === 1 || own.length === 0) {
      const refined = refine(A, value, own[0], scaleOfA)
      value = refined.value
      vectors = [refined.vector]
    }
    if (isNoise(A, value.re, vectors[0], scaleOfA)) value = { re: 0, im: value.im }
    values.push({ value, multiplicity: group.length, vectors })
    values.push({ value: conjugate(value), multiplicity: group.length, vectors: vectors.map(v => v.map(conjugate)) })
  }

  const realPart = entry => entry.value.re ?? entry.value
  values.sort((a, b) => realPart(a) - realPart(b) || (b.value.im ?? 0) - (a.value.im ?? 0))
  return {
    ok: true,
    values,
    scale: 0,
    defective: values.some(entry => entry.vectors.length < entry.multiplicity),
    hasComplex: complex.length > 0,
  }
}

// Part of the way from doing nothing (t = 0) to applying M (t = 1).
export function blend(M, t) {
  return M.map((row, i) => row.map((value, j) => (1 - t) * (i === j ? 1 : 0) + t * value))
}
