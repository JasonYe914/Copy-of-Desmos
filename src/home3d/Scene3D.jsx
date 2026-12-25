import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import {
  BoxGeometry, BufferAttribute, Color, Matrix4, MeshBasicMaterial, Plane, Raycaster, Vector2, Vector3,
} from 'three'
import {
  CELL, PALETTE, createBellHillVoxels, createBoatVoxels, createCloudVoxels, createHazeVoxels,
  createHillVoxels, createMountainVoxels, createPeakVoxels, createSmallHillVoxels, createSunVoxels,
  isDithered, waveHeight as waveSurface,
} from './voxels.js'

// World units are maths units: x right, y up, z towards the viewer, sea level at y = 0.
const SUN_ORIGIN = [10.8, 5.7, -6]
const HILL_ORIGIN = [-2.5, 0, -3]
const MOUNTAIN_ORIGIN = [15.8, 0, -4]
const BELL_HILL_ORIGIN = [-10, 0, -6]
const SMALL_HILL_ORIGIN = [24.7, 0, -2]
const PEAKS = [
  { x: 23.5, height: 4.8, z: -6 },
  { x: 30, height: 3.8, z: -8 },
  { x: -22.9, height: 4.4, z: -7 },
  { x: -28.5, height: 3.2, z: -9 },
  { x: -16.9, height: 2.8, z: -5 },
]
const CLOUDS = [
  { position: [18.5, 9.2, -6], spans: [[0, 22], [0, 22], [2, 20], [5, 15], [7, 12]], phase: 0 },
  { position: [5.5, 9.1, -13], spans: [[0, 14], [0, 14], [3, 11]], phase: 2 },
  { position: [23, 6.9, 1], spans: [[0, 18], [0, 18], [3, 14], [5, 10]], phase: 4 },
  { position: [-27, 9, -9], spans: [[0, 18], [0, 18], [3, 14], [5, 10]], phase: 1 },
]

const SEA_FRONT = 6
const SEA_BACK = -15
// The far part of the sea is calm, so its columns can be twice as big.
const SEA_ROWS = [
  ...Array.from({ length: 27 }, (_, row) => ({ z: -0.3 - row * 0.4, size: 0.4 })),
  ...Array.from({ length: 13 }, (_, row) => ({ z: -11.3 - row * 0.8, size: 0.8 })),
]
const CUT_DEPTH = 20
// A hair wider than the spacing, so that no cracks show between the columns.
const CUT_WIDTH = CELL * 1.04
const HAZE_CELL = 0.18
const HAZE_Z = -15.1

const FIELD_OF_VIEW = 30
const HALF_HEIGHT = Math.tan(radians(FIELD_OF_VIEW / 2))
const START_ANGLES = { azimuth: radians(-8), elevation: radians(6) }
const INTRO_START = { azimuth: 0, elevation: radians(1) }
const INTRO_SECONDS = 1.2
const MIN_ELEVATION = radians(1)
// The turn from one side to the other that even a narrow screen gets. Much further to the left and
// the front of the sea slants steeply.
const LEAST_TURN = radians(24)
// The sun's radius and the voxels standing proud of it.
const SUN_REACH = 3.2
const SUN_MARGIN = 2
// How far the camera turns each way and how high it rises, by screen width. Any further and wide
// screens bring the mountains up behind the heading.
const ORBIT_LIMITS = [
  { minWidth: 1800, min: radians(-20), max: radians(4), maxElevation: radians(10) },
  { minWidth: 900, min: radians(-20), max: radians(4), maxElevation: radians(12) },
  { minWidth: 0, min: radians(-24), max: radians(8), maxElevation: radians(12) },
]
// The picture is shifted up as far as it takes to keep the front of the sea, at its tallest wave,
// this many pixels above the bottom of the hero.
const FRONT_MARGIN = 3
const TALLEST_WAVE = 1.4
const ROTATE_SPEED = 0.35
// A finger moves this many pixels before it counts as scrolling or orbiting.
const TOUCH_SLOP = 6
// With reduced motion the sea holds still where a crest sits under the wave's arrow.
const STILL_TIME = 2
const BOAT_SPEED = 0.9
const BOAT_LANES = [3.2, 4.6]

