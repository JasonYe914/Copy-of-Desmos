import { Component, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import './Home.css'

const TOOLS = [
  { name: '3D', path: '/3D', icon: '/art/tool-3d.svg' },
  { name: 'Graphing', path: '/2D', icon: '/art/tool-graphing.svg' },
  { name: 'Geometry', path: '/geometry', icon: '/art/tool-geometry.svg' },
  { name: 'Matrix', path: '/matrix', icon: '/art/tool-matrix.svg' },
  { name: 'Four Function', path: '/four-function', icon: '/art/tool-four-function.svg' },
  { name: 'Calculus', path: '/calculus', icon: '/art/tool-calculus.svg' },
]

const VIEW_KEY = 'visualize-home-view'
const NO_WEBGL_MESSAGE = "3D needs WebGL, which isn't available here. Showing 2D."
const LOAD_FAILED_MESSAGE = "The 3D view couldn't load. Showing 2D."
const CONTEXT_LOST_MESSAGE = 'The 3D view stopped working. Showing 2D.'
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

// Positions and sizes are in art cells; five cells are one maths unit.
const CELLS_PER_UNIT = 5
const SCENE_MIDDLE = 162.5
const SUN_RIGHT_EDGE = 223
const SUN_START = { x: 0, y: 0 }
const SUN_LIMITS = { minX: -20, maxX: 10, minY: -20, maxY: 10 }
const WAVE_HEIGHT = { start: 5, min: 1, max: 7 }
// The wave is wider than the scene so that it still covers the screen while drifting.
const WAVE = { columns: 630, rows: 25, firstColumn: -150, bottomLevel: -10 }
const ARROW_STEPS = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: -1 },
}

// Label arrows are drawn in square pixels of this size.
const PIXEL = 2
const HEAD = { length: 14, halfWidth: 9 }
// Bezier curves from the text chip to the tip at 0,0, in screen pixels.
// They arrive straight down or at 45 degrees, which keeps the pixel arrowheads symmetrical.
// Narrower screens get shorter curves, so that the long ones don't run into other things.
const ARROW_CURVES = {
  sun: {
    roomy: [[-42, -69], [6, -90], [32, -32], [0, 0]],
    // There is hardly any room to the right of the sun at these widths.
    compact: [[-40, -52], [-12, -53], [0, -34], [0, 0]],
    phone: [[-30, -51], [8, -66], [26, -26], [0, 0]],
  },
  hill: {
    roomy: [[28, -81], [-42, -86], [-36, -36], [0, 0]],
    compact: [[24, -52], [-34, -58], [-28, -28], [0, 0]],
  },
  mountain: {
    roomy: [[34, -86], [54, -42], [0, -62], [0, 0]],
  },
}
// The wave arrow is a quarter ellipse, so that it can grow taller without its pixels stretching.
const WAVE_ARROW_WIDTH = 64
const WAVE_ARROW_STEPS = Array.from({ length: 48 }, (_, step) => {
  const [from, to] = [step, step + 1].map(end => {
    const angle = (end / 48) * (Math.PI / 2)
    return { x: snap(WAVE_ARROW_WIDTH * (1 - Math.sin(angle))), rise: 1 - Math.cos(angle) }
  })
  return {
    left: to.x - PIXEL,
    width: from.x - to.x + 2 * PIXEL,
    '--from': from.rise.toFixed(4),
    '--to': to.rise.toFixed(4),
  }
})

function snap(value) {
  return Math.round(value / PIXEL) * PIXEL
}

// A path of every pixel in the box whose centre passes the test.
function drawPixels(left, top, right, bottom, isInside) {
  let path = ''
  for (let y = snap(top); y < bottom; y += PIXEL) {
    for (let x = snap(left); x < right; x += PIXEL) {
      if (isInside(x + PIXEL / 2, y + PIXEL / 2)) path += `M${x} ${y}h${PIXEL}v${PIXEL}h-${PIXEL}z`
    }
  }
  return path
}

