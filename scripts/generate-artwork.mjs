// Run with: node scripts/generate-artwork.mjs
// Writes the pixel art in public/art. One grid cell is one viewBox unit.
import { writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ART_DIR = fileURLToPath(new URL('../public/art/', import.meta.url))

const COLOR = {
  surface: '#FFFFFF',
  rule: '#A9CBDA',
  ink: '#0B2447',
  seaDeep: '#0A4BA8',
  seaDeeper: '#083A85',
  mountainLit: '#2B7CC4',
  snowShade: '#C9E6F2',
  seaMid: '#2B8FCB',
  seaLight: '#52CFDF',
  seaLightEdge: '#2FA9BC',
  seaFoam: '#A8E6EC',
  hillCrest: '#A5DDD3',
  teal: '#4FB9AF',
  tealShade: '#1E8F85',
  tealDeep: '#0B7F73',
  sun: '#FFC53D',
  sunDeep: '#E5A315',
  coral: '#F2703C',
  coralDeep: '#C4501F',
  hullShade: '#A93A17',
  purple: '#8A3FB5',
  purpleDeep: '#6A2C8F',
}

// Cells are addressed from the top left; drawing outside the canvas is ignored.
function createCanvas(width, height) {
  const rows = Array.from({ length: height }, () => Array(width).fill(null))

  function set(x, y, color) {
    if (x >= 0 && x < width && y >= 0 && y < height) rows[y][x] = color
  }

  function rect(x, y, rectWidth, rectHeight, color) {
    for (let row = y; row < y + rectHeight; row++) {
      for (let column = x; column < x + rectWidth; column++) set(column, row, color)
    }
  }

  // Fills every cell whose centre passes the test.
  function fillWhere(isInside, color) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (isInside(x + 0.5, y + 0.5)) set(x, y, color)
      }
    }
  }

  return { width, height, rows, set, rect, fillWhere }
}

// Horizontal runs are merged so each colour becomes a single path.
function toSvg({ width, height, rows }) {
  const pathsByColor = {}
  rows.forEach((row, y) => {
    let start = 0
    while (start < width) {
      const color = row[start]
      let end = start + 1
      while (end < width && row[end] === color) end++
      if (color) {
        pathsByColor[color] ??= []
        pathsByColor[color].push(`M${start} ${y}h${end - start}v1h${start - end}z`)
      }
      start = end
    }
  })
  const paths = Object.entries(pathsByColor)
    .map(([color, segments]) => `<path fill="${color}" d="${segments.join('')}"/>`)
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" shape-rendering="crispEdges">${paths}</svg>\n`
}

const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]

