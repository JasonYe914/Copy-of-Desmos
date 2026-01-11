import { useRef, useEffect, useState } from 'react'
import * as math from 'mathjs'
import './2D.css' 

function Graph2d(){
  const [canvasSize, setCanvasSize] = useState({ 
    width: window.innerWidth, 
    height: window.innerHeight 
  })

  const canvasRef = useRef(null)

  const [expressions, setExpressions] = useState([{
    id: 0, 
    text: "" 
  }])

  const scale = 50 // pixels per unit

  const updateSize = () => {
    setCanvasSize({ 
      width: window.innerWidth - 530, 
      height: window.innerHeight + 50 
    })
  }

  useEffect(() => {
    updateSize()
    window.addEventListener('resize', updateSize)
    return () => window.removeEventListener('resize', updateSize)
  }, []) 

  useEffect(() => {
    const canvas = canvasRef.current 
    const ctx = canvas.getContext('2d') 
    const { width, height } = canvasSize

    ctx.clearRect(0, 0, width, height)

    // ===== coordinate transform =====
    function coordToPixel(x, y) {
      return {
        x: width / 2 + x * scale,
        y: height / 2 - y * scale
      }
    }

    // ===== draw grid =====
    ctx.strokeStyle = '#868686ff'
    ctx.lineWidth = 0.5

    for (let x = width / 2; x <= width; x += scale) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, height)
      ctx.stroke()
    }

    for (let x = width / 2; x >= 0; x -= scale) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, height)
      ctx.stroke()
    }

    for (let y = height / 2; y <= height; y += scale) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(width, y)
      ctx.stroke()
    }

    for (let y = height / 2; y >= 0; y -= scale) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(width, y)
      ctx.stroke()
    }

    // ===== draw axes =====
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 1

    ctx.beginPath()
    ctx.moveTo(0, height / 2)
    ctx.lineTo(width, height / 2)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(width / 2, 0)
    ctx.lineTo(width / 2, height)
    ctx.stroke()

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
      ctx.lineWidth = 2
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

  }, [canvasSize, expressions])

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
      <canvas 
        className="canva" 
        ref={canvasRef} 
        width={canvasSize.width} 
        height={canvasSize.height} 
      />

      <aside className="equations-sidebar">
        {expressions.map(expr => (
          <ExpressionRow 
            key={expr.id} 
            expr={expr}
            onChange={updateExpression}
            onEnter={addExpression}
          />    
        ))} 
      </aside>
    </main>
  )
}

function ExpressionRow({ expr, onChange, onEnter }) {
  return ( 
    <input 
      className="expression-row"
      value={expr.text}
      onChange={e => onChange(expr.id, e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Enter') onEnter(expr.id)
      }} 
      placeholder="y = f(x)"
    /> 
  )
}

// simple color cycling for multiple graphs
function getColor(i) {
  const colors = [
    '#1f77b4',
    '#ff7f0e',
    '#2ca02c',
    '#d62728',
    '#9467bd'
  ]
  return colors[i % colors.length]
}

export default Graph2d
