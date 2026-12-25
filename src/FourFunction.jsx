import { useEffect, useReducer } from 'react'
import { getDisplay, initialState, press } from './math/calculator.js'
import './shared/tools.css'
import './FourFunction.css'

// In reading order for the 4-column grid.
const BUTTONS = [
  { key: 'clear', text: 'C', name: 'Clear', type: 'edit' },
  { key: 'sign', text: '±', name: 'Change sign', type: 'edit' },
  { key: '%', text: '%', name: 'Percent', type: 'edit' },
  { key: '/', text: '÷', name: 'Divide', type: 'operator' },
  { key: '7', text: '7' },
  { key: '8', text: '8' },
  { key: '9', text: '9' },
  { key: '*', text: '×', name: 'Multiply', type: 'operator' },
  { key: '4', text: '4' },
  { key: '5', text: '5' },
  { key: '6', text: '6' },
  { key: '-', text: '−', name: 'Subtract', type: 'operator' },
  { key: '1', text: '1' },
  { key: '2', text: '2' },
  { key: '3', text: '3' },
  { key: '+', text: '+', name: 'Add', type: 'operator' },
  { key: 'backspace', text: '⌫', name: 'Backspace' },
  { key: '0', text: '0' },
  { key: '.', text: '.', name: 'Decimal point' },
  { key: '=', text: '=', name: 'Equals', type: 'equals' },
]

const KEYBOARD = {
  Enter: '=',
  Backspace: 'backspace',
  Escape: 'clear',
  c: 'clear',
  C: 'clear',
  F9: 'sign',
}

// Keeps focus off a clicked button, which a later Enter would otherwise press again.
function dropFocus(event) {
  event.preventDefault()
  document.activeElement.blur()
}

export default function FourFunction() {
  const [state, dispatch] = useReducer(press, initialState)
  const { expression, value } = getDisplay(state)

  // The exponent, such as e+35, is kept together when a long value wraps.
  const [digits, exponent] = value.split(/(?=e[+−])/)

  let valueClass = 'calculator-value'
  if (state.error) valueClass += ' field-error'
  else if (value.length > 14) valueClass += ' calculator-value--long'

  useEffect(() => {
    // The link that opened this page keeps focus, and would take the first Enter.
    document.activeElement.blur()

    function handleKeyDown(event) {
      if (event.ctrlKey || event.altKey || event.metaKey) return
      // A focused button or link handles its own Enter.
      if (event.key === 'Enter' && event.target.closest('button, a')) return
      const key = KEYBOARD[event.key] ?? (/^[0-9.+\-*/%=]$/.test(event.key) ? event.key : null)
      if (!key) return
      event.preventDefault()
      dispatch(key)
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <main className="calculator-page">
      <div className="calculator">
        <h1>Four function</h1>
        <div className="calculator-display" aria-live="polite" aria-atomic="true">
          <p className="calculator-expression">{expression}</p>
          <p className={valueClass}>
            {digits}
            {exponent && <span className="calculator-exponent">{exponent}</span>}
          </p>
        </div>
        <div className="calculator-keys" role="group" aria-label="Calculator keys">
          {BUTTONS.map(button => (
            <button
              key={button.key}
              type="button"
              className={button.type ? `calculator-${button.type}` : undefined}
              aria-label={button.name}
              onMouseDown={dropFocus}
              onClick={() => dispatch(button.key)}
            >
              {button.text}
            </button>
          ))}
        </div>
      </div>
    </main>
  )
}