function isDithered(x, y, level) {
  return level > (BAYER[y % 4][x % 4] + 0.5) / 16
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

function drawSailboat(canvas, left, top, sailColor) {
  const palette = { k: COLOR.ink, w: sailColor, r: COLOR.coral, d: COLOR.hullShade }
  SAILBOAT.forEach((row, y) => {
    Array.from(row).forEach((key, x) => {
      if (palette[key]) canvas.set(left + x, top + y, palette[key])
    })
  })
}

// The hero is split into layers so that parts of it can move on their own.
// Heights are counted in cells from the bottom edge of the scene.
const SEA_LEVEL = 18

function createLayer(width = 325, height = 70) {
  const canvas = createCanvas(width, height)
  const set = (column, level, color) => canvas.set(column, height - 1 - level, color)
  return { canvas, set }
}

// Haze above the horizon
function drawHaze() {
  const { canvas, set } = createLayer()
  const seaLevel = SEA_LEVEL
  for (let level = seaLevel; level < 44; level++) {
    const density = 0.75 * (1 - (level - seaLevel) / 26)
    for (let column = 0; column < canvas.width; column++) {
      if (isDithered(column, level, density)) set(column, level, COLOR.seaFoam)
    }
  }
  return canvas
}

// A circle. Dithering follows its starting cell in the scene.
function drawSun() {
  const sun = { column: 207, level: 48, radius: 15 }
  const size = 2 * sun.radius + 1
  const { canvas, set } = createLayer(size, size)
  for (let dy = -sun.radius; dy <= sun.radius; dy++) {
    for (let dx = -sun.radius; dx <= sun.radius; dx++) {
      if (dx * dx + dy * dy > (sun.radius + 0.4) ** 2) continue
      const depth = (sun.radius - dy) / (2 * sun.radius)
      const isCoral = isDithered(sun.column + dx, sun.level + dy, depth * 1.5 - 0.45)
      set(sun.radius + dx, sun.radius + dy, isCoral ? COLOR.coral : COLOR.sun)
    }
  }
  return canvas
}

function drawClouds() {
  const { canvas, set } = createLayer()
  const clouds = [
    { column: 236, level: 60, spans: [[0, 22], [0, 22], [2, 20], [5, 15], [7, 12]] },
    { column: 168, level: 57, spans: [[0, 14], [0, 14], [3, 11]] },
    { column: 278, level: 52, spans: [[0, 18], [0, 18], [3, 14], [5, 10]] },
    { column: 30, level: 58, spans: [[0, 18], [0, 18], [3, 14], [5, 10]] },
  ]
  for (const cloud of clouds) {
    cloud.spans.forEach(([from, to], row) => {
      for (let column = from; column < to; column++) {
        set(cloud.column + column, cloud.level + row, row === 0 ? COLOR.seaFoam : COLOR.surface)
      }
    })
  }
  return canvas
}

// Mountains, hills and sea
function drawScene() {
  const { canvas, set } = createLayer()
  const seaLevel = SEA_LEVEL

  // Mountains: absolute values. Later peaks are drawn in front.
  const peaks = [[268, 42], [300, 37], [232, 48], [48, 40], [20, 34], [78, 32]]
  const snowLine = [0, 1, 2, 1, 0, -1, 0, 1, 2, 3, 2, 1, 0, -1]
  for (const [peakColumn, peakLevel] of peaks) {
    for (let column = 0; column < canvas.width; column++) {
      const top = peakLevel - Math.abs(column - peakColumn)
      const offset = (column - peakColumn + 2 * snowLine.length) % snowLine.length
      const snowBottom = peakLevel - 8 + snowLine[offset]
      const isLit = column <= peakColumn
      for (let level = seaLevel; level <= top; level++) {
        if (level >= snowBottom) set(column, level, isLit ? COLOR.surface : COLOR.snowShade)
        else set(column, level, isLit ? COLOR.mountainLit : COLOR.seaDeep)
      }
    }
  }

  // Hills: a bell curve and two parabolas
  const hills = [
    { heightAt: column => 10 * Math.exp(-(((column - 112) / 20) ** 2)), shade: COLOR.tealShade },
    { heightAt: column => 15 - (column - 150) ** 2 / 45, shade: COLOR.tealDeep },
    { heightAt: column => 8 - (column - 286) ** 2 / 90, shade: COLOR.tealShade },
  ]
  for (const { heightAt, shade } of hills) {
    for (let column = 0; column < canvas.width; column++) {
      const height = heightAt(column)
      const top = seaLevel + Math.round(height) - 1
      for (let level = seaLevel; level <= top; level++) {
        const depth = ((top + 1 - level) / height) * 0.9 - 0.1
        if (level === top) set(column, level, COLOR.hillCrest)
        else set(column, level, isDithered(column, level, depth) ? shade : COLOR.teal)
      }
    }
  }

  // Sea, with a sine wave as the nearer swell
  for (let column = 0; column < canvas.width; column++) {
    for (let level = 0; level < seaLevel; level++) set(column, level, COLOR.seaLight)
    if ((column * 13) % 17 < 5) set(column, seaLevel - 2, COLOR.seaFoam)
    const swell = 12.5 + 2.5 * Math.sin((2 * Math.PI * (column + 9)) / 30)
    for (let level = 0; level <= swell; level++) {
      set(column, level, level >= Math.floor(swell) ? COLOR.seaFoam : COLOR.seaMid)
    }
  }

  return canvas
}

// One period of the front wave; it tiles horizontally.
function drawWave() {
  const canvas = createCanvas(30, 15)
  for (let column = 0; column < canvas.width; column++) {
    const crest = Math.round(8 + 5 * Math.sin((2 * Math.PI * column) / 30))
    const top = canvas.height - 1 - crest
    canvas.set(column, top, COLOR.seaLight)
    canvas.rect(column, top + 1, 1, crest, COLOR.seaDeep)
  }
  return canvas
}

function drawBoat() {
  const canvas = createCanvas(SAILBOAT[0].length, SAILBOAT.length)
  drawSailboat(canvas, 0, 0, COLOR.surface)
  return canvas
}

// A square tile with stair-stepped corners and a darker bottom edge.
function createTile(size, insets, fill, edge, edgeDepth) {
  const canvas = createCanvas(size, size)
  for (let y = 0; y < size; y++) {
    const inset = insets[Math.min(y, size - 1 - y)] ?? 0
    canvas.rect(inset, y, size - 2 * inset, 1, fill)
  }
  for (let x = 0; x < size; x++) {
    let bottom = size - 1
    while (!canvas.rows[bottom][x]) bottom--
    canvas.rect(x, bottom - edgeDepth + 1, 1, edgeDepth, edge)
  }
  return canvas
}

const createToolTile = (fill, edge) => createTile(24, [4, 4, 2, 2], fill, edge, 2)

function isInPolygon(x, y, corners) {
  let inside = false
  corners.forEach(([x1, y1], i) => {
    const [x2, y2] = corners[(i + 1) % corners.length]
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)) inside = !inside
  })
  return inside
}

