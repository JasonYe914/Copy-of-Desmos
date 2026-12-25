import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { CanvasTexture, SRGBColorSpace } from 'three'
import { PLOT_COLORS, formatTick, niceStep, prefersReducedMotion } from './plot.js'

// Half the width of the box on screen, in world units, whatever the range is.
const BOX = 5
const Z_UP = [-Math.PI / 2, 0, 0]
const CAMERA_POSITION = [7, 21, 12]
const FIELD_OF_VIEW = 40
const DISTANCE_LIMITS = { min: 6, max: 90 }
const ZOOM_STEP = 1.25
const ORBIT_STEP = Math.PI / 12
const LABEL_PIXELS = 21
const ORBIT_KEYS = {
  ArrowLeft: { azimuth: -1, polar: 0 },
  ArrowRight: { azimuth: 1, polar: 0 },
  ArrowUp: { azimuth: 0, polar: -1 },
  ArrowDown: { azimuth: 0, polar: 1 },
}

function hasWebGL() {
  const context = document.createElement('canvas').getContext('webgl2')
  // Browsers allow only a few live contexts, so the one made for this check is released.
  context?.getExtension('WEBGL_lose_context')?.loseContext()
  return Boolean(context)
}

// A panel taller than it is wide gets a wider angle, so the sides of the box stay in view.
function fieldOfView({ width, height }) {
  if (!width || width >= height) return FIELD_OF_VIEW
  const halfTangent = Math.tan((FIELD_OF_VIEW * Math.PI) / 360)
  return (Math.atan((halfTangent * height) / width) * 360) / Math.PI
}

function FitCamera() {
  const size = useThree(state => state.size)
  const get = useThree(state => state.get)

  useEffect(() => {
    const { camera, invalidate } = get()
    camera.fov = fieldOfView(size)
    camera.updateProjectionMatrix()
    invalidate()
  }, [size, get])

  return null
}

function Label({ text, position }) {
  const size = useThree(state => state.size)

  const { texture, aspect } = useMemo(() => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const font = '48px Bahnschrift, "DIN Alternate", sans-serif'
    ctx.font = font
    canvas.width = Math.ceil(ctx.measureText(text).width) + 16
    canvas.height = 64
    // Resizing the canvas resets its context.
    ctx.font = font
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 8
    ctx.strokeStyle = '#FFFFFF'
    ctx.strokeText(text, canvas.width / 2, 32)
    ctx.fillStyle = PLOT_COLORS.axis
    ctx.fillText(text, canvas.width / 2, 32)
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    return { texture, aspect: canvas.width / canvas.height }
  }, [text])

  useEffect(() => () => texture.dispose(), [texture])

  // Without size attenuation, this keeps the text the same number of pixels tall on every screen.
  const height = (LABEL_PIXELS / size.height) * 2 * Math.tan((fieldOfView(size) * Math.PI) / 360)

  return (
    <sprite position={position} scale={[height * aspect, height, 1]}>
      <spriteMaterial map={texture} sizeAttenuation={false} depthWrite={false} />
    </sprite>
  )
}

function Lines({ points, color }) {
  const positions = useMemo(() => new Float32Array(points.flat()), [points])
  return (
    <lineSegments>
      <bufferGeometry key={positions.length}>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color={color} />
    </lineSegments>
  )
}

// Everything here is in world units, with z up.
function Axes({ range, axisLabels }) {
  const unit = BOX / range
  const isSmall = useThree(state => Math.min(state.size.width, state.size.height) < 500)

  const { grid, axes } = useMemo(() => {
    const step = niceStep(range / 5)
    const count = Math.floor(range / step + 1e-9)
    const grid = []
    for (let i = -count; i <= count; i++) {
      // The axes already lie along the middle lines.
      if (i === 0) continue
      const at = (i * step * BOX) / range
      grid.push([at, -BOX, 0], [at, BOX, 0], [-BOX, at, 0], [BOX, at, 0])
    }
    const end = BOX + 0.3
    const axes = [
      [-BOX, 0, 0], [end, 0, 0],
      [0, -BOX, 0], [0, end, 0],
      [0, 0, -BOX], [0, 0, end],
    ]
    return { grid, axes }
  }, [range])

  const tickStep = niceStep(range / 3)
  const tickCount = Math.floor(range / tickStep + 1e-9)
  const ticks = []
  // On a small screen the labels nearest the origin run into each other, so they are left out.
  const firstTick = isSmall && tickCount > 1 ? 2 : 1
  for (let i = -tickCount; i <= tickCount; i++) {
    if (Math.abs(i) >= firstTick) ticks.push(i * tickStep)
  }

  return (
    <>
      <Lines points={grid} color={PLOT_COLORS.unitGrid} />
      <Lines points={axes} color={PLOT_COLORS.axis} />
      {ticks.map(value => {
        const text = formatTick(value, tickStep)
        const at = value * unit
        return (
          <group key={value}>
            <Label text={text} position={[at, -0.4, 0]} />
            <Label text={text} position={[-0.4, at, 0]} />
            <Label text={text} position={[-0.4, 0, at]} />
          </group>
        )
      })}
      <Label text={axisLabels[0]} position={[BOX + 0.8, 0, 0]} />
      <Label text={axisLabels[1]} position={[0, BOX + 0.8, 0]} />
      <Label text={axisLabels[2]} position={[0, 0, BOX + 0.8]} />
    </>
  )
}

