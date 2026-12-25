import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DEFAULT_VIEW, createPlane, drawGrid, zoomView } from './plot.js'

const PAN_PIXELS = 40
const ZOOM_STEP = 1.25
const PAN_KEYS = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: -1 },
}

function panView(view, rightPixels, upPixels) {
  return {
    ...view,
    centerX: view.centerX + rightPixels / view.scale,
    centerY: view.centerY + upPixels / view.scale,
  }
}

function middleAndSpread([first, second]) {
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    spread: Math.hypot(first.x - second.x, first.y - second.y),
  }
}

export default function GraphCanvas({
  view, onViewChange, draw, label, onPointerDown, onPointerMove, onPointerUp, onPointerCancel,
  onKeyDown, cursor, children,
}) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const panelRef = useRef(null)
  const canvasRef = useRef(null)
  const latestRef = useRef({ view, onViewChange })
  const pointersRef = useRef(new Map())
  // { type: 'pan' }, { type: 'pinch' } or { type: 'parent', pointerId }
  const gestureRef = useRef(null)

  const pixelRatio = window.devicePixelRatio || 1

  useLayoutEffect(() => {
    latestRef.current = { view, onViewChange }
  }, [view, onViewChange])

  // Several events can arrive before the next render, so each one builds on the last.
  function changeView(change) {
    const next = change(latestRef.current.view)
    latestRef.current.view = next
    latestRef.current.onViewChange(next)
  }

  function currentPlane() {
    return createPlane(latestRef.current.view, size)
  }

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setSize({
        width: Math.floor(entry.contentRect.width),
        height: Math.floor(entry.contentRect.height)
      })
    })
    observer.observe(panelRef.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
    ctx.clearRect(0, 0, size.width, size.height)
    const plane = createPlane(view, size)
    drawGrid(ctx, plane, getComputedStyle(canvas).fontFamily)
    draw?.(ctx, plane)
  }, [size, view, draw, pixelRatio])

  // React's onWheel is passive, so it can't stop the page from scrolling.
  useEffect(() => {
    const canvas = canvasRef.current
    function handleWheel(event) {
      event.preventDefault()
      const lineHeight = event.deltaMode === 1 ? 16 : 1
      const factor = Math.exp(-event.deltaY * lineHeight * 0.0015)
      const box = canvas.getBoundingClientRect()
      const { view: current, onViewChange: change } = latestRef.current
      const anchor = createPlane(current, size).toMath(event.clientX - box.left, event.clientY - box.top)
      const next = zoomView(current, factor, anchor)
      latestRef.current.view = next
      change(next)
    }
    canvas.addEventListener('wheel', handleWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', handleWheel)
  }, [size])

  function pixelOf(event) {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  function report(callback, event) {
    const pixel = pixelOf(event)
    const plane = currentPlane()
    return callback?.(plane.toMath(pixel.x, pixel.y), event, plane)
  }

  function handlePointerDown(event) {
    const pointers = pointersRef.current
    if (event.button !== 0 || pointers.size >= 2) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, pixelOf(event))

    if (pointers.size === 2) {
      if (gestureRef.current.type === 'parent') report(onPointerCancel, event)
      gestureRef.current = { type: 'pinch' }
    } else if (report(onPointerDown, event) === true) {
      gestureRef.current = { type: 'parent', pointerId: event.pointerId }
    } else {
      gestureRef.current = { type: 'pan' }
    }
  }

  function handlePointerMove(event) {
    const pointers = pointersRef.current
    const last = pointers.get(event.pointerId)
    if (!last) {
      if (event.buttons === 0) report(onPointerMove, event)
      return
    }

    const before = [...pointers.values()]
    const pixel = pixelOf(event)
    pointers.set(event.pointerId, pixel)
    const gesture = gestureRef.current

    if (gesture.type === 'parent') {
      report(onPointerMove, event)
    } else if (gesture.type === 'pan') {
      changeView(current => panView(current, last.x - pixel.x, pixel.y - last.y))
    } else {
      const from = middleAndSpread(before)
      const to = middleAndSpread([...pointers.values()])
      changeView(current => {
        const anchor = createPlane(current, size).toMath(from.x, from.y)
        const zoomed = zoomView(current, from.spread > 0 ? to.spread / from.spread : 1, anchor)
        return panView(zoomed, from.x - to.x, to.y - from.y)
      })
    }
  }

  function finishPointer(event, callback) {
    const pointers = pointersRef.current
    if (!pointers.delete(event.pointerId)) return
    if (gestureRef.current.type === 'parent') report(callback, event)
    // The finger left over from a pinch carries on as a drag.
    gestureRef.current = pointers.size > 0 ? { type: 'pan' } : null
  }

  function zoomBy(factor) {
    changeView(current => zoomView(current, factor, { x: current.centerX, y: current.centerY }))
  }

  function resetView() {
    changeView(() => DEFAULT_VIEW)
  }

  function handleKeyDown(event) {
    if (onKeyDown?.(event, currentPlane()) === true) return
    if (event.ctrlKey || event.metaKey || event.altKey) return

    const pan = PAN_KEYS[event.key]
    if (pan) changeView(current => panView(current, pan.x * PAN_PIXELS, pan.y * PAN_PIXELS))
    else if (event.key === '+' || event.key === '=') zoomBy(ZOOM_STEP)
    else if (event.key === '-' || event.key === '_') zoomBy(1 / ZOOM_STEP)
    else if (event.key === '0') resetView()
    else return
    event.preventDefault()
  }

  return (
    <div className="graph-panel" ref={panelRef}>
      <canvas
        className="canva"
        ref={canvasRef}
        width={Math.round(size.width * pixelRatio)}
        height={Math.round(size.height * pixelRatio)}
        style={{ width: size.width, height: size.height, cursor }}
        role="application"
        aria-label={label}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={event => finishPointer(event, onPointerUp)}
        onPointerCancel={event => finishPointer(event, onPointerCancel)}
        onLostPointerCapture={event => finishPointer(event, onPointerCancel)}
        onKeyDown={handleKeyDown}
      />
      <div className="graph-controls">
        <button type="button" className="icon-button" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>+</button>
        <button type="button" className="icon-button" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>−</button>
        <button type="button" className="icon-button" aria-label="Reset view" onClick={resetView}>⌂</button>
      </div>
      {children}
    </div>
  )
}
