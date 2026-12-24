import { useRef, useEffect, useState } from 'react'
import * as math from 'mathjs'
import './2D.css' 

// The canvas can't read CSS variables, so the plot colours are repeated here.
const PLOT_COLORS = {
  minorGrid: '#E6F2F7',
  unitGrid: '#A9CBDA',
  axis: '#0B2447',
  label: '#4A6078',
  curves: ['#0A4BA8', '#C43E18', '#0B7F73', '#8A3FB5', '#A66300']
}

function Graph2d(){
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 })

  const graphPanelRef = useRef(null)
  const canvasRef = useRef(null)

  const [expressions, setExpressions] = useState([{
    id: 0, 
    text: "" 
  }])

  const scale = 50 // pixels per unit

  const pixelRatio = window.devicePixelRatio || 1

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setCanvasSize({
        width: Math.floor(entry.contentRect.width),
        height: Math.floor(entry.contentRect.height)
      })
    })
    observer.observe(graphPanelRef.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current 
    const ctx = canvas.getContext('2d') 
    const { width, height } = canvasSize

    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
    ctx.clearRect(0, 0, width, height)

    // ===== coordinate transform =====
    function coordToPixel(x, y) {
      return {
        x: width / 2 + x * scale,
        y: height / 2 - y * scale
      }
    }

    // ===== draw grid =====
    const origin = coordToPixel(0, 0)

    function drawLine(fromX, fromY, toX, toY) {
      ctx.beginPath()
      ctx.moveTo(fromX, fromY)
      ctx.lineTo(toX, toY)
      ctx.stroke()
    }

    // 1px lines stay sharp when centred on a half pixel
    const sharpen = position => Math.round(position) + 0.5

    function drawGrid(spacing, color) {
      ctx.strokeStyle = color
      ctx.lineWidth = 1

      for (let x = origin.x % spacing; x <= width; x += spacing) {
        drawLine(sharpen(x), 0, sharpen(x), height)
      }

      for (let y = origin.y % spacing; y <= height; y += spacing) {
        drawLine(0, sharpen(y), width, sharpen(y))
      }
    }

    drawGrid(scale / 5, PLOT_COLORS.minorGrid)
    drawGrid(scale, PLOT_COLORS.unitGrid)

    // ===== draw axes =====
    ctx.strokeStyle = PLOT_COLORS.axis
    ctx.lineWidth = 2
    drawLine(0, origin.y, width, origin.y)
    drawLine(origin.x, 0, origin.x, height)

    // ===== draw labels =====
    const labelSize = 13
    const labelGap = 5
    ctx.font = `${labelSize}px ${getComputedStyle(canvas).fontFamily}`
    ctx.fillStyle = PLOT_COLORS.label

    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    const xUnits = Math.floor(width / 2 / scale)
    for (let unit = -xUnits; unit <= xUnits; unit++) {
      const { x } = coordToPixel(unit, 0)
      const halfWidth = ctx.measureText(unit).width / 2
      if (unit === 0 || x - halfWidth < 0 || x + halfWidth > width) continue
      ctx.fillText(unit, x, origin.y + labelGap)
    }

    ctx.textAlign = 'right'
    ctx.fillText('0', origin.x - labelGap, origin.y + labelGap)

    ctx.textBaseline = 'middle'
    const yUnits = Math.floor(height / 2 / scale)
    for (let unit = -yUnits; unit <= yUnits; unit++) {
      const { y } = coordToPixel(0, unit)
      if (unit === 0 || y - labelSize / 2 < 0 || y + labelSize / 2 > height) continue
      ctx.fillText(unit, origin.x - labelGap, y)
    }

    // ===== draw functions =====
    expressions.forEach((expr, index) => {
      if (!expr.text.trim()) return

      let compiled
      try {
        compiled = math.compile(expr.text)
      } catch {
        return
      }

      ctx.beginPath()
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.strokeStyle = getColor(index)

      let firstPoint = true

      for (let px = 0; px <= width; px++) {
        const x = (px - width / 2) / scale

        let y
        try {
          y = compiled.evaluate({ x })
        } catch {
          firstPoint = true
          continue
        }

        if (!isFinite(y)) {
          firstPoint = true
          continue
        }

        const { y: py } = coordToPixel(0, y)

        if (firstPoint) {
          ctx.moveTo(px, py)
          firstPoint = false
        } else {
          ctx.lineTo(px, py)
        }
      }

      ctx.stroke()
    })

  }, [canvasSize, expressions, pixelRatio])

  function updateExpression(id, newText) {
    setExpressions(prev => 
      prev.map(expr => 
        expr.id === id ? { ...expr, text: newText } : expr
      )
    )
  }

  function addExpression(id) {
    setExpressions(prev => {
      const isLast = prev[prev.length - 1].id === id
      const current = prev.find(e => e.id === id)

      if (!isLast || current.text.trim() === "") {
        return prev
      } 

      return [...prev, { id: Date.now(), text: "" }]
    })
  }

  return (
    <main className="container">
      <div className="graph-panel" ref={graphPanelRef}>
        <canvas 
          className="canva" 
          ref={canvasRef} 
          width={Math.round(canvasSize.width * pixelRatio)} 
          height={Math.round(canvasSize.height * pixelRatio)} 
          style={{ width: canvasSize.width, height: canvasSize.height }}
          role="img"
          aria-label="Graph of the entered equations"
        />
      </div>

      <aside className="equations-sidebar">
        <h2>Equations</h2>
        <div className="expression-list">
          {expressions.map((expr, index) => (
            <ExpressionRow 
              key={expr.id} 
              expr={expr}
              index={index}
              color={getColor(index)}
              onChange={updateExpression}
              onEnter={addExpression}
            />    
          ))} 
        </div>
        <p className="equations-hint">Press Enter to add another equation.</p>
      </aside>
    </main>
  )
}

function ExpressionRow({ expr, index, color, onChange, onEnter }) {
  return ( 
    <label className="expression-row">
      <span className="swatch" style={{ backgroundColor: color }} aria-hidden="true">
        {index + 1}
      </span>
      <input 
        value={expr.text}
        onChange={e => onChange(expr.id, e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') onEnter(expr.id)
        }} 
        placeholder="y = f(x)"
        aria-label={`Equation ${index + 1}`}
      /> 
    </label>
  )
}

// simple color cycling for multiple graphs
function getColor(i) {
  return PLOT_COLORS.curves[i % PLOT_COLORS.curves.length]
}

export default Graph2d
