import { describe, expect, it } from 'vitest'
import {
  add, blend, determinant, eigen, identity, inverse, multiply, reduce, rowReduce, scale, solve, subtract,
  transpose,
} from './matrices.js'

function expectClose(actual, expected) {
  expect(actual.length).toBe(expected.length)
  actual.forEach((value, i) => {
    if (Array.isArray(expected[i])) expectClose(value, expected[i])
    else expect(value).toBeCloseTo(expected[i], 9)
  })
}

const A = [[1, 2], [3, 4]]
const B = [[5, 6], [7, 8]]
const WIDE = [[1, 2, 3], [4, 5, 6]]
const COUNTING = [[1, 2, 3], [4, 5, 6], [7, 8, 9]]

describe('operations', () => {
  it('adds, subtracts, multiplies, scales and transposes', () => {
    expect(add(A, B).matrix).toEqual([[6, 8], [10, 12]])
    expect(subtract(B, A).matrix).toEqual([[4, 4], [4, 4]])
    expect(multiply(A, B).matrix).toEqual([[19, 22], [43, 50]])
    expect(multiply(A, WIDE).matrix).toEqual([[9, 12, 15], [19, 26, 33]])
    expect(scale(0.5, A).matrix).toEqual([[0.5, 1], [1.5, 2]])
    expect(transpose(WIDE).matrix).toEqual([[1, 4], [2, 5], [3, 6]])
  })

  it('finds determinants and inverses', () => {
    expect(determinant(A).value).toBeCloseTo(-2, 12)
    expect(determinant([[3]]).value).toBe(3)
    expectClose(inverse(A).matrix, [[-2, 1], [1.5, -0.5]])
  })

  it('names the sizes when they do not fit', () => {
    expect(add(A, WIDE).message).toBe('A is 2×2 and B is 2×3. To add, they need to be the same size.')
    expect(subtract(WIDE, A).message).toBe('A is 2×3 and B is 2×2. To subtract, they need to be the same size.')
    expect(multiply(WIDE, A).message)
      .toBe('A is 2×3 and B is 2×2. To multiply, A needs as many columns as B has rows.')
    expect(determinant(WIDE).message).toBe('A is 2×3. Only a square matrix has a determinant.')
    expect(inverse(WIDE).message).toBe('A is 2×3. Only a square matrix has an inverse.')
    expect(eigen(WIDE).message).toBe('A is 2×3. Only a square matrix has eigenvalues.')
    expect(solve(A, [1, 2, 3]).message).toBe('A is 2×2, so b needs 2 entries. It has 3.')
  })
})

describe('rank and singularity', () => {
  it('agrees that the counting matrix is singular', () => {
    expect(reduce(COUNTING).rank).toBe(2)
    expectClose(reduce(COUNTING).matrix, [[1, 0, -1], [0, 1, 2], [0, 0, 0]])
    expectClose(reduce(COUNTING).nullSpace, [[1, -2, 1]])
    expect(determinant(COUNTING).value).toBe(0)
    expect(inverse(COUNTING).message).toBe('The determinant is 0, so there is no inverse.')
  })

  it('measures zero against the size of the entries', () => {
    expect(determinant([[0.1, 0.2], [0.2, 0.4]]).value).toBe(0)
    const tiny = [[1e-9, 0], [0, 1e-9]]
    expect(reduce(tiny).rank).toBe(2)
    expect(determinant(tiny).value).toBeCloseTo(1e-18, 30)
    expectClose(inverse(tiny).matrix.map(row => row.map(value => value / 1e9)), identity(2))
    expect(rowReduce([[0, 0], [0, 0]]).pivots).toEqual([])
  })
})

describe('solve', () => {
  it('finds the one solution', () => {
    const result = solve(A, [5, 11])
    expect(result.kind).toBe('one')
    expectClose(result.solution, [1, 2])
  })

  it('finds that there is none', () => {
    expect(solve(COUNTING, [1, 0, 0]).kind).toBe('none')
    expect(solve([[1], [1]], [1, 2]).kind).toBe('none')
  })

  it('describes infinitely many, also for a matrix that is not square', () => {
    for (const [matrix, b] of [[COUNTING, [6, 15, 24]], [WIDE, [6, 15]]]) {
      const { kind, solution, directions } = solve(matrix, b)
      expect(kind).toBe('many')
      expect(directions).toHaveLength(1)
      const column = vector => vector.map(value => [value])
      expectClose(multiply(matrix, column(solution)).matrix, column(b))
      expectClose(multiply(matrix, column(directions[0])).matrix, column(b.map(() => 0)))
    }
  })
})