function draw3dIcon() {
  const canvas = createToolTile(COLOR.coral, COLOR.coralDeep)
  const faces = [
    { color: COLOR.surface, corners: [[12, 2], [21, 6.5], [12, 11], [3, 6.5]] },
    { color: COLOR.sun, corners: [[3, 6.5], [12, 11], [12, 21], [3, 16.5]] },
    { color: COLOR.ink, corners: [[12, 11], [21, 6.5], [21, 16.5], [12, 21]] },
  ]
  for (const { color, corners } of faces) {
    canvas.fillWhere((x, y) => isInPolygon(x, y, corners), color)
  }
  return canvas
}

function drawGraphingIcon() {
  const canvas = createToolTile(COLOR.teal, COLOR.tealDeep)
  canvas.rect(11, 2, 2, 18, COLOR.ink)
  canvas.rect(3, 11, 18, 2, COLOR.ink)

  // A cubic, stamped with a 2 by 2 brush
  for (let x = -7; x <= 7; x += 0.1) {
    const y = (x * (x * x - 36)) / 20
    canvas.rect(Math.round(11 + x), Math.round(11 - y), 2, 2, COLOR.surface)
  }

  canvas.rect(10, 10, 4, 4, COLOR.sun)
  return canvas
}

function drawGeometryIcon() {
  const canvas = createToolTile(COLOR.surface, COLOR.rule)
  canvas.fillWhere((x, y) => isInPolygon(x, y, [[5, 4], [20, 19], [5, 19]]), COLOR.purple)
  // Right-angle mark
  canvas.rect(6, 14, 4, 1, COLOR.surface)
  canvas.rect(9, 15, 1, 3, COLOR.surface)
  for (const [x, y] of [[4, 3], [4, 17], [18, 17]]) canvas.rect(x, y, 3, 3, COLOR.ink)
  return canvas
}

function drawMatrixIcon() {
  const canvas = createToolTile(COLOR.sun, COLOR.sunDeep)
  for (const x of [3, 19]) canvas.rect(x, 4, 2, 15, COLOR.ink)
  for (const x of [5, 17]) {
    canvas.rect(x, 4, 2, 2, COLOR.ink)
    canvas.rect(x, 17, 2, 2, COLOR.ink)
  }
  const positions = [7, 11, 15]
  positions.forEach((y, row) => {
    positions.forEach((x, column) => {
      canvas.rect(x, y - 1, 2, 3, row === column ? COLOR.ink : COLOR.surface)
    })
  })
  return canvas
}