// An arrowhead with its point at 0,0, facing the given direction.
function drawHead(dx, dy) {
  const size = Math.hypot(dx, dy)
  // A diagonal head gets a right angle, so that its sides run along the pixel grid.
  const isDiagonal = Math.abs(dx) === Math.abs(dy)
  const length = isDiagonal ? 10 : HEAD.length
  const halfWidth = isDiagonal ? length : HEAD.halfWidth
  const reach = length + halfWidth
  return drawPixels(-reach, -reach, reach, reach, (x, y) => {
    const back = -(x * dx + y * dy) / size
    const aside = Math.abs(x * dy - y * dx) / size
    return back >= 0 && back <= length && aside <= (back * halfWidth) / length + 0.3
  })
}

function drawArrow([start, first, second, end]) {
  const points = Array.from({ length: 200 }, (_, index) => {
    const t = index / 199
    return [0, 1].map(axis =>
      (1 - t) ** 3 * start[axis] + 3 * (1 - t) ** 2 * t * first[axis] +
      3 * (1 - t) * t ** 2 * second[axis] + t ** 3 * end[axis])
  // The head covers the last stretch, and a full shaft would blunt its point.
  }).filter(([x, y]) => Math.hypot(x, y) > HEAD.length / 2)
  const xs = points.map(point => point[0])
  const ys = points.map(point => point[1])
  return {
    shaft: drawPixels(Math.min(...xs) - 4, Math.min(...ys) - 4, Math.max(...xs) + 4, Math.max(...ys) + 4,
      (x, y) => points.some(point => Math.hypot(point[0] - x, point[1] - y) <= 1.1 * PIXEL)),
    head: drawHead(end[0] - second[0], end[1] - second[1]),
  }
}

const ARROWS = Object.fromEntries(Object.entries(ARROW_CURVES).map(([name, sizes]) =>
  [name, Object.entries(sizes).map(([size, curve]) => ({ size, ...drawArrow(curve) }))]))
const WAVE_HEAD = drawHead(0, -1)

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

// How many cells right of its start the flat sun can go and stay inside the hero.
function flatSunRoom(hero) {
  const style = getComputedStyle(hero)
  const cell = parseFloat(style.getPropertyValue('--cell'))
  const shift = parseFloat(style.getPropertyValue('--shift'))
  return Math.floor((hero.clientWidth / 2 - shift) / cell - (SUN_RIGHT_EDGE - SCENE_MIDDLE))
}

// The sun must also stay inside the hero on narrow screens, without moving from its start.
function clampSun(room, { x, y }) {
  return {
    x: clamp(x, SUN_LIMITS.minX, clamp(room, 0, SUN_LIMITS.maxX)),
    y: clamp(y, SUN_LIMITS.minY, SUN_LIMITS.maxY),
  }
}

// The tiny allowance keeps exact half cells rounding up despite floating point error.
function wholeCells(cells) {
  return Math.round(cells + 1e-9)
}

function readSavedView() {
  try {
    return localStorage.getItem(VIEW_KEY) === '3d' ? '3d' : '2d'
  } catch {
    return '2d'
  }
}

function saveView(view) {
  try {
    localStorage.setItem(VIEW_KEY, view)
  } catch {
    // Storage can be blocked, in which case the choice just isn't remembered.
  }
}

function hasWebGL2() {
  const context = document.createElement('canvas').getContext('webgl2')
  context?.getExtension('WEBGL_lose_context')?.loseContext()
  return Boolean(context)
}

