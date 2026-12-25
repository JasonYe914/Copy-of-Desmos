import { findBreak, findCrossing } from '../shared/curves.js'

// Both builders return unindexed triangles as { positions, normals }, three numbers per vertex.

const MAX_SPLITS = 4
const MAX_CELLS = 60000
// The six tetrahedra around a cube's diagonal. In a corner number, bit 0 is x, bit 1 is y and bit 2 is z.
const TETRAHEDRA = [[0, 1, 3, 7], [0, 3, 2, 7], [0, 2, 6, 7], [0, 6, 4, 7], [0, 4, 5, 7], [0, 5, 1, 7]]

const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t)

// The vector at unit length, or null if it has no direction.
function normalise(vector) {
  const length = Math.hypot(...vector)
  if (!(length > 0 && length < Infinity)) return null
  return vector.map(value => value / length)
}

function createMesh() {
  const positions = []
  const normals = []
  return {
    add(corners, cornerNormals) {
      corners.forEach((corner, i) => {
        positions.push(...corner)
        normals.push(...cornerNormals[i])
      })
    },
    finish: () => ({ positions: new Float32Array(positions), normals: new Float32Array(normals) }),
  }
}

// Keeps the part of a polygon where sign * z <= limit.
function clip(polygon, sign, limit) {
  return polygon.flatMap((from, i) => {
    const to = polygon[(i + 1) % polygon.length]
    const fromInside = sign * from[2] <= limit
    const kept = fromInside ? [from] : []
    if (fromInside !== (sign * to[2] <= limit)) {
      const point = mix(from, to, (sign * limit - from[2]) / (to[2] - from[2]))
      point[2] = sign * limit
      kept.push(point)
    }
    return kept
  })
}

export function buildSurface(f, range, divisions = 64) {
  const mesh = createMesh()
  const step = (2 * range) / divisions
  const nudge = range * 1e-5
  // An edge that changes height by more than this is checked for being a jump.
  const steep = range / 2

  function normalAt(x, y) {
    const slopeX = (f(x + nudge, y) - f(x - nudge, y)) / (2 * nudge)
    const slopeY = (f(x, y + nudge) - f(x, y - nudge)) / (2 * nudge)
    return normalise([-slopeX, -slopeY, 1])
  }

  function addTriangle(corners) {
    const polygon = clip(clip(corners, 1, range), -1, range)
    for (let i = 2; i < polygon.length; i++) {
      const triangle = [polygon[0], polygon[i - 1], polygon[i]]
      const faceNormal = normalise(cross(subtract(triangle[1], triangle[0]), subtract(triangle[2], triangle[0])))
      if (faceNormal) mesh.add(triangle, triangle.map(([x, y]) => normalAt(x, y) ?? faceNormal))
    }
  }

  function hasBreak(from, to) {
    if (Math.abs(to[2] - from[2]) <= steep) return false
    const along = from[1] === to[1] ? 0 : 1
    const onEdge = along === 0 ? x => f(x, from[1]) : y => f(from[0], y)
    return findBreak(onEdge, from[along], from[2], to[along], to[2]) !== null
  }

  const cells = []
  for (let row = 0; row < divisions; row++) {
    for (let column = 0; column < divisions; column++) {
      const x = -range + column * step
      const y = -range + row * step
      cells.push({ x0: x, y0: y, x1: x + step, y1: y + step, splits: 0 })
    }
  }

  // The list grows while it is read, so every cell is handled before any of its quarters.
  for (let i = 0; i < cells.length; i++) {
    const { x0, y0, x1, y1, splits } = cells[i]
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [x, y, f(x, y)])
    const allFinite = corners.every(corner => Number.isFinite(corner[2]))

    if (allFinite && !corners.some((corner, k) => hasBreak(corner, corners[(k + 1) % 4]))) {
      addTriangle([corners[0], corners[1], corners[2]])
      addTriangle([corners[0], corners[2], corners[3]])
      continue
    }

    const xMiddle = (x0 + x1) / 2
    const yMiddle = (y0 + y1) / 2
    // A cell wholly outside the domain isn't split, or those would use up the limit meant for its edge.
    const outside = !corners.some(corner => Number.isFinite(corner[2])) && !Number.isFinite(f(xMiddle, yMiddle))
    if (outside || splits === MAX_SPLITS || cells.length + 4 > MAX_CELLS) continue
    for (const [left, right] of [[x0, xMiddle], [xMiddle, x1]]) {
      for (const [bottom, top] of [[y0, yMiddle], [yMiddle, y1]]) {
        cells.push({ x0: left, y0: bottom, x1: right, y1: top, splits: splits + 1 })
      }
    }
  }
  return mesh.finish()
}

