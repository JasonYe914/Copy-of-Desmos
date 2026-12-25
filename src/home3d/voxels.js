// The shapes of the 3D home scene as lists of voxels: whole cells, local to each shape.

export const CELL = 0.2

// Copied from COLOR in scripts/generate-artwork.mjs.
export const PALETTE = {
  surface: '#FFFFFF',
  ink: '#0B2447',
  seaDeep: '#0A4BA8',
  mountainLit: '#2B7CC4',
  snowShade: '#C9E6F2',
  seaMid: '#2B8FCB',
  seaLight: '#52CFDF',
  seaFoam: '#A8E6EC',
  hillCrest: '#A5DDD3',
  teal: '#4FB9AF',
  tealShade: '#1E8F85',
  tealDeep: '#0B7F73',
  sun: '#FFC53D',
  coral: '#F2703C',
  hullShade: '#A93A17',
}

const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
// Land carries on below the sea so that the waves never show its base.
const LAND_FLOOR = -1.6

function wrap(value, length) {
  return ((value % length) + length) % length
}

export function isDithered(x, y, level) {
  return level > (BAYER[wrap(y, 4)][wrap(x, 4)] + 0.5) / 16
}

export function hillHeight(x, z) {
  return 3 - (x * x + z * z) / 9
}

export function mountainHeight(x, z) {
  return 6 - Math.abs(x) - Math.abs(z)
}

export function waveHeight(x, z, time, amplitude) {
  return amplitude * Math.exp(z / 6) * Math.sin((Math.PI * (x - z + time)) / 3)
}

// Columns as tall as the equation says, keeping only the voxels that can be seen.
// The top face of the voxel at cell y is at (y + 1) * CELL.
function createHeightField(heightAt, radius, floor, colorAt) {
  const reach = Math.ceil(radius / CELL)
  const floorCells = Math.round(floor / CELL)
  const topAt = (x, z) => Math.max(Math.round(heightAt(x * CELL, z * CELL) / CELL), floorCells)
  const voxels = []
  for (let x = -reach; x <= reach; x++) {
    for (let z = -reach; z <= reach; z++) {
      const top = topAt(x, z)
      if (top === floorCells) continue
      const lowestNeighbour = Math.min(topAt(x - 1, z), topAt(x + 1, z), topAt(x, z - 1), topAt(x, z + 1))
      for (let y = Math.min(lowestNeighbour, top - 1); y < top; y++) {
        voxels.push({ x, y, z, color: colorAt(x, y, z) })
      }
    }
  }
  return voxels
}

// The same light crest and dithered shading as the flat hills.
function hillColors(summit, shade) {
  const summitCells = Math.round(summit / CELL)
  return (x, y) => {
    if (y >= summitCells - 1) return PALETTE.hillCrest
    const depth = ((summitCells - y) / summitCells) * 0.9 - 0.1
    // Dithered as seen from the front, like the flat art.
    return isDithered(x, y, depth) ? shade : PALETTE.teal
  }
}

export function createHillVoxels() {
  return createHeightField(hillHeight, 6.6, LAND_FLOOR, hillColors(3, PALETTE.tealDeep))
}

export function createSmallHillVoxels() {
  const heightAt = (x, z) => 1.6 - (x * x + z * z) / 18
  return createHeightField(heightAt, 7.8, LAND_FLOOR, hillColors(1.6, PALETTE.tealShade))
}

export function createBellHillVoxels() {
  const heightAt = (x, z) => 2 * Math.exp(-(x * x + z * z) / 16)
  // A bell never reaches zero, so it is cut off just above the calm water.
  return createHeightField(heightAt, 7, 0.2, hillColors(2, PALETTE.tealShade))
}

const SNOW_LINE = [0, 1, 2, 1, 0, -1, 0, 1, 2, 3, 2, 1, 0, -1]

