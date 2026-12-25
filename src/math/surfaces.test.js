import { describe, expect, it } from 'vitest'
import { buildImplicitSurface, buildSurface } from './surfaces.js'

function triangles({ positions, normals }) {
  const vertex = (array, i) => [array[i * 3], array[i * 3 + 1], array[i * 3 + 2]]
  return Array.from({ length: positions.length / 9 }, (_, t) => ({
    corners: [0, 1, 2].map(k => vertex(positions, t * 3 + k)),
    normals: [0, 1, 2].map(k => vertex(normals, t * 3 + k)),
  }))
}

function faceCross([a, b, c]) {
  const u = b.map((value, i) => value - a[i])
  const v = c.map((value, i) => value - a[i])
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
}

const area = list => list.reduce((total, { corners }) => total + Math.hypot(...faceCross(corners)) / 2, 0)
const largestSize = mesh => mesh.positions.reduce((most, value) => Math.max(most, Math.abs(value)), 0)
const spansBothSigns = values => Math.min(...values) < 0 && Math.max(...values) > 0

describe('buildSurface', () => {
  it.each([
    ['plane', (x, y) => x / 2 + y / 4],
    ['paraboloid', (x, y) => x * x + y * y],
  ])('keeps %s vertices on the surface and inside the box', (_, f) => {
    const mesh = buildSurface(f, 5)
    expect(mesh.positions.length).toBeGreaterThan(0)
    expect(mesh.normals.length).toBe(mesh.positions.length)
    expect(largestSize(mesh)).toBeLessThanOrEqual(5)
    for (const { corners } of triangles(mesh)) {
      for (const [x, y, z] of corners) {
        // Vertices where the box cuts a triangle lie on a straight edge, slightly off the curve.
        expect(Math.abs(z - f(x, y))).toBeLessThan(Math.abs(z) === 5 ? 0.05 : 1e-5)
      }
      // Anticlockwise seen from above
      expect(faceCross(corners)[2]).toBeGreaterThanOrEqual(0)
    }
  })

  it('covers the whole square for a flat surface', () => {
    expect(area(triangles(buildSurface(() => 1, 5)))).toBeCloseTo(100, 3)
  })

  it('does not join the branches of 1/(xy)', () => {
    const mesh = buildSurface((x, y) => 1 / (x * y), 5)
    expect(mesh.positions.length).toBeGreaterThan(0)
    expect(largestSize(mesh)).toBeLessThanOrEqual(5)
    for (const { corners } of triangles(mesh)) {
      for (const axis of [0, 1]) expect(spansBothSigns(corners.map(corner => corner[axis]))).toBe(false)
      expect(spansBothSigns(corners.map(corner => corner[2]))).toBe(false)
    }
  })

  it('leaves no wall at a jump off the grid lines', () => {
    const mesh = buildSurface(x => (x < 0.3 ? -4 : 4), 5)
    for (const { corners } of triangles(mesh)) expect(spansBothSigns(corners.map(corner => corner[2]))).toBe(false)
  })

  it('takes a dome down to its rim without NaN', () => {
    const mesh = buildSurface((x, y) => Math.sqrt(9 - x * x - y * y), 5)
    expect(mesh.positions.every(Number.isFinite)).toBe(true)
    expect(mesh.normals.every(Number.isFinite)).toBe(true)

    // The lowest height reached in each 2 degree slice around the rim
    const lowest = Array(180).fill(Infinity)
    for (const { corners } of triangles(mesh)) {
      for (const [x, y, z] of corners) {
        expect(Math.hypot(x, y)).toBeLessThanOrEqual(3 + 1e-6)
        const slice = Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 180) % 180
        lowest[slice] = Math.min(lowest[slice], z)
      }
    }
    expect(Math.max(...lowest)).toBeLessThan(0.05)
  })
})

// How many triangles have points on both sides of a pole. branch(x, y) changes only across one.
function wallCount(mesh, branch) {
  const steps = 8
  return triangles(mesh).filter(({ corners: [a, b, c] }) => {
    const branches = new Set()
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; i + j <= steps; j++) {
        const [x, y] = [0, 1].map(axis => a[axis] + ((b[axis] - a[axis]) * i + (c[axis] - a[axis]) * j) / steps)
        branches.add(branch(x, y))
      }
    }
    return branches.size > 1
  }).length
}