// Checks A·v = λ·v for every vector, in complex arithmetic.
function checkedEigen(matrix) {
  const result = eigen(matrix)
  expect(result.ok).toBe(true)
  for (const { value, vectors } of result.values) {
    const lambda = typeof value === 'number' ? { re: value, im: 0 } : value
    for (const vector of vectors) {
      const v = vector.map(entry => (typeof entry === 'number' ? { re: entry, im: 0 } : entry))
      expect(Math.hypot(...v.flatMap(({ re, im }) => [re, im]))).toBeCloseTo(1, 9)
      matrix.forEach((row, i) => {
        const re = row.reduce((sum, a, j) => sum + a * v[j].re, 0)
        const im = row.reduce((sum, a, j) => sum + a * v[j].im, 0)
        expect(re).toBeCloseTo(lambda.re * v[i].re - lambda.im * v[i].im, 6)
        expect(im).toBeCloseTo(lambda.re * v[i].im + lambda.im * v[i].re, 6)
      })
    }
  }
  return result
}

const summary = result => result.values.map(({ value, multiplicity, vectors }) => (
  [Math.round(value * 1e6) / 1e6, multiplicity, vectors.length]
))

describe('eigen', () => {
  it('gives ±i for a quarter turn', () => {
    const result = checkedEigen([[0, -1], [1, 0]])
    expect(result.hasComplex).toBe(true)
    expect(result.values.map(entry => entry.value)).toEqual([{ re: 0, im: 1 }, { re: 0, im: -1 }])
    expect(result.values.map(entry => entry.vectors.length)).toEqual([1, 1])
  })

  it('reports a shear as defective', () => {
    const result = checkedEigen([[1, 1], [0, 1]])
    expect(result.defective).toBe(true)
    expect(summary(result)).toEqual([[1, 2, 1]])
  })

  it('gives two vectors for 2I and for the zero matrix', () => {
    expect(summary(checkedEigen([[2, 0], [0, 2]]))).toEqual([[2, 2, 2]])
    expect(summary(checkedEigen([[0, 0], [0, 0]]))).toEqual([[0, 2, 2]])
  })

  it('merges a triple root that comes back split', () => {
    const result = checkedEigen([[0, 1, 0], [0, 0, 1], [1, -3, 3]])
    expect(result.hasComplex).toBe(false)
    expect(result.defective).toBe(true)
    expect(summary(result)).toEqual([[1, 3, 1]])
  })

  it('finds a defective double root beside a single one', () => {
    const result = checkedEigen([[5, 4, 2], [0, 1, -1], [-1, -1, 3]])
    expect(result.defective).toBe(true)
    expect(summary(result)).toEqual([[1, 1, 1], [4, 2, 1]])
  })

  it('keeps close but different values apart', () => {
    expect(summary(checkedEigen([[1, 0], [0, 1.0005]]))).toEqual([[1, 1, 1], [1.0005, 1, 1]])
  })

  it('handles singular, mixed and large matrices', () => {
    expect(checkedEigen(COUNTING).values.map(entry => entry.vectors.length)).toEqual([1, 1, 1])
    expect(checkedEigen([[0, -1, 0], [1, 0, 0], [0, 0, 1]]).hasComplex).toBe(true)
    expect(checkedEigen([[1e6, 2e6], [3e6, 4e6]]).values).toHaveLength(2)
    expect(summary(checkedEigen([[3]]))).toEqual([[3, 1, 1]])
  })

  it('keeps three evenly spaced close values apart', () => {
    const result = checkedEigen([[1, 0, 0], [0, 1.00025, 0], [0, 0, 1.0005]])
    expect(result.defective).toBe(false)
    expect(summary(result)).toEqual([[1, 1, 1], [1.00025, 1, 1], [1.0005, 1, 1]])
  })

  // mathjs only converges on these after a change of basis.
  it('solves a cycle of three', () => {
    const { values } = checkedEigen([[0, 0, 1], [1, 0, 0], [0, 1, 0]])
    const half = Math.sqrt(3) / 2
    expectClose(values.slice(0, 2).map(({ value }) => [value.re, value.im]), [[-0.5, half], [-0.5, -half]])
    expect(values[2].value).toBeCloseTo(1, 9)
    expectClose(values[2].vectors, [Array(3).fill(1 / Math.sqrt(3))])
  })

  it('solves a cycle of four', () => {
    const { values } = checkedEigen([[0, 0, 0, 1], [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]])
    const parts = values.map(({ value }) => (typeof value === 'number' ? [value, 0] : [value.re, value.im]))
    expectClose(parts, [[-1, 0], [0, 1], [0, -1], [1, 0]])
    expect(values.map(entry => entry.vectors.length)).toEqual([1, 1, 1, 1])
  })
})