export default function Scene3D({ range = 5, axisLabels = ['x', 'y', 'z'], label, children }) {
  const [supported] = useState(hasWebGL)
  const controlsRef = useRef(null)

  function zoomBy(factor) {
    const controls = controlsRef.current
    const distance = controls.getDistance()
    const next = Math.min(Math.max(distance / factor, DISTANCE_LIMITS.min), DISTANCE_LIMITS.max)
    // The controls always look at the origin, because panning is off.
    controls.object.position.multiplyScalar(next / distance)
    controls.update()
  }

  // Jumps to the end of any movement still easing out.
  function finishEasing() {
    const controls = controlsRef.current
    const damping = controls.enableDamping
    controls.enableDamping = false
    controls.update()
    controls.enableDamping = damping
  }

  function resetView() {
    // Movement still easing out would otherwise carry on after the reset.
    finishEasing()
    controlsRef.current.reset()
  }

  function orbitBy({ azimuth, polar }) {
    const controls = controlsRef.current
    // Each step starts where the last one was heading, so quick presses don't lose distance.
    finishEasing()
    if (azimuth) controls.setAzimuthalAngle(controls.getAzimuthalAngle() + azimuth * ORBIT_STEP)
    else controls.setPolarAngle(Math.min(Math.max(controls.getPolarAngle() + polar * ORBIT_STEP, 0.01), Math.PI - 0.01))
  }

  function handleKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const orbit = ORBIT_KEYS[event.key]
    if (orbit) orbitBy(orbit)
    else if (event.key === '+' || event.key === '=') zoomBy(ZOOM_STEP)
    else if (event.key === '-' || event.key === '_') zoomBy(1 / ZOOM_STEP)
    else if (event.key === '0') resetView()
    else return
    event.preventDefault()
  }

  if (!supported) {
    return (
      <div className="graph-panel">
        <p className="notice">This browser can't draw 3D graphics, because WebGL isn't available.</p>
      </div>
    )
  }

  return (
    <div className="graph-panel">
      {/* The z-indexes keep the drawing underneath the focus outline. */}
      <div
        className="canva"
        style={{ width: '100%', height: '100%', zIndex: 0, cursor: 'grab' }}
        role="application"
        aria-label={label}
        tabIndex={0}
        onKeyDown={handleKeyDown}
      >
        <Canvas
          flat
          frameloop="demand"
          dpr={[1, 2]}
          camera={{ position: CAMERA_POSITION, fov: FIELD_OF_VIEW }}
          style={{ zIndex: -1 }}
        >
          <FitCamera />
          <OrbitControls
            ref={controlsRef}
            makeDefault
            enablePan={false}
            enableDamping={!prefersReducedMotion()}
            minDistance={DISTANCE_LIMITS.min}
            maxDistance={DISTANCE_LIMITS.max}
          />
          <ambientLight intensity={1.7} />
          <directionalLight position={[3, 6, 4]} intensity={1.6} />
          <directionalLight position={[-4, -3, -2]} intensity={0.9} />
          <group rotation={Z_UP}>
            <Axes range={range} axisLabels={axisLabels} />
            <group scale={BOX / range}>{children}</group>
          </group>
        </Canvas>
      </div>
      <div className="graph-controls">
        <button type="button" className="icon-button" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>+</button>
        <button type="button" className="icon-button" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>−</button>
        <button type="button" className="icon-button" aria-label="Reset view" onClick={resetView}>⌂</button>
      </div>
    </div>
  )
}