const tanBranch = angle => Math.floor(angle / Math.PI + 0.5)

describe('buildSurface near poles', () => {
  it.each([
    ['tan(x)', 20, x => Math.tan(x), x => tanBranch(x)],
    ['tan(x+y)', 20, (x, y) => Math.tan(x + y), (x, y) => tanBranch(x + y)],
    ['tan(xy)', 10, (x, y) => Math.tan(x * y), (x, y) => tanBranch(x * y)],
    ['tan(xy)', 20, (x, y) => Math.tan(x * y), (x, y) => tanBranch(x * y)],
    ['1/(x^2+y^2-4)', 10, (x, y) => 1 / (x * x + y * y - 4), (x, y) => Math.sign(x * x + y * y - 4)],
    ['1/(x^2+y^2-4)', 20, (x, y) => 1 / (x * x + y * y - 4), (x, y) => Math.sign(x * x + y * y - 4)],
    ['1/(xy)', 5, (x, y) => 1 / (x * y), (x, y) => `${x > 0} ${y > 0}`],
    ['1/(xy)', 50, (x, y) => 1 / (x * y), (x, y) => `${x > 0} ${y > 0}`],
    // Poles with the same sign on both sides, and two poles close together
    ['1/(x-0.3)^2', 20, x => 1 / (x - 0.3) ** 2, x => x > 0.3],
    ['1/((x-0.31)(x-0.33))', 50, x => 1 / ((x - 0.31) * (x - 0.33)), x => `${x > 0.31} ${x > 0.33}`],
  ])('has no wall in %s at range %i', (_, range, f, branch) => {
    const mesh = buildSurface(f, range)
    expect(mesh.positions.length).toBeGreaterThan(0)
    expect(wallCount(mesh, branch)).toBe(0)
  })

  it.each([
    ['x^3', 20, x => x ** 3],
    ['x^2 y', 20, (x, y) => x * x * y],
    ['exp(x)', 10, x => Math.exp(x)],
    ['sin(5x)', 10, x => Math.sin(5 * x)],
  ])('leaves no holes in %s at range %i', (_, range, f) => {
    // The share of the floor that is under or over a part of the surface inside the box
    const samples = 1000
    let inside = 0
    for (let i = 0; i < samples; i++) {
      for (let j = 0; j < samples; j++) {
        const [x, y] = [i, j].map(k => -range + ((k + 0.5) / samples) * 2 * range)
        if (Math.abs(f(x, y)) <= range) inside++
      }
    }
    const expected = (inside / samples ** 2) * (2 * range) ** 2
    const shadow = triangles(buildSurface(f, range)).reduce((total, { corners }) => total + faceCross(corners)[2] / 2, 0)
    expect(Math.abs(shadow / expected - 1)).toBeLessThan(0.02)
  })
})

describe('buildImplicitSurface', () => {
  it('builds a sphere with outward normals', () => {
    const mesh = buildImplicitSurface((x, y, z) => x * x + y * y + z * z - 9, 5)
    const list = triangles(mesh)
    for (const { corners, normals } of list) {
      corners.forEach((corner, i) => {
        const radius = Math.hypot(...corner)
        expect(Math.abs(radius - 3)).toBeLessThan(1e-3)
        const along = corner.reduce((total, value, axis) => total + (value / radius) * normals[i][axis], 0)
        expect(along).toBeGreaterThan(0.999)
      })
      const outward = faceCross(corners).reduce((total, value, axis) => total + value * corners[0][axis], 0)
      expect(outward).toBeGreaterThan(0)
    }
    expect(Math.abs(area(list) / (36 * Math.PI) - 1)).toBeLessThan(0.02)
  })

  it('has no wall at the pole of 1/x = z', () => {
    const mesh = buildImplicitSurface((x, y, z) => 1 / x - z, 5)
    expect(mesh.positions.length).toBeGreaterThan(0)
    for (const { corners } of triangles(mesh)) expect(spansBothSigns(corners.map(corner => corner[0]))).toBe(false)
  })
})