describe('blend', () => {
  it('goes from the identity to the matrix', () => {
    expect(blend(A, 0)).toEqual(identity(2))
    expect(blend(A, 1)).toEqual(A)
    expect(blend(A, 0.5)).toEqual([[1, 1], [1.5, 2.5]])
  })
})

describe('widely different sizes', () => {
  const uneven = [[1e6, 0], [0, 1e-7]]

  it('keeps real small results', () => {
    expect(determinant(uneven).value).toBeCloseTo(0.1, 12)
    expect(inverse(uneven).matrix[0][0]).toBe(1e-6)
    expect(inverse(uneven).scale).toBe(0)
    expect(multiply(uneven, uneven).matrix[1][1]).toBeCloseTo(1e-14, 25)
    expect(determinant([[1e-8, 0], [0, 1e-8]]).value).toBeCloseTo(1e-16, 28)
    expect(eigen(uneven).values.map(entry => entry.value)).toEqual([1e-7, 1e6])
  })

  it('turns rounding noise into exact zeros', () => {
    for (const A of [[[1, 2], [2, 4]], [[0.1, 0.2], [0.3, 0.6]]]) {
      expect(determinant(A).value).toBe(0)
      expect(inverse(A).ok).toBe(false)
      expect(eigen(A).values[0].value).toBe(0)
    }
    expect(subtract([[0.3]], [[0.1 + 0.2]]).matrix).toEqual([[0]])
    expect(add([[0.1 + 0.2]], [[-0.3]]).matrix).toEqual([[0]])
    expect(multiply([[0.1, -0.3]], [[3], [1]]).matrix).toEqual([[0]])
    expect(solve([[1, 0], [1, 1]], [0.1 + 0.2, 0.3]).solution[1]).toBe(0)
  })

  it('keeps exact differences between large numbers', () => {
    expect(add([[1000000000000]], [[-999999999999]]).matrix).toEqual([[1]])
    expect(subtract([[1000000000001]], [[1000000000000]]).matrix).toEqual([[1]])
    expect(multiply([[1000000, -1]], [[1000000], [999999999999]]).matrix).toEqual([[1]])
    expect(subtract([[1000000000001.5]], [[1000000000000]]).matrix).toEqual([[1.5]])
    expect(subtract([[1e15 + 0.5]], [[1e15]]).matrix).toEqual([[0.5]])
    expect(solve([[1, 0], [1, 1]], [1000000000000.5, 1000000000001.5]).solution[1]).toBe(1)
  })

  it.each([
    [[[1e15, 1]]],
    [[[1e15, 0.5]]],
    [[[1e20, 1e-20]]],
  ])('never takes a typed value in %j for noise', A => {
    const zeros = [[0, 0]]
    expect(transpose(A).matrix).toEqual([[A[0][0]], [A[0][1]]])
    expect(add(A, zeros).matrix).toEqual(A)
    expect(subtract(A, zeros).matrix).toEqual(A)
    expect(scale(1, A).matrix).toEqual(A)
    expect(multiply([[1]], A).matrix).toEqual(A)
    expect(reduce(transpose(A).matrix).rank).toBe(1)
    expect(solve([[1, 0], [0, 1]], A[0]).solution).toEqual(A[0])
    const diagonal = [[A[0][0], 0], [0, A[0][1]]]
    expect(inverse(diagonal).matrix[1][1]).toBe(1 / A[0][1])
    expect(determinant(diagonal).value).toBeCloseTo(A[0][0] * A[0][1], 6)
    expect(eigen(diagonal).values.map(entry => entry.value)).toEqual([A[0][1], A[0][0]])
  })

  it.each([
    [[[-4, -4, 1, -9], [-3, 3, 7, 6], [-7, -2, 5, -5], [4, -7, -4, 1]]],
    [[[-3, -9, 8, -5, -3], [-6, 0, 4, -5, 3], [-6, 8, -9, -5, 2], [-6, 1, 4, -2, -7], [3, -4, 7, 8, -1]]],
    [[[-7, 1, 6, 8, 9], [-5, 7, 7, 4, -8], [0, -8, -3, 7, -5], [-9, 4, -4, 4, -2], [-3, -7, 7, 3, 3]]],
  ])('finds every eigenvalue and vector of %j', matrix => {
    const { values } = checkedEigen(matrix)
    expect(values.flatMap(entry => entry.vectors)).toHaveLength(matrix.length)
  })
})