function createPyramid(peak) {
  const peakCells = Math.round(peak / CELL)
  const colorAt = (x, y, z) => {
    const isLit = x <= 0
    const isSnow = y + 1 >= peakCells - 8 + SNOW_LINE[wrap(x + z, SNOW_LINE.length)]
    if (isSnow) return isLit ? PALETTE.surface : PALETTE.snowShade
    return isLit ? PALETTE.mountainLit : PALETTE.seaDeep
  }
  const heightAt = (x, z) => peak - Math.abs(x) - Math.abs(z)
  return createHeightField(heightAt, peak - LAND_FLOOR, LAND_FLOOR, colorAt)
}

export function createMountainVoxels() {
  return createPyramid(mountainHeight(0, 0))
}

export function createPeakVoxels(height) {
  return createPyramid(height)
}

// Yellow fading to coral in three clean steps. A fine dither turns to noise on a curved surface.
function isSunCoral(x, y, depth) {
  if (depth > 0.72) return true
  if (depth > 0.58) return (x + y) % 2 === 0
  return depth > 0.44 && x % 2 === 0 && y % 2 === 0
}

// A sphere of radius 3, hollow, with voxels centred on their cells.
export function createSunVoxels() {
  const radius = 3 / CELL
  const isInside = (x, y, z) => x * x + y * y + z * z <= (radius + 0.4) ** 2
  const reach = Math.ceil(radius)
  const voxels = []
  for (let x = -reach; x <= reach; x++) {
    for (let y = -reach; y <= reach; y++) {
      for (let z = -reach; z <= reach; z++) {
        if (!isInside(x, y, z)) continue
        const isSurface = !(isInside(x - 1, y, z) && isInside(x + 1, y, z) && isInside(x, y - 1, z) &&
          isInside(x, y + 1, z) && isInside(x, y, z - 1) && isInside(x, y, z + 1))
        if (!isSurface) continue
        const depth = (radius - y) / (2 * radius)
        voxels.push({ x, y, z, color: isSunCoral(x, y, depth) ? PALETTE.coral : PALETTE.sun })
      }
    }
  }
  return voxels
}

// Each span is one row of a cloud, from the bottom up.
export function createCloudVoxels(spans) {
  const middle = Math.round(spans[0][1] / 2)
  return spans.flatMap(([from, to], row) => {
    const voxels = []
    for (let column = from; column < to; column++) {
      // Rounded ends give the cloud some body from the side.
      const thickness = Math.min(2, column - from, to - 1 - column)
      for (let z = -thickness; z <= thickness; z++) {
        voxels.push({ x: column - middle, y: row, z, color: row === 0 ? PALETTE.seaFoam : PALETTE.surface })
      }
    }
    return voxels
  })
}

const SAILBOAT = [
  '......k......',
  '......kw.....',
  '.....wkww....',
  '....wwkwww...',
  '...wwwkwwww..',
  '..wwwwkwwwww.',
  '......k......',
  'rrrrrrrrrrrrr',
  '.rrrrrrrrrrr.',
  '..ddddddddd..',
]

export function createBoatVoxels() {
  const colors = { k: PALETTE.ink, w: PALETTE.surface, r: PALETTE.coral, d: PALETTE.hullShade }
  const voxels = []
  SAILBOAT.forEach((row, rowIndex) => {
    const halfRow = row.replaceAll('.', '').length >> 1
    Array.from(row).forEach((key, column) => {
      if (!colors[key]) return
      const x = column - 6
      const isHull = key === 'r' || key === 'd'
      // The hull narrows towards both ends; the mast and sail are flat.
      const halfDepth = isHull ? Math.min(key === 'd' ? 1 : 2, halfRow - Math.abs(x)) : 0
      for (let z = -halfDepth; z <= halfDepth; z++) {
        voxels.push({ x, y: SAILBOAT.length - 1 - rowIndex, z, color: colors[key] })
      }
    })
  })
  return voxels
}

// The dithered haze above the horizon, thinning as it rises.
export function createHazeVoxels(firstColumn, lastColumn) {
  const voxels = []
  for (let y = 0; y < 26; y++) {
    const density = 0.75 * (1 - y / 26)
    for (let x = firstColumn; x <= lastColumn; x++) {
      if (isDithered(x, y, density)) voxels.push({ x, y, z: 0, color: PALETTE.seaFoam })
    }
  }
  return voxels
}