function radians(degrees) {
  return (degrees * Math.PI) / 180
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function toCell(value) {
  return Math.round(value / CELL) * CELL
}

// Whether the sun's edge can leave the right of the screen, at any height and elevation.
function isSunOut(view, azimuth, cellsRight) {
  const { distance, target, unitPixels, maxElevation, width, sunHeights } = view
  const x = SUN_ORIGIN[0] + cellsRight * CELL - target[0]
  const z = SUN_ORIGIN[2] - target[2]
  const across = x * Math.cos(azimuth) - z * Math.sin(azimuth)
  const towards = x * Math.sin(azimuth) + z * Math.cos(azimuth)
  const edges = [MIN_ELEVATION, maxElevation].flatMap(elevation => sunHeights.map(cellsUp => {
    const y = SUN_ORIGIN[1] + cellsUp * CELL - target[1]
    const depth = distance - towards * Math.cos(elevation) - y * Math.sin(elevation)
    return ((across + SUN_REACH) * unitPixels * distance) / depth
  }))
  return width / 2 + Math.max(...edges) > width - SUN_MARGIN
}

// Turning right carries the sun towards the edge, so it stops sooner on narrow screens and when
// the sun has been moved right.
function rightLimit(view, cellsRight) {
  let azimuth = view.limits.max
  while (azimuth > view.limits.min && isSunOut(view, azimuth, cellsRight)) azimuth -= radians(0.5)
  return azimuth
}

// How many cells right of its start the sun can go and stay on screen at this camera angle.
function roomRight(view, azimuth, mostCells) {
  let room = mostCells
  while (room > 0 && isSunOut(view, azimuth, room)) room--
  return room
}

// The same scale and position as the flat scene, read from the same CSS variables. The size is
// read here too, so that it always belongs to the same screen width as they do.
function frameScene(hero, sunLimits) {
  const { clientWidth: width, clientHeight: height } = hero
  const style = getComputedStyle(hero)
  const cell = parseFloat(style.getPropertyValue('--cell'))
  const shift = parseFloat(style.getPropertyValue('--shift'))
  const seaFloor = parseFloat(style.getPropertyValue('--sea-floor'))
  const unitPixels = 5 * cell
  const distance = height / unitPixels / (2 * HALF_HEIGHT)
  const centre = -shift / unitPixels
  const halfView = Math.atan((HALF_HEIGHT * width) / height)
  const limits = ORBIT_LIMITS.find(({ minWidth }) => width >= minWidth)
  const target = [centre, height / (2 * unitPixels) - (18 + seaFloor) / 5, 0]
  const sunHeights = [sunLimits.minY, sunLimits.maxY]
  const view = { distance, target, unitPixels, width, sunHeights, limits, maxElevation: limits.maxElevation }
  const maxAzimuth = rightLimit(view, 0)
  // Some of what the sun takes from the right turn is given back on the left.
  const minAzimuth = Math.min(limits.min, maxAzimuth - LEAST_TURN)
  const widest = Math.max(-minAzimuth, maxAzimuth)
  const halfWidth = clamp(
    (distance * Math.cos(widest) - SEA_BACK) * Math.tan(widest + halfView) - distance * Math.sin(widest) + 2,
    30, 90,
  )
  return {
    ...view,
    minAzimuth,
    halfWidth: Math.ceil(halfWidth),
    centre: toCell(centre),
    viewWidth: width / unitPixels,
    boatRange: width / (10 * cell) * 1.3 + 3,
  }
}

// A box without its back face, which the camera can never see. Each face has a fixed shade.
function createBoxGeometry() {
  const geometry = new BoxGeometry(1, 1, 1)
  // Faces come in the order right, left, top, bottom, front, back.
  const shades = [0.82, 0.95, 1.1, 0.75, 1, 1]
  const colors = new Float32Array(shades.flatMap(shade => Array(12).fill(shade)))
  geometry.setAttribute('color', new BufferAttribute(colors, 3))
  geometry.setIndex(Array.from(geometry.index.array).slice(0, 30))
  geometry.clearGroups()
  return geometry
}

const colorCache = new Map()

function colorOf(hex) {
  if (!colorCache.has(hex)) colorCache.set(hex, new Color(hex))
  return colorCache.get(hex)
}

const boxMatrix = new Matrix4()

function placeBox(mesh, index, x, y, z, width, height, depth) {
  boxMatrix.makeScale(width, height, depth).setPosition(x, y, z)
  mesh.setMatrixAt(index, boxMatrix)
}

function markChanged(mesh) {
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
}

// Voxels that never change. Land sits on its cell; the sun and sprites are centred on theirs.
function Voxels({ box, voxels, cell = CELL, depth = cell, lift = 0.5, ...props }) {
  const meshRef = useRef(null)

  useLayoutEffect(() => {
    const mesh = meshRef.current
    voxels.forEach(({ x, y, z, color }, index) => {
      placeBox(mesh, index, x * cell, (y + lift) * cell, z * cell, cell, cell, depth)
      mesh.setColorAt(index, colorOf(color))
    })
    markChanged(mesh)
  }, [voxels, cell, depth, lift])

  return (
    <instancedMesh
      key={voxels.length}
      ref={meshRef}
      args={[box.geometry, box.material, voxels.length]}
      frustumCulled={false}
      {...props}
    />
  )
}

function createLand() {
  return {
    sun: createSunVoxels(),
    hill: createHillVoxels(),
    mountain: createMountainVoxels(),
    bellHill: createBellHillVoxels(),
    smallHill: createSmallHillVoxels(),
    peaks: PEAKS.map(({ height }) => createPeakVoxels(height)),
    clouds: CLOUDS.map(({ spans }) => createCloudVoxels(spans)),
    boat: createBoatVoxels(),
  }
}

// Deep blue at the front, lighter with distance and on the crests.
function seaColor(x, z, crest, amplitude, column, row) {
  const distance = -z / (SEA_FRONT - SEA_BACK)
  const swell = crest * Math.min(1, 0.25 + amplitude * 1.4)
  const shade = distance * 3.6 + swell * 0.8 + 0.9 + (isDithered(column, row, 0.5) ? 0.12 : -0.12)
  if (distance > 0.3 && (column * 7 + row * 13) % 53 < 2) return PALETTE.seaFoam
  if (amplitude > 0.3 && crest > 0.93) return PALETTE.seaLight
  return [PALETTE.seaDeep, PALETTE.seaMid, PALETTE.seaLight][clamp(Math.floor(shade), 0, 2)]
}

function seaColumns(framing, size) {
  return Math.round((2 * framing.halfWidth) / size)
}

function writeSea(mesh, framing, time, amplitude) {
  let index = 0
  SEA_ROWS.forEach(({ z, size }, row) => {
    const localAmplitude = amplitude * Math.exp(z / 6)
    for (let column = 0; column < seaColumns(framing, size); column++) {
      const x = framing.centre - framing.halfWidth + (column + 0.5) * size
      const height = waveSurface(x, z, time, amplitude)
      const top = toCell(height)
      placeBox(mesh, index, x, top - 0.8, SEA_FRONT + z, size, 1.6, size)
      mesh.setColorAt(index, colorOf(seaColor(x, z, height / localAmplitude, localAmplitude, column, row)))
      index++
    }
  })
  markChanged(mesh)
}

function frontTop(x, time, amplitude) {
  return toCell(waveSurface(toCell(x), 0, time, amplitude))
}

// The sliced front of the sea: deep water under a light crest, like the flat wave.
function writeCut(mesh, framing, time, amplitude) {
  const columns = Math.round((2 * framing.halfWidth) / CELL)
  for (let column = 0; column < columns; column++) {
    const x = framing.centre - framing.halfWidth + column * CELL
    const top = frontTop(x, time, amplitude)
    placeBox(mesh, 2 * column, x, top - CUT_DEPTH / 2, SEA_FRONT, CUT_WIDTH, CUT_DEPTH, CELL)
    mesh.setColorAt(2 * column, colorOf(PALETTE.seaDeep))
    placeBox(mesh, 2 * column + 1, x, top + CELL / 2, SEA_FRONT, CELL, CELL, CELL)
    mesh.setColorAt(2 * column + 1, colorOf(PALETTE.seaLight))
  }
  markChanged(mesh)
}

function placeBoats(boats, framing, time, amplitude, reducedMotion) {
  const { boatRange, centre, viewWidth } = framing
  // Parked on the crest nearest to where the flat scene parks them, so the front wave doesn't hide them.
  const parked = [-0.17, 0.28].map((fraction, index) => {
    const position = centre + fraction * viewWidth
    const firstCrest = BOAT_LANES[index] - SEA_FRONT + 1.5 - STILL_TIME
    return firstCrest + Math.round((position - firstCrest) / 6) * 6
  })
  boats.forEach((boat, index) => {
    if (!boat) return
    const lane = BOAT_LANES[index]
    let x = parked[index]
    if (!reducedMotion) {
      const travelled = parked[0] + index * boatRange - time * BOAT_SPEED - centre + boatRange
      const loop = 2 * boatRange
      x = centre - boatRange + ((travelled % loop) + loop) % loop
    }
    const heightAt = position => waveSurface(position, lane - SEA_FRONT, time, amplitude)
    boat.position.set(x, heightAt(x), lane)
    boat.rotation.z = Math.atan((heightAt(x + 1) - heightAt(x - 1)) / 2) * 0.3
  })
}

const projected = new Vector3()

function toScreen(camera, size, x, y, z) {
  projected.set(x, y, z).project(camera)
  return { x: ((projected.x + 1) / 2) * size.width, y: ((1 - projected.y) / 2) * size.height }
}

// The front of the sea is a straight line on screen, so its lowest visible point is at one end.
function keepFrontInView(camera, size, centre) {
  camera.clearViewOffset()
  const [left, right] = [centre - 10, centre + 10].map(x => toScreen(camera, size, x, -TALLEST_WAVE, SEA_FRONT))
  const slope = (right.y - left.y) / (right.x - left.x)
  const lowest = left.y + Math.max(-slope * left.x, slope * (size.width - left.x))
  const shift = lowest - (size.height - FRONT_MARGIN)
  if (shift > 0) camera.setViewOffset(size.width, size.height, 0, shift, size.width, size.height)
}

// Where each chip sits around its arrow's tip, and the things chips must keep clear of.
function measureOverlay(overlay, hero) {
  const heroBox = hero.getBoundingClientRect()
  const relativeBox = element => {
    const { left, right, top, bottom } = element.getBoundingClientRect()
    return { left: left - heroBox.left, right: right - heroBox.left, top: top - heroBox.top, bottom: bottom - heroBox.top }
  }
  const chips = {}
  const arrows = {}
  for (const name of ['sun', 'wave', 'hill', 'mountain']) {
    const chip = overlay[name]?.querySelector('.equation-chip')
    if (chip?.offsetWidth) {
      chips[name] = { element: chip, left: chip.offsetLeft, top: chip.offsetTop, width: chip.offsetWidth, height: chip.offsetHeight }
    }
  }
  // Each arrow's extent from its tip.
  for (const name of ['sun', 'hill', 'mountain']) {
    const tip = overlay[name]?.getBoundingClientRect()
    const parts = [...(overlay[name]?.querySelectorAll('.equation-arrow path') ?? [])]
      .map(part => part.getBoundingClientRect())
      .filter(part => part.width)
    if (!parts.length) continue
    arrows[name] = {
      element: overlay[name].querySelector('.equation-arrow'),
      left: Math.min(...parts.map(part => part.left)) - tip.left,
      right: Math.max(...parts.map(part => part.right)) - tip.left,
      top: Math.min(...parts.map(part => part.top)) - tip.top,
      bottom: Math.max(...parts.map(part => part.bottom)) - tip.top,
    }
  }
  return {
    chips,
    arrows,
    text: [...hero.querySelectorAll('.hero-title, .hero-subtitle, .hero-actions, .view-message:not(:empty)')].map(relativeBox),
    viewSwitch: relativeBox(hero.querySelector('.view-switch')),
  }
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

// Keeps each chip inside the hero and hides any that would cover something.
function placeChips(overlay, layout, anchors, size) {
  const taken = [...layout.text]
  for (const [name, chip] of Object.entries(layout.chips)) {
    const anchor = anchors[name]
    const left = anchor.x + chip.left
    const top = anchor.y + chip.top
    const movedX = clamp(left, 6, size.width - chip.width - 6) - left
    // The sun can be dragged up behind the heading, so its chip stays below the text instead of
    // hiding, which would take the live equation away.
    const above = name === 'sun' ? [layout.viewSwitch, ...layout.text] : [layout.viewSwitch]
    const highest = Math.max(6, ...above
      .filter(other => left + movedX < other.right + 6 && left + movedX + chip.width > other.left - 6)
      .map(other => other.bottom + 8))
    const movedY = clamp(top, highest, size.height - chip.height - 4) - top
    const box = {
      left: left + movedX - 3,
      right: left + movedX + chip.width + 3,
      top: top + movedY - 3,
      bottom: top + movedY + chip.height + 3,
    }
    const isMoved = Math.abs(movedX) > 0.5 || Math.abs(movedY) > 0.5
    const arrow = layout.arrows[name]
    const isArrowBehindText = Boolean(arrow) && layout.text.some(other => overlaps({
      left: anchor.x + arrow.left,
      right: anchor.x + arrow.right,
      top: anchor.y + arrow.top,
      bottom: anchor.y + arrow.bottom,
    }, other))
    // The sun keeps its live equation and only loses the arrow, also when the nav bar would cut it
    // off or the chip has had to move away from it; the others hide altogether.
    if (name === 'sun' && arrow) {
      const isArrowLoose = anchor.y + arrow.top < 0 || Math.abs(movedY) > 8
      arrow.element.style.setProperty('visibility', isArrowBehindText || isArrowLoose ? 'hidden' : '')
    }
    const isHidden = taken.some(other => overlaps(box, other)) ||
      ((isMoved || isArrowBehindText) && (name === 'hill' || name === 'mountain'))
    chip.element.style.translate = `${movedX}px ${movedY}px`
    overlay[name].classList.toggle('is-hidden', isHidden)
    if (!isHidden) taken.push(box)
  }
}

function placeOverlay(overlay, layout, camera, size, sun, time, amplitude) {
  // On leaving the page, the overlay goes a few frames before the canvas stops.
  if (!overlay.sun) return
  const sunCentre = [SUN_ORIGIN[0] + sun.x * CELL, SUN_ORIGIN[1] + sun.y * CELL, SUN_ORIGIN[2]]
  const centre = toScreen(camera, size, ...sunCentre)
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(3)
  const edge = toScreen(camera, size, sunCentre[0] + right.x, sunCentre[1] + right.y, sunCentre[2] + right.z)
  const radius = Math.hypot(edge.x - centre.x, edge.y - centre.y)
  if (overlay.sunHandle) {
    Object.assign(overlay.sunHandle.style, {
      width: `${2 * radius}px`,
      height: `${2 * radius}px`,
      translate: `${centre.x - radius}px ${centre.y - radius}px`,
    })
  }

  const waveX = toCell(-0.4)
  const crest = toScreen(camera, size, waveX, frontTop(waveX, time, amplitude) + CELL, SEA_FRONT + CELL / 2)
  const anchors = {
    sun: { x: centre.x + 0.63 * radius, y: centre.y - 0.78 * radius },
    wave: { x: crest.x, y: size.height },
    hill: toScreen(camera, size, HILL_ORIGIN[0], 3, HILL_ORIGIN[2]),
    mountain: toScreen(camera, size, MOUNTAIN_ORIGIN[0] + 1.2, 4.8, MOUNTAIN_ORIGIN[2]),
  }
  for (const name of ['sun', 'hill', 'mountain']) {
    if (overlay[name]) overlay[name].style.translate = `${anchors[name].x}px ${anchors[name].y}px`
  }
  if (overlay.wave) {
    overlay.wave.style.translate = `${anchors.wave.x}px 0`
    overlay.wave.style.setProperty('--wave-tip', `${size.height - crest.y}px`)
  }
  if (overlay.band) {
    const water = toScreen(camera, size, waveX, amplitude, SEA_FRONT)
    overlay.band.style.height = `${Math.max(90, size.height - water.y)}px`
  }
  if (layout) placeChips(overlay, layout, anchors, size)
}

function World({
  sun, sunLimits, waveHeight, reducedMotion, overlayRef, toCellsRef, azimuthRef,
  onReady, onOrbit, onLost, onScreenChange,
}) {
  // A new canvas size renders again, so that the layout is measured again.
  useThree(state => state.size)
  const get = useThree(state => state.get)
  const invalidate = useThree(state => state.invalidate)
  const [framing, setFraming] = useState(null)
  const land = useMemo(() => createLand(), [])
  const box = useMemo(() => ({
    geometry: createBoxGeometry(),
    material: new MeshBasicMaterial({ vertexColors: true }),
  }), [])
  const haze = useMemo(() => framing && createHazeVoxels(
    Math.floor((framing.centre - framing.halfWidth) / HAZE_CELL),
    Math.ceil((framing.centre + framing.halfWidth) / HAZE_CELL),
  ), [framing])

  const controlsRef = useRef(null)
  const seaRef = useRef(null)
  const cutRef = useRef(null)
  const boatRefs = useRef([])
  const cloudRefs = useRef([])
  const timeRef = useRef(0)
  const anglesRef = useRef(reducedMotion ? START_ANGLES : INTRO_START)
  const introRef = useRef(reducedMotion ? null : 0)
  const appliedRef = useRef(null)
  const touchAzimuthRef = useRef(null)
  const seaKeyRef = useRef('')
  const layoutRef = useRef(null)
  const needsLayoutRef = useRef(true)
  const isReadyRef = useRef(false)

  // Labels change size with their text and the screen, so measure again after every render.
  useEffect(() => {
    needsLayoutRef.current = true
    invalidate()
  })

  useEffect(() => {
    const canvas = get().gl.domElement
    const observer = new IntersectionObserver(([entry]) => onScreenChange(entry.isIntersecting))
    observer.observe(canvas)
    canvas.addEventListener('webglcontextlost', onLost)
    return () => {
      observer.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost)
    }
  }, [get, onLost, onScreenChange])

  useEffect(() => () => {
    box.geometry.dispose()
    box.material.dispose()
  }, [box])

  // Touch orbits only once a swipe is clearly sideways, so that scrolling never nudges the camera.
  useEffect(() => {
    const canvas = get().gl.domElement
    let swipe = null
    const start = event => {
      if (event.pointerType !== 'touch' || !event.isPrimary) return
      swipe = { x: event.clientX, y: event.clientY, azimuth: null }
    }
    const move = event => {
      if (!swipe || event.pointerType !== 'touch' || !event.isPrimary) return
      const right = event.clientX - swipe.x
      const down = event.clientY - swipe.y
      if (swipe.azimuth !== null) {
        touchAzimuthRef.current = swipe.azimuth - (2 * Math.PI * right / canvas.clientHeight) * ROTATE_SPEED
        invalidate()
      } else if (Math.abs(down) > TOUCH_SLOP && Math.abs(down) >= Math.abs(right)) {
        swipe = null
      } else if (Math.abs(right) > TOUCH_SLOP && Math.abs(right) > 1.5 * Math.abs(down)) {
        swipe = { x: event.clientX, y: event.clientY, azimuth: anglesRef.current.azimuth }
        introRef.current = null
        onOrbit()
      }
    }
    const end = () => { swipe = null }
    canvas.addEventListener('pointerdown', start)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', end)
    canvas.addEventListener('pointercancel', end)
    return () => {
      canvas.removeEventListener('pointerdown', start)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', end)
      canvas.removeEventListener('pointercancel', end)
    }
  }, [get, invalidate, onOrbit])

  // Lets the page turn a pointer position into cells on the plane of the thing being dragged.
  useEffect(() => {
    const raycaster = new Raycaster()
    toCellsRef.current = (clientX, clientY, item) => {
      const { camera, gl } = get()
      const bounds = gl.domElement.getBoundingClientRect()
      const pointer = new Vector2(
        ((clientX - bounds.left) / bounds.width) * 2 - 1,
        1 - ((clientY - bounds.top) / bounds.height) * 2,
      )
      raycaster.setFromCamera(pointer, camera)
      const plane = new Plane(new Vector3(0, 0, 1), -(item === 'sun' ? SUN_ORIGIN[2] : SEA_FRONT))
      const hit = raycaster.ray.intersectPlane(plane, new Vector3())
      return { x: hit.x / CELL, y: hit.y / CELL }
    }
  }, [get, toCellsRef])

  useFrame(({ camera, size, gl }, delta) => {
    const overlay = overlayRef.current
    const hero = gl.domElement.closest('.hero')
    if (needsLayoutRef.current) {
      needsLayoutRef.current = false
      const next = frameScene(hero, sunLimits)
      if (JSON.stringify(next) !== JSON.stringify(framing)) setFraming(next)
      layoutRef.current = measureOverlay(overlay, hero)
      invalidate()
    }
    const controls = controlsRef.current
    if (!framing || !controls) return

    // Moving the sun must not move the camera, so the right end never comes in past where the
    // camera already is, even between the half degree steps, as long as the sun shows from there.
    const rightEnd = rightLimit(framing, sun.x)
    const { azimuth } = anglesRef.current
    controls.maxAzimuthAngle = isSunOut(framing, azimuth, sun.x)
      ? rightEnd
      : clamp(azimuth, rightEnd, framing.limits.max)

    const step = Math.min(delta, 0.1)
    if (!reducedMotion) timeRef.current += step

    let angles = null
    if (introRef.current !== null) {
      introRef.current += step / INTRO_SECONDS
      const progress = Math.min(introRef.current, 1)
      const eased = 1 - (1 - progress) ** 3
      const between = key => INTRO_START[key] + (START_ANGLES[key] - INTRO_START[key]) * eased
      angles = { azimuth: between('azimuth'), elevation: between('elevation') }
      if (progress === 1) introRef.current = null
    } else if (touchAzimuthRef.current !== null) {
      const swiped = clamp(touchAzimuthRef.current, framing.minAzimuth, controls.maxAzimuthAngle)
      angles = { azimuth: swiped, elevation: anglesRef.current.elevation }
      touchAzimuthRef.current = null
    } else if (appliedRef.current !== framing) {
      angles = anglesRef.current
    }
    if (angles) {
      const { distance, target } = framing
      const flat = distance * Math.cos(angles.elevation)
      camera.position.set(
        target[0] + flat * Math.sin(angles.azimuth),
        target[1] + distance * Math.sin(angles.elevation),
        target[2] + flat * Math.cos(angles.azimuth),
      )
      controls.target.set(...target)
      controls.update()
      appliedRef.current = framing
    }
    anglesRef.current = {
      azimuth: controls.getAzimuthalAngle(),
      elevation: Math.PI / 2 - controls.getPolarAngle(),
    }
    azimuthRef.current = anglesRef.current.azimuth
    camera.updateMatrixWorld()
    keepFrontInView(camera, size, framing.centre)

    // The sea moves five steps a second, so that it ticks along like pixel art.
    const time = reducedMotion ? STILL_TIME : Math.floor(timeRef.current * 5) / 5
    const amplitude = waveHeight / 5
    const seaKey = `${time} ${amplitude} ${framing.centre} ${framing.halfWidth}`
    if (seaKey !== seaKeyRef.current && seaRef.current) {
      writeSea(seaRef.current, framing, time, amplitude)
      writeCut(cutRef.current, framing, time, amplitude)
      seaKeyRef.current = seaKey
    }
    placeBoats(boatRefs.current, framing, reducedMotion ? STILL_TIME : timeRef.current, amplitude, reducedMotion)
    cloudRefs.current.forEach((cloud, index) => {
      if (!cloud) return
      const { position, phase } = CLOUDS[index]
      cloud.position.x = position[0] + Math.sin(timeRef.current / 4 + phase)
    })
    placeOverlay(overlay, layoutRef.current, camera, size, sun, time, amplitude)

    if (!isReadyRef.current && seaKeyRef.current) {
      isReadyRef.current = true
      onReady()
    }
  })

  if (!framing) return null

  const seaCount = SEA_ROWS.reduce((count, { size }) => count + seaColumns(framing, size), 0)
  const cutCount = 2 * Math.round((2 * framing.halfWidth) / CELL)

  return (
    <>
      <OrbitControls
        ref={controlsRef}
        enableZoom={false}
        enablePan={false}
        enableDamping={!reducedMotion}
        rotateSpeed={ROTATE_SPEED}
        // One finger is handled above.
        touches={{ ONE: -1, TWO: -1 }}
        minAzimuthAngle={framing.minAzimuth}
        minPolarAngle={Math.PI / 2 - framing.maxElevation}
        maxPolarAngle={Math.PI / 2 - MIN_ELEVATION}
        onStart={() => {
          introRef.current = null
          onOrbit()
        }}
      />

      <Voxels
        box={box}
        voxels={land.sun}
        lift={0}
        position={[SUN_ORIGIN[0] + sun.x * CELL, SUN_ORIGIN[1] + sun.y * CELL, SUN_ORIGIN[2]]}
      />
      <Voxels box={box} voxels={land.hill} position={HILL_ORIGIN} />
      <Voxels box={box} voxels={land.mountain} position={MOUNTAIN_ORIGIN} />
      <Voxels box={box} voxels={land.bellHill} position={BELL_HILL_ORIGIN} />
      <Voxels box={box} voxels={land.smallHill} position={SMALL_HILL_ORIGIN} />
      {PEAKS.map(({ x, z }, index) => (
        <Voxels key={x} box={box} voxels={land.peaks[index]} position={[x, 0, z]} />
      ))}
      <Voxels box={box} voxels={haze} cell={HAZE_CELL} depth={0.01} position={[0, -HAZE_CELL, HAZE_Z]} />
      {CLOUDS.map(({ position }, index) => (
        <group key={position[0]} ref={node => { cloudRefs.current[index] = node }} position={position}>
          <Voxels box={box} voxels={land.clouds[index]} />
        </group>
      ))}
      {[0, 1].map(index => (
        <group key={index} ref={node => { boatRefs.current[index] = node }}>
          <Voxels box={box} voxels={land.boat} />
        </group>
      ))}

      <instancedMesh
        key={`sea ${seaCount}`}
        ref={node => {
          seaKeyRef.current = ''
          seaRef.current = node
        }}
        args={[box.geometry, box.material, seaCount]}
        frustumCulled={false}
      />
      <instancedMesh
        key={`cut ${cutCount}`}
        ref={cutRef}
        args={[box.geometry, box.material, cutCount]}
        frustumCulled={false}
      />
    </>
  )
}

export default function Scene3D(props) {
  const [isOnScreen, setIsOnScreen] = useState(true)

  return (
    <Canvas
      className="hero-3d-canvas"
      aria-hidden="true"
      flat
      dpr={[1, 1.5]}
      camera={{ fov: FIELD_OF_VIEW, near: 1, far: 600 }}
      frameloop={!props.reducedMotion && isOnScreen ? 'always' : 'demand'}
    >
      <World {...props} onScreenChange={setIsOnScreen} />
    </Canvas>
  )
}

// The page limits the sun with this. Without a camera angle it assumes the one the scene starts with.
Scene3D.sunRoom = (hero, sunLimits, azimuth = START_ANGLES.azimuth) =>
  roomRight(frameScene(hero, sunLimits), azimuth, sunLimits.maxX)
