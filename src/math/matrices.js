// Matrices are arrays of rows of finite numbers.
import { det, eigs } from 'mathjs'

const ZERO_TOLERANCE = 1e-12
const RESIDUAL_TOLERANCE = 1e-10
// Repeated eigenvalues come back split apart, so nearby ones are tried as one, from loose to strict.
const MERGE_TOLERANCES = [1e-3, 1e-5, 1e-7]
const EIGEN_TOLERANCE = 1e-9
// mathjs fails to converge on some ordinary matrices, such as permutations. It is then given S·A·S⁻¹, which
// has the same eigenvalues, for a few fixed S. Adding a multiple of I wouldn't help: its own shifts cancel it.
const EIGEN_TWISTS = [1, -0.7, 2.3, 0.4, 1.7, -1.3]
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

export function identity(n) {
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)))
}

// Gauss–Jordan elimination. Only the first pivotColumns columns are searched for pivots, and only
// they set what counts as zero, so an appended b or identity can't change the rank.
export function rowReduce(rows, pivotColumns = rows[0].length, tolerance) {
  const reduced = rows.map(row => [...row])
  const zero = tolerance ?? ZERO_TOLERANCE * largest(rows.map(row => row.slice(0, pivotColumns)))
  const pivots = []

  for (let column = 0; column < pivotColumns && pivots.length < reduced.length; column++) {
    const top = pivots.length
    let best = top
    for (let row = top + 1; row < reduced.length; row++) {
      if (Math.abs(reduced[row][column]) > Math.abs(reduced[best][column])) best = row
    }
    if (Math.abs(reduced[best][column]) <= zero) {
      for (let row = top; row < reduced.length; row++) reduced[row][column] = 0
      continue
    }
    [reduced[top], reduced[best]] = [reduced[best], reduced[top]]
    const pivot = reduced[top][column]
    reduced[top] = reduced[top].map(value => value / pivot)
    for (let row = 0; row < reduced.length; row++) {
      if (row === top) continue
      const factor = reduced[row][column]
      reduced[row] = reduced[row].map((value, j) => value - factor * reduced[top][j])
      reduced[row][column] = 0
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
  return sameSize(A, B, 'add') ?? { ok: true, matrix: A.map((row, i) => row.map((value, j) => value + B[i][j])) }
}

export function subtract(A, B) {
  return sameSize(A, B, 'subtract') ?? { ok: true, matrix: A.map((row, i) => row.map((value, j) => value - B[i][j])) }
}

export function multiply(A, B) {
  if (A[0].length !== B.length) {
    return failure(`A is ${size(A)} and B is ${size(B)}. To multiply, A needs as many columns as B has rows.`)
  }
  const matrix = A.map(row => B[0].map((_, j) => row.reduce((sum, value, k) => sum + value * B[k][j], 0)))
  return { ok: true, matrix }
}

export function scale(factor, A) {
  return { ok: true, matrix: A.map(row => row.map(value => factor * value)) }
}

export function transpose(A) {
  return { ok: true, matrix: A[0].map((_, j) => A.map(row => row[j])) }
}

export function determinant(A) {
  if (!isSquare(A)) return failure(`A is ${size(A)}. Only a square matrix has a determinant.`)
  const singular = rowReduce(A).pivots.length < A.length
  return { ok: true, value: singular ? 0 : det(A) }
}

export function inverse(A) {
  if (!isSquare(A)) return failure(`A is ${size(A)}. Only a square matrix has an inverse.`)
  const n = A.length
  const unit = identity(n)
  const { reduced, pivots } = rowReduce(A.map((row, i) => [...row, ...unit[i]]), n)
  if (pivots.length < n) return failure('The determinant is 0, so there is no inverse.')
  return { ok: true, matrix: reduced.map(row => row.slice(n)) }
}

export function reduce(A) {
  const result = rowReduce(A)
  return {
    ok: true,
    matrix: result.reduced,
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
  const noise = RESIDUAL_TOLERANCE * Math.max(...b.map(Math.abs))
  if (reduced.slice(pivots.length).some(row => Math.abs(row[columns]) > noise)) return { ok: true, kind: 'none' }

  const solution = Array(columns).fill(0)
  pivots.forEach((pivot, row) => {
    solution[pivot] = reduced[row][columns]
  })
  const directions = freeDirections(result, columns)
  return { ok: true, kind: directions.length ? 'many' : 'one', solution, directions }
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
  return null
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

// values: [{ value, multiplicity, vectors }]. A real value is a number and its vectors are arrays of
// numbers; a complex value is { re, im } and so are the entries of its vectors.
export function eigen(A) {
  if (!isSquare(A)) return failure(`A is ${size(A)}. Only a square matrix has eigenvalues.`)
  const scaleOfA = largest(A) || 1
  const found = findEigs(A)
  if (!found) return failure("The eigenvalues of this matrix couldn't be worked out.")

  const isReal = value => Math.abs(value.im) <= EIGEN_TOLERANCE * scaleOfA
  const ownVectors = value => found.eigenvectors
    .filter(pair => distance(pair.value, value) <= EIGEN_TOLERANCE * scaleOfA)
    .map(pair => pair.vector)

  function realEntry(value, multiplicity, space, group) {
    let vectors = space.map(realVector)
    if (!vectors.length) {
      vectors = group.flatMap(ownVectors).slice(0, multiplicity).map(realVector)
    }
    const snapped = Math.abs(value) < ZERO_TOLERANCE * scaleOfA ? 0 : value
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
  for (const value of remaining.filter(isReal)) {
    values.push(realEntry(value.re, 1, eigenspace(A, value.re, scaleOfA), [value]))
  }
  for (const group of cluster(complex, EIGEN_TOLERANCE * scaleOfA)) {
    const vectors = ownVectors(group[0]).slice(0, group.length).map(normalise)
    values.push({ value: mean(group), multiplicity: group.length, vectors })
  }

  const realPart = entry => entry.value.re ?? entry.value
  values.sort((a, b) => realPart(a) - realPart(b) || (b.value.im ?? 0) - (a.value.im ?? 0))
  return {
    ok: true,
    values,
    defective: values.some(entry => entry.vectors.length < entry.multiplicity),
    hasComplex: complex.length > 0,
  }
}

// Part of the way from doing nothing (t = 0) to applying M (t = 1).
export function blend(M, t) {
  return M.map((row, i) => row.map((value, j) => (1 - t) * (i === j ? 1 : 0) + t * value))
}
