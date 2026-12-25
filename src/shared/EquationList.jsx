import { useEffect, useId, useRef, useState } from 'react'
import { createEquation } from './plot.js'

const SCREEN_READER_ONLY = {
  position: 'absolute', width: 1, height: 1, margin: -1, overflow: 'hidden', clipPath: 'inset(50%)',
}

// Reads a message out once typing pauses. The region stays on the page, as screen readers
// often miss one that appears together with its text.
export function Announcer({ message }) {
  const [spoken, setSpoken] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setSpoken(message), 1000)
    return () => clearTimeout(timer)
  }, [message])

  return <p role="status" style={SCREEN_READER_ONLY}>{spoken}</p>
}

// messages are errors, and notes say something about a valid equation. Both are keyed by equation id.
export default function EquationList({
  title, equations, onChange, messages = {}, notes = {}, placeholder, hint,
}) {
  const listId = useId()
  const inputsRef = useRef(new Map())
  // The id of a row to focus once it has been rendered
  const focusRef = useRef(null)

  useEffect(() => {
    if (focusRef.current === null) return
    inputsRef.current.get(focusRef.current)?.focus()
    focusRef.current = null
  }, [equations])

  function updateText(id, text) {
    onChange(equations.map(equation => equation.id === id ? { ...equation, text } : equation))
  }

  function addEquation() {
    const added = createEquation('', equations)
    focusRef.current = added.id
    onChange([...equations, added])
  }

  function deleteEquation(index, moveFocus) {
    const equation = equations[index]
    if (equations.length === 1) {
      if (moveFocus) inputsRef.current.get(equation.id).focus()
      onChange([{ ...equation, text: '' }])
      return
    }
    const neighbour = equations[index === 0 ? 1 : index - 1]
    if (moveFocus) focusRef.current = neighbour.id
    onChange(equations.filter(other => other !== equation))
  }

  function handleKeyDown(event, index) {
    const { text } = equations[index]
    const next = equations[index + 1]

    if (event.key === 'Enter') {
      if (next) inputsRef.current.get(next.id).focus()
      else if (text.trim()) addEquation()
    } else if (event.key === 'Backspace' && text === '' && equations.length > 1) {
      // Otherwise the same key press would also erase from the row that gets focus.
      event.preventDefault()
      deleteEquation(index, true)
    }
  }

  const announcement = equations
    .map((equation, index) => {
      const text = messages[equation.id] ?? notes[equation.id]
      return text ? `Equation ${index + 1}: ${text}` : ''
    })
    .filter(Boolean)
    .join(' ')

  return (
    <>
      <h2>{title}</h2>
      <div className="expression-list">
        {equations.map((equation, index) => {
          const message = messages[equation.id]
          const note = !message && notes[equation.id]
          const messageId = `${listId}-${equation.id}`
          return (
            <div className="expression-item" key={equation.id}>
              <div className="expression-row">
                <span className="swatch" style={{ backgroundColor: equation.color }} aria-hidden="true">
                  {index + 1}
                </span>
                <input
                  ref={input => {
                    if (input) inputsRef.current.set(equation.id, input)
                    else inputsRef.current.delete(equation.id)
                  }}
                  value={equation.text}
                  onChange={event => updateText(equation.id, event.target.value)}
                  onKeyDown={event => handleKeyDown(event, index)}
                  placeholder={placeholder}
                  aria-label={`Equation ${index + 1}`}
                  aria-invalid={message ? true : undefined}
                  aria-describedby={message || note ? messageId : undefined}
                  autoCapitalize="off"
                  autoComplete="off"
                  spellCheck="false"
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Delete equation ${index + 1}`}
                  // detail is 0 for keyboard presses; focusing after a tap would open the phone keyboard.
                  onClick={event => deleteEquation(index, event.detail === 0)}
                >
                  ×
                </button>
              </div>
              {/* The key restarts the CSS delay on every change, so it waits until typing pauses. */}
              {message && (
                <p className="field-error expression-error" id={messageId} key={equation.text}>{message}</p>
              )}
              {note && <p className="equations-hint expression-error" id={messageId}>{note}</p>}
            </div>
          )
        })}
      </div>
      <div className="list-footer">
        <button type="button" className="button button--secondary" onClick={addEquation}>Add equation</button>
        {hint && <p className="equations-hint">{hint}</p>}
      </div>
      <Announcer message={announcement} />
    </>
  )
}