// 32 divisions rather than more, so that typing an implicit equation stays responsive.
export function buildImplicitSurface(F, range, divisions = 32) {
  const mesh = createMesh()
  const count = divisions + 1
  const step = (2 * range) / divisions
  const nudge = range * 1e-5
  const coordinate = i => -range + i * step

  const points = []
  for (let k = 0; k < count; k++) {
    for (let j = 0; j < count; j++) {
      for (let i = 0; i < count; i++) points.push([coordinate(i), coordinate(j), coordinate(k)])
    }
  }
  const values = points.map(point => F(...point))

  function gradient([x, y, z]) {
    return normalise([
      F(x + nudge, y, z) - F(x - nudge, y, z),
      F(x, y + nudge, z) - F(x, y - nudge, z),
      F(x, y, z + nudge) - F(x, y, z - nudge),
    ])
  }

  // Neighbouring tetrahedra share edges, so each edge is solved once.
  const crossings = new Map()
  function crossing(a, b) {
    const [low, high] = a < b ? [a, b] : [b, a]
    const key = low * points.length + high
    if (!crossings.has(key)) {
      const at = t => mix(points[low], points[high], t)
      const t = findCrossing(position => F(...at(position)), values[low], values[high], 12)
      crossings.set(key, t === null ? null : { point: at(t), normal: gradient(at(t)) })
    }
    return crossings.get(key)
  }

  function addTriangle(vertices) {
    let [a, b, c] = vertices
    let faceNormal = normalise(cross(subtract(b.point, a.point), subtract(c.point, a.point)))
    if (!faceNormal) return
    // The corners' gradients say which side is the front, without evaluating F again.
    const outward = [0, 1, 2].map(axis => vertices.reduce((total, vertex) => total + (vertex.normal?.[axis] ?? 0), 0))
    if (dot(faceNormal, outward) < 0) {
      ;[b, c] = [c, b]
      faceNormal = faceNormal.map(value => -value)
    }
    mesh.add([a.point, b.point, c.point], [a, b, c].map(vertex => vertex.normal ?? faceNormal))
  }

  function addTetrahedron(corners) {
    if (!corners.every(corner => Number.isFinite(values[corner]))) return
    const above = corners.filter(corner => values[corner] >= 0)
    const below = corners.filter(corner => values[corner] < 0)
    if (above.length === 0 || below.length === 0) return

    // The crossed edges, in order around the triangle or four-sided piece
    let edges
    if (above.length === 2) {
      const [a, b] = above
      const [c, d] = below
      edges = [[a, c], [a, d], [b, d], [b, c]]
    } else {
      const [alone] = above.length === 1 ? above : below
      edges = (above.length === 1 ? below : above).map(other => [alone, other])
    }
    const vertices = edges.map(([from, to]) => crossing(from, to))
    if (vertices.includes(null)) return
    for (let i = 2; i < vertices.length; i++) addTriangle([vertices[0], vertices[i - 1], vertices[i]])
  }

  const offsets = Array.from({ length: 8 }, (_, corner) =>
    (corner & 1) + ((corner >> 1) & 1) * count + ((corner >> 2) & 1) * count * count)

  for (let k = 0; k < divisions; k++) {
    for (let j = 0; j < divisions; j++) {
      for (let i = 0; i < divisions; i++) {
        const origin = i + j * count + k * count * count
        for (const tetrahedron of TETRAHEDRA) addTetrahedron(tetrahedron.map(corner => origin + offsets[corner]))
      }
    }
  }
  return mesh.finish()
}
