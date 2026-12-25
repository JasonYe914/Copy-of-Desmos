import { findCrossing } from '../shared/curves.js'

// Both builders return unindexed triangles as { positions, normals }, three numbers per vertex.

const MAX_SPLITS = 4
const MAX_CELLS = 20000
const EDGE_STEPS = 20
// How many times an interval that isn't straight is halved before it is bisected to look for a jump
const BREAK_SPLITS = 2
// Uneven, so that sample points are less likely to fall in step with a repeating function
const SPLIT = 0.382
const BREAK_STEPS = 10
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
  // Cells are placed on the lattice of the smallest possible cell, so neighbours share their corners.
  const size = 2 ** MAX_SPLITS
  const last = divisions * size
  const spacing = (2 * range) / last
  const nudge = range * 1e-5
  // Heights closer than this to a straight line count as straight.
  const straight = range / 100

  const vertices = new Map()
  function vertex(column, row) {
    const key = column * (last + 1) + row
    if (!vertices.has(key)) {
      const x = -range + column * spacing
      const y = -range + row * spacing
      vertices.set(key, [x, y, f(x, y)])
    }
    return vertices.get(key)
  }

  // Looks backwards as well, because one side may be outside the domain.
  function slope(along, z) {
    const forward = (along(nudge) - z) / nudge
    return Number.isFinite(forward) ? forward : (z - along(-nudge)) / nudge
  }

  const normals = new Map()
  function normalAt(point) {
    if (!normals.has(point)) {
      const [x, y] = point
      const z = f(x, y)
      normals.set(point, normalise([-slope(n => f(x + n, y), z), -slope(n => f(x, y + n), z), 1]))
    }
    return normals.get(point)
  }

  function addPolygon(corners) {
    const polygon = clip(clip(corners, 1, range), -1, range)
    for (let i = 2; i < polygon.length; i++) {
      const triangle = [polygon[0], polygon[i - 1], polygon[i]]
      const faceNormal = normalise(cross(subtract(triangle[1], triangle[0]), subtract(triangle[2], triangle[0])))
      if (faceNormal) mesh.add(triangle, triangle.map(point => normalAt(point) ?? faceNormal))
    }
  }

  // Only what is inside the box matters. Flattening the rest keeps steep curves such as exp(x) from looking broken.
  const flatten = z => Math.min(Math.max(z, -2 * range), 2 * range)

  // Like findBreak, but it gives up much sooner: across a jump or pole the change doesn't shrink.
  function jumps(g, start, startValue, end, endValue) {
    const change = Math.abs(endValue - startValue)
    if (change <= straight) return false
    for (let i = 0; i < BREAK_STEPS; i++) {
      const middle = (start + end) / 2
      const value = g(middle)
      if (!Number.isFinite(value)) return true
      if (Math.abs(value - startValue) > Math.abs(endValue - value)) {
        end = middle
        endValue = value
      } else {
        start = middle
        startValue = value
      }
      if (Math.abs(endValue - startValue) < change * 0.1) return false
    }
    return Math.abs(endValue - startValue) > change * 0.5
  }

  // A point that shoots out of the box, far from the straight line, is a spike between the two ends.
  // Flattening would make it look continuous.
  const isSpike = (value, chord) => Math.abs(value) > range && Math.abs(value - chord) > range / 2

  function isBroken(g, start, startValue, end, endValue, splits) {
    const middle = start + (end - start) * SPLIT
    const value = g(middle)
    const chord = startValue + (endValue - startValue) * SPLIT
    if (!Number.isFinite(value) || isSpike(value, chord)) return true
    if (Math.abs(value - chord) <= straight) return false
    if (splits > 0) {
      return isBroken(g, start, startValue, middle, value, splits - 1)
        || isBroken(g, middle, value, end, endValue, splits - 1)
    }
    return jumps(g, start, startValue, middle, value) || jumps(g, middle, value, end, endValue)
  }

  // Whether there is a jump or pole on the way between two vertices. The ends alone can't tell, because
  // the height on both sides of a pole may be nearly the same, so points in between are looked at too.
  // Neighbouring cells share edges, so each one is checked once.
  const breaks = new Map()
  function hasBreak(from, to) {
    const key = `${from[0]} ${from[1]} ${to[0]} ${to[1]}`
    if (!breaks.has(key)) {
      const g = t => flatten(f(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t))
      const start = flatten(from[2])
      const end = flatten(to[2])
      const middle = g(SPLIT)
      // Halved before the first test, so that one point in line by chance can't hide a pole.
      breaks.set(key, !Number.isFinite(middle) || isSpike(middle, start + (end - start) * SPLIT)
        || isBroken(g, 0, start, SPLIT, middle, BREAK_SPLITS)
        || isBroken(g, SPLIT, middle, 1, end, BREAK_SPLITS))
    }
    return breaks.get(key)
  }

  // The last point of the domain on the way from a corner inside it to one outside.
  function domainEdge(inside, outside) {
    let near = inside
    let far = outside
    for (let i = 0; i < EDGE_STEPS; i++) {
      const [x, y] = mix(near, far, 0.5)
      const z = f(x, y)
      if (Number.isFinite(z)) near = [x, y, z]
      else far = [x, y, z]
    }
    return near
  }

  // For a cell that the edge of the domain runs through
  function addDomainPart(corners) {
    // An infinite value is a pole, and drawing up to one would leave a wall.
    if (corners.some(([, , z]) => z === Infinity || z === -Infinity)) return
    const polygon = []
    for (let k = 0; k < 4; k++) {
      const from = corners[k]
      const to = corners[(k + 1) % 4]
      const fromInside = Number.isFinite(from[2])
      const toInside = Number.isFinite(to[2])
      let side = [from, to]
      if (fromInside !== toInside) {
        const edge = domainEdge(fromInside ? from : to, fromInside ? to : from)
        side = fromInside ? [from, edge] : [edge, to]
      } else if (!fromInside) {
        continue
      }
      if (hasBreak(...side)) return
      if (fromInside) polygon.push(from)
      if (fromInside !== toInside) polygon.push(fromInside ? side[1] : side[0])
    }
    addPolygon(polygon)
  }

  // The vertices that finer neighbours have made along one side of a cell, from one end to the other.
  function between(fromColumn, fromRow, toColumn, toRow) {
    if (Math.abs(toColumn - fromColumn) + Math.abs(toRow - fromRow) < 2) return []
    const column = (fromColumn + toColumn) / 2
    const row = (fromRow + toRow) / 2
    const middle = vertices.get(column * (last + 1) + row)
    if (!middle) return []
    return [...between(fromColumn, fromRow, column, row), middle, ...between(column, row, toColumn, toRow)]
  }

  // Taking in the neighbours' vertices leaves no cracks between cells of different sizes.
  function addWholeCell({ column, row, width }) {
    const places = [[column, row], [column + width, row], [column + width, row + width], [column, row + width]]
    const outline = places.flatMap((place, k) => [vertex(...place), ...between(...place, ...places[(k + 1) % 4])])
      .filter(point => Number.isFinite(point[2]))
    if (outline.length === 4) {
      addPolygon([outline[0], outline[1], outline[2]])
      addPolygon([outline[0], outline[2], outline[3]])
      return
    }
    const x = -range + (column + width / 2) * spacing
    const y = -range + (row + width / 2) * spacing
    const centre = [x, y, f(x, y)]
    if (!Number.isFinite(centre[2])) return
    outline.forEach((point, k) => addPolygon([centre, point, outline[(k + 1) % outline.length]]))
  }

  const wholeCells = []
  const cells = []
  for (let row = 0; row < divisions; row++) {
    for (let column = 0; column < divisions; column++) {
      cells.push({ column: column * size, row: row * size, width: size })
    }
  }

  // The list grows while it is read, so every cell is handled before any of its quarters.
  for (let i = 0; i < cells.length; i++) {
    const { column, row, width } = cells[i]
    const corners = [
      vertex(column, row), vertex(column + width, row),
      vertex(column + width, row + width), vertex(column, row + width),
    ]
    const allFinite = corners.every(corner => Number.isFinite(corner[2]))

    // The diagonals catch a pole that runs through the cell without crossing its sides twice.
    const sides = [[0, 1], [1, 2], [3, 2], [0, 3], [0, 2], [1, 3]]
    if (allFinite && !sides.some(([from, to]) => hasBreak(corners[from], corners[to]))) {
      // Drawn at the end, when it is known how finely the neighbours were split
      wholeCells.push(cells[i])
      continue
    }

    // A cell wholly outside the domain isn't split, or those would use up the limit meant for its edge.
    const outside = !corners.some(corner => Number.isFinite(corner[2]))
      && !Number.isFinite(f((corners[0][0] + corners[2][0]) / 2, (corners[0][1] + corners[2][1]) / 2))
    if (outside) continue
    if (width === 1 || cells.length + 4 > MAX_CELLS) {
      if (!allFinite) addDomainPart(corners)
      continue
    }
    const half = width / 2
    for (const right of [0, half]) {
      for (const up of [0, half]) cells.push({ column: column + right, row: row + up, width: half })
    }
  }
  wholeCells.forEach(addWholeCell)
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
  const strides = [1, count, count * count]

  // From the neighbouring grid values, which needs no more evaluations. Null if one of them isn't finite.
  const gridGradients = new Map()
  function gridGradient(node) {
    if (!gridGradients.has(node)) {
      const slopes = strides.map(stride => {
        const position = Math.floor(node / stride) % count
        const before = position > 0 ? 1 : 0
        const after = position < divisions ? 1 : 0
        return (values[node + after * stride] - values[node - before * stride]) / ((before + after) * step)
      })
      gridGradients.set(node, slopes.every(Number.isFinite) ? slopes : null)
    }
    return gridGradients.get(node)
  }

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
      const [x, y, z] = points[low]
      const [toX, toY, toZ] = points[high]
      const along = t => F(x + (toX - x) * t, y + (toY - y) * t, z + (toZ - z) * t)
      // 8 halvings place a vertex within a 500th of an edge.
      const t = findCrossing(along, values[low], values[high], 8)
      let found = null
      if (t !== null) {
        const point = mix(points[low], points[high], t)
        const ends = [gridGradient(low), gridGradient(high)]
        found = { point, normal: ends[0] && ends[1] ? normalise(mix(...ends, t)) : gradient(point) }
      }
      crossings.set(key, found)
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