function drawFourFunctionIcon() {
  const canvas = createToolTile(COLOR.seaLight, COLOR.seaLightEdge)
  canvas.rect(11, 0, 2, 22, COLOR.surface)
  canvas.rect(0, 11, 24, 2, COLOR.surface)

  // Plus
  canvas.rect(4, 6, 6, 2, COLOR.ink)
  canvas.rect(6, 4, 2, 6, COLOR.ink)
  // Minus
  canvas.rect(14, 6, 6, 2, COLOR.ink)
  // Times
  for (let step = 0; step < 6; step++) {
    canvas.rect(4 + step, 14 + step, 1, 1, COLOR.ink)
    canvas.rect(9 - step, 14 + step, 1, 1, COLOR.ink)
    if (step < 5) {
      canvas.rect(5 + step, 14 + step, 1, 1, COLOR.ink)
      canvas.rect(8 - step, 14 + step, 1, 1, COLOR.ink)
    }
  }
  // Divide
  canvas.rect(16, 13, 2, 2, COLOR.ink)
  canvas.rect(14, 16, 6, 2, COLOR.ink)
  canvas.rect(16, 19, 2, 2, COLOR.ink)
  return canvas
}

// The area under a curve
function drawCalculusIcon() {
  const canvas = createToolTile(COLOR.purple, COLOR.purpleDeep)
  const curveAt = x => 4 + 0.35 * (x - 6) + 0.022 * (x - 6) ** 2
  const axisRow = 18

  for (const left of [6, 10, 14, 18]) {
    const height = Math.round(curveAt(left + 1.5))
    canvas.rect(left, axisRow - height, 3, height, COLOR.sun)
  }

  for (let x = 5; x <= 20; x += 0.1) {
    canvas.rect(Math.round(x), Math.round(axisRow - 3 - curveAt(x)), 2, 2, COLOR.surface)
  }

  canvas.rect(3, 3, 2, 17, COLOR.ink)
  canvas.rect(3, axisRow, 19, 2, COLOR.ink)
  return canvas
}

function drawLogo() {
  const canvas = createTile(16, [2, 1], COLOR.seaDeep, COLOR.seaDeeper, 1)
  canvas.fillWhere((x, y) => (x - 8) ** 2 + (y - 5.5) ** 2 <= 3.6 ** 2, COLOR.sun)
  for (let column = 0; column < canvas.width; column++) {
    const row = Math.round(10.5 - 1.5 * Math.sin((2 * Math.PI * (column + 0.5)) / 8))
    canvas.rect(column, row, 1, 2, COLOR.seaLight)
  }
  return canvas
}

function drawEmptyPlot() {
  const canvas = createCanvas(48, 36)
  const axisColumn = 8
  const axisRow = 27

  // Dashed curve
  for (let column = axisColumn + 2; column < 46; column++) {
    if (column % 4 >= 2) continue
    const row = Math.round(12 + 6 * Math.sin((2 * Math.PI * (column - axisColumn)) / 32))
    canvas.rect(column, row, 1, 2, COLOR.rule)
  }

  canvas.rect(axisColumn, 2, 1, 32, COLOR.ink)
  canvas.rect(2, axisRow, 44, 1, COLOR.ink)
  // Arrowheads
  canvas.rect(axisColumn - 1, 3, 3, 1, COLOR.ink)
  canvas.rect(axisColumn - 2, 4, 5, 1, COLOR.ink)
  canvas.rect(44, axisRow - 1, 1, 3, COLOR.ink)
  canvas.rect(43, axisRow - 2, 1, 5, COLOR.ink)
  // Ticks
  for (let column = axisColumn + 6; column < 42; column += 6) canvas.rect(column, axisRow + 1, 1, 2, COLOR.ink)
  for (let row = axisRow - 6; row > 4; row -= 6) canvas.rect(axisColumn - 2, row, 2, 1, COLOR.ink)

  drawSailboat(canvas, 23, axisRow - SAILBOAT.length, COLOR.seaFoam)
  return canvas
}

const artwork = {
  logo: drawLogo(),
  haze: drawHaze(),
  sun: drawSun(),
  clouds: drawClouds(),
  scene: drawScene(),
  wave: drawWave(),
  boat: drawBoat(),
  'empty-plot': drawEmptyPlot(),
  'tool-3d': draw3dIcon(),
  'tool-graphing': drawGraphingIcon(),
  'tool-geometry': drawGeometryIcon(),
  'tool-matrix': drawMatrixIcon(),
  'tool-four-function': drawFourFunctionIcon(),
  'tool-calculus': drawCalculusIcon(),
}

mkdirSync(ART_DIR, { recursive: true })
for (const [name, canvas] of Object.entries(artwork)) {
  writeFileSync(`${ART_DIR}${name}.svg`, toSvg(canvas))
}