function watchReducedMotion(onChange) {
  const query = window.matchMedia(REDUCED_MOTION)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function prefersReducedMotion() {
  return window.matchMedia(REDUCED_MOTION).matches
}

function shiftedSquare(variable, offset) {
  if (offset === 0) return `${variable}²`
  return `(${variable} ${offset > 0 ? '−' : '+'} ${Math.abs(offset) / CELLS_PER_UNIT})²`
}

function drawWave(waveHeight) {
  let crest = ''
  let water = ''
  for (let column = 0; column < WAVE.columns; column++) {
    const level = Math.round(8 + waveHeight * Math.sin((2 * Math.PI * column) / 30))
    const row = WAVE.rows - 1 + WAVE.bottomLevel - level
    crest += `M${column} ${row}h1v1h-1z`
    water += `M${column} ${row + 1}h1v${WAVE.rows - 1 - row}h-1z`
  }
  return { crest, water }
}

// One drawing for each size; the stylesheet shows the one that suits the screen.
function ArrowPixels({ className, drawings }) {
  return (
    <svg className={className} width="1" height="1" shapeRendering="crispEdges">
      {drawings.map(({ size, shaft, head }) => (
        <g className={size && `arrow-${size}`} key={size ?? 'only'}>
          {shaft && <path d={shaft} />}
          <path className="arrow-head" d={head} />
        </g>
      ))}
    </svg>
  )
}

function WaveArrow() {
  return (
    <div className="equation-arrow">
      <span className="arrow-shaft">
        {WAVE_ARROW_STEPS.map((step, index) => <span key={index} style={step} />)}
      </span>
      <ArrowPixels className="arrow-tip" drawings={[{ head: WAVE_HEAD }]} />
    </div>
  )
}

// An arrow and a text chip, anchored at the point the arrow touches.
function Equation({ name, column, level, style, chipProps, anchorRef, children }) {
  return (
    <div
      ref={anchorRef}
      className={`equation equation--${name}`}
      style={{ '--column': column, '--level': level, ...style }}
      aria-hidden="true"
    >
      {name === 'wave' ? <WaveArrow /> : <ArrowPixels className="equation-arrow" drawings={ARROWS[name]} />}
      <span className="equation-chip" {...chipProps}>{children}</span>
    </div>
  )
}

// The flat pixel art scene.
function FlatScene({ sun, waveHeight, sunEquation, waveEquation, isSunAtStart, sunControls, waveControls }) {
  const wave = useMemo(() => drawWave(waveHeight), [waveHeight])

  return (
    <>
      <div className="hero-art hero-haze" />
      <button
        type="button"
        className="hero-art hero-sun"
        style={{ '--column': 192 + sun.x, '--level': 33 + sun.y }}
        aria-label={`Sun, ${sunEquation}. Move it with the arrow keys.`}
        data-drag="sun"
        {...sunControls}
      />
      <div className="hero-art hero-clouds" />
      <div className="hero-art hero-scene" />
      <div className="boat-lane"><div className="boat" /></div>
      <div className="boat-lane boat-lane--second"><div className="boat" /></div>
      <svg
        className="hero-art hero-wave"
        style={{ '--column': WAVE.firstColumn, '--level': WAVE.bottomLevel }}
        viewBox={`0 0 ${WAVE.columns} ${WAVE.rows}`}
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        <path className="wave-crest" d={wave.crest} />
        <path className="wave-water" d={wave.water} />
      </svg>
      <div
        className="wave-band"
        role="slider"
        tabIndex={0}
        aria-label="Wave height"
        aria-orientation="vertical"
        aria-valuemin={WAVE_HEIGHT.min / CELLS_PER_UNIT}
        aria-valuemax={WAVE_HEIGHT.max / CELLS_PER_UNIT}
        aria-valuenow={waveHeight / CELLS_PER_UNIT}
        aria-valuetext={waveEquation}
        data-drag="wave"
        {...waveControls}
        // Swiping the water scrolls the page; touch users drag the wave by its label.
        onPointerDown={event => event.pointerType !== 'touch' && waveControls.onPointerDown(event)}
      />

      <Equation
        name="sun"
        column={217.5 + sun.x}
        level={60.5 + sun.y}
        chipProps={{ 'data-drag': 'sun', ...sunControls }}
      >
        {sunEquation}
        {isSunAtStart && <span className="drag-hint">drag me</span>}
      </Equation>
      <Equation name="hill" column={150.5} level={33}>y = 3 − x²/9</Equation>
      <Equation name="mountain" column={238.5} level={43}>y = 6 − |x|</Equation>
      <Equation
        name="wave"
        column={160.5}
        style={{ '--wave-height': waveHeight }}
        chipProps={{ 'data-drag': 'wave', ...waveControls }}
      >
        {waveEquation}
        {waveHeight === WAVE_HEIGHT.start && <span className="drag-hint">drag me</span>}
      </Equation>
    </>
  )
}

// The handles and labels of the 3D scene, which the scene moves into place each frame.
function SolidOverlay({ overlayRef, waveHeight, sunEquation, isSunAtStart, sunControls, waveControls }) {
  const amplitude = waveHeight === WAVE_HEIGHT.start ? '' : `${waveHeight / CELLS_PER_UNIT} `
  const waveText = `y = ${amplitude}e^(z/6) sin(π(x − z + t)/3)`
  const register = name => node => { overlayRef.current[name] = node }

  return (
    <>
      <button
        ref={register('sunHandle')}
        type="button"
        className="hero-sun"
        aria-label={`Sun, ${sunEquation}. Move it with the arrow keys.`}
        data-drag="sun"
        {...sunControls}
      />
      <div
        ref={register('band')}
        className="wave-band"
        role="slider"
        tabIndex={0}
        aria-label="Wave height"
        aria-orientation="vertical"
        aria-valuemin={WAVE_HEIGHT.min / CELLS_PER_UNIT}
        aria-valuemax={WAVE_HEIGHT.max / CELLS_PER_UNIT}
        aria-valuenow={waveHeight / CELLS_PER_UNIT}
        aria-valuetext={waveText}
        data-drag="wave"
        {...waveControls}
        onPointerDown={event => event.pointerType !== 'touch' && waveControls.onPointerDown(event)}
      />

      <Equation name="sun" anchorRef={register('sun')} chipProps={{ 'data-drag': 'sun', ...sunControls }}>
        {sunEquation}
        {isSunAtStart && <span className="drag-hint">drag me</span>}
      </Equation>
      <Equation name="hill" anchorRef={register('hill')}>y = 3 − (x² + z²)/9</Equation>
      <Equation name="mountain" anchorRef={register('mountain')}>y = 6 − |x| − |z|</Equation>
      <Equation name="wave" anchorRef={register('wave')} chipProps={{ 'data-drag': 'wave', ...waveControls }}>
        y = {amplitude}e<sup>z/6</sup> sin(π(x − z + t)/3)
        {waveHeight === WAVE_HEIGHT.start && <span className="drag-hint">drag me</span>}
      </Equation>
    </>
  )
}

class SceneErrorBoundary extends Component {
  state = { hasFailed: false }

  static getDerivedStateFromError() {
    return { hasFailed: true }
  }

  componentDidCatch() {
    this.props.onError()
  }

  render() {
    return this.state.hasFailed ? null : this.props.children
  }
}

function Hero() {
  const [view, setView] = useState(readSavedView)
  const [Scene3D, setScene3D] = useState(null)
  const [isSceneReady, setIsSceneReady] = useState(false)
  const [failure, setFailure] = useState('')
  const [hasOrbited, setHasOrbited] = useState(false)
  const [sun, setSun] = useState(SUN_START)
  const [waveHeight, setWaveHeight] = useState(WAVE_HEIGHT.start)
  const reducedMotion = useSyncExternalStore(watchReducedMotion, prefersReducedMotion)
  const heroRef = useRef(null)
  const dragRef = useRef(null)
  const overlayRef = useRef({})
  const solidToCellsRef = useRef(null)
  const cameraAzimuthRef = useRef()
  // The flat scene stays on screen until the 3D one has drawn its first frame.
  const isSolid = view === '3d' && isSceneReady

  // In 3D the room depends on how far the camera is turned. Without an angle it is the starting one.
  const limitSun = useCallback((position, azimuth) => {
    const hero = heroRef.current
    return clampSun(isSolid ? Scene3D.sunRoom(hero, SUN_LIMITS, azimuth) : flatSunRoom(hero), position)
  }, [isSolid, Scene3D])

  useEffect(() => {
    const keepSunInside = () => setSun(limitSun)
    window.addEventListener('resize', keepSunInside)
    return () => window.removeEventListener('resize', keepSunInside)
  }, [limitSun])

  const showFlat = useCallback(message => {
    setView('2d')
    setIsSceneReady(false)
    setFailure(message)
    setSun(current => clampSun(flatSunRoom(heroRef.current), current))
  }, [])

  useEffect(() => {
    if (view !== '3d') return
    let isCancelled = false
    async function loadScene() {
      if (!hasWebGL2()) {
        showFlat(NO_WEBGL_MESSAGE)
        return
      }
      try {
        const module = await import('./home3d/Scene3D.jsx')
        if (!isCancelled) setScene3D(() => module.default)
      } catch {
        if (!isCancelled) showFlat(LOAD_FAILED_MESSAGE)
      }
    }
    loadScene()
    return () => { isCancelled = true }
  }, [view, showFlat])

  const handleReady = useCallback(() => {
    setIsSceneReady(true)
    // The 3D sun has less room than the flat one on some screens.
    setSun(current => clampSun(Scene3D.sunRoom(heroRef.current, SUN_LIMITS), current))
  }, [Scene3D])
  const handleOrbit = useCallback(() => setHasOrbited(true), [])
  const handleLost = useCallback(() => showFlat(CONTEXT_LOST_MESSAGE), [showFlat])

  function chooseView(chosen) {
    saveView(chosen)
    if (chosen === '2d') {
      showFlat('')
    } else {
      setFailure('')
      setView(chosen)
    }
  }

  function changeWaveHeight(height) {
    setWaveHeight(clamp(height, WAVE_HEIGHT.min, WAVE_HEIGHT.max))
  }

  // toCells turns a pointer position into scene cells.
  function startDrag(event, toCells) {
    if (event.button !== 0 || dragRef.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      item: event.currentTarget.dataset.drag,
      pointerId: event.pointerId,
      from: toCells(event.clientX, event.clientY),
      toCells,
      sun,
      waveHeight,
    }
  }

  function drag(event) {
    const start = dragRef.current
    if (start?.pointerId !== event.pointerId) return
    const to = start.toCells(event.clientX, event.clientY)
    const right = wholeCells(to.x - start.from.x)
    const up = wholeCells(to.y - start.from.y)
    if (start.item === 'sun') setSun(limitSun({ x: start.sun.x + right, y: start.sun.y + up }, cameraAzimuthRef.current))
    else changeWaveHeight(start.waveHeight + up)
  }

  function endDrag(event) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
  }

  const dragHandlers = {
    onPointerMove: drag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
  }

  function handleSunKey(event) {
    const step = ARROW_STEPS[event.key]
    if (!step) return
    event.preventDefault()
    setSun(limitSun({ x: sun.x + step.x, y: sun.y + step.y }, cameraAzimuthRef.current))
  }

  function handleWaveKey(event) {
    const step = ARROW_STEPS[event.key]
    if (!step?.y) return
    event.preventDefault()
    changeWaveHeight(waveHeight + step.y)
  }

  function flatToCells(handle) {
    const cell = parseFloat(getComputedStyle(handle).getPropertyValue('--cell'))
    return (clientX, clientY) => ({ x: clientX / cell, y: -clientY / cell })
  }

  function solidToCells(handle) {
    const item = handle.dataset.drag
    return (clientX, clientY) => solidToCellsRef.current(clientX, clientY, item)
  }

  const flatSunControls = {
    ...dragHandlers,
    onPointerDown: event => startDrag(event, flatToCells(event.currentTarget)),
    onKeyDown: handleSunKey,
  }
  const flatWaveControls = {
    ...dragHandlers,
    onPointerDown: event => startDrag(event, flatToCells(event.currentTarget)),
    onKeyDown: handleWaveKey,
  }
  const solidSunControls = {
    ...dragHandlers,
    onPointerDown: event => startDrag(event, solidToCells(event.currentTarget)),
    onKeyDown: handleSunKey,
  }
  const solidWaveControls = {
    ...dragHandlers,
    onPointerDown: event => startDrag(event, solidToCells(event.currentTarget)),
    onKeyDown: handleWaveKey,
  }

  const sunSquares = `${shiftedSquare('x', sun.x)} + ${shiftedSquare('y', sun.y)}`
  const amplitude = waveHeight === WAVE_HEIGHT.start ? '' : `${waveHeight / CELLS_PER_UNIT} `
  const isSunAtStart = sun.x === SUN_START.x && sun.y === SUN_START.y

  let message = failure
  if (view === '3d') {
    if (!isSceneReady) message = 'Loading the 3D view…'
    else message = hasOrbited ? '' : 'Drag the scene to look around.'
  }

  return (
    <section ref={heroRef} className={isSolid ? 'hero hero--3d' : 'hero'}>
      <fieldset className="view-switch">
        <legend className="visually-hidden">Scene view</legend>
        {['2d', '3d'].map(option => (
          <label key={option}>
            <input
              type="radio"
              name="home-view"
              value={option}
              checked={view === option}
              onChange={() => chooseView(option)}
            />
            <span>{option.toUpperCase()}</span>
          </label>
        ))}
      </fieldset>
      <div className="hero-text">
        <h1 className="hero-title">Welcome to Visualize</h1>
        <h2 className="hero-subtitle">Bring equations to life in both 2D and 3D!</h2>
        <div className="hero-actions">
          <Link className="button button--primary" to="/2D">2D Graph</Link>
          <Link className="button button--secondary" to="/3D">3D Graph</Link>
        </div>
        <p className="view-message" role="status">{message}</p>
      </div>
      {!isSolid && (
        <FlatScene
          sun={sun}
          waveHeight={waveHeight}
          sunEquation={`${sunSquares} = 9`}
          waveEquation={`y = ${amplitude}sin(πx/3)`}
          isSunAtStart={isSunAtStart}
          sunControls={flatSunControls}
          waveControls={flatWaveControls}
        />
      )}
      {view === '3d' && Scene3D && (
        <SceneErrorBoundary onError={() => showFlat(LOAD_FAILED_MESSAGE)}>
          <div className="hero-3d">
            <Scene3D
              sun={sun}
              sunLimits={SUN_LIMITS}
              waveHeight={waveHeight}
              reducedMotion={reducedMotion}
              overlayRef={overlayRef}
              toCellsRef={solidToCellsRef}
              azimuthRef={cameraAzimuthRef}
              onReady={handleReady}
              onOrbit={handleOrbit}
              onLost={handleLost}
            />
            <SolidOverlay
              overlayRef={overlayRef}
              waveHeight={waveHeight}
              sunEquation={`${sunSquares} + z² = 9`}
              isSunAtStart={isSunAtStart}
              sunControls={solidSunControls}
              waveControls={solidWaveControls}
            />
          </div>
        </SceneErrorBoundary>
      )}
    </section>
  )
}

// Keyboard focus stops the strip, so the focused tile has to be scrolled to.
function showFocusedTool(event) {
  if (event.target.matches(':focus-visible')) event.target.scrollIntoView({ block: 'nearest', inline: 'center' })
}

export default function Home() {
  return (
    <div className="home">
      <Hero />

      <section
        className="tool-strip"
        onFocus={showFocusedTool}
        onBlur={event => { event.currentTarget.scrollLeft = 0 }}
      >
        <div className="tool-track">
          {[0, 1, 2].map(copy => (
            <div className="tool-group" key={copy} aria-hidden={copy > 0}>
              {TOOLS.map(tool => (
                <Link className="tool" key={tool.name} to={tool.path} tabIndex={copy > 0 ? -1 : undefined}>
                  <img src={tool.icon} alt="" width="96" height="96" />
                  <span>{tool.name}</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
