import { create, all } from 'mathjs'

// Extra digits beyond those shown, so results such as 1 ÷ 3 × 3 come out as 1.
const math = create(all, { number: 'BigNumber', precision: 64 })

const MAX_DIGITS = 12
const SIGNS = { '+': '+', '-': '−', '*': '×', '/': '÷' }
const DIVIDE_BY_ZERO = "Can't divide by zero"

// tokens alternates numbers and operators, all as strings. entry is the number being
// typed or worked out, and is null straight after an operator.
export const initialState = {
  tokens: [],
  entry: '0',
  computed: false, // entry is a result, so typing replaces it
  equation: null, // the finished sum, once = has been pressed
  error: null,
}

function isOperator(key) {
  return Object.hasOwn(SIGNS, key)
}

// Adding up leftovers of rounding, such as 1 ÷ 3 × 3 − 1, must give exactly 0.
function add(a, b) {
  const sum = math.add(a, b)
  const largest = math.max(math.abs(a), math.abs(b))
  // lessThan, because math.smaller treats tiny differences as equal.
  return sum.abs().lessThan(largest.times('1e-40')) ? math.bignumber(0) : sum
}

// Multiplication and division happen before addition and subtraction.
function evaluate(tokens) {
  let total = math.bignumber(0)
  let term = math.bignumber(tokens[0])
  for (let i = 1; i < tokens.length; i += 2) {
    const operator = tokens[i]
    const number = math.bignumber(tokens[i + 1])
    if (operator === '*') {
      term = math.multiply(term, number)
    } else if (operator === '/') {
      term = math.divide(term, number)
    } else {
      total = add(total, term)
      term = operator === '-' ? math.unaryMinus(number) : number
    }
  }
  return add(total, term)
}

function formatValue(value) {
  return math.format(math.bignumber(value), { precision: 12, lowerExp: -7, upperExp: 12 }).replaceAll('-', '−')
}

function formatExpression(tokens) {
  return tokens.map((token, i) => i % 2 ? SIGNS[token] : formatValue(token)).join(' ')
}

function typeCharacter(state, key) {
  const fresh = state.computed || state.entry === null
  const entry = fresh ? '0' : state.entry
  let next
  if (key === '.') {
    if (entry.includes('.')) return state
    next = `${entry}.`
  } else if (entry === '0' || entry === '-0') {
    next = entry.replace('0', key)
  } else {
    if (entry.replace(/\D/g, '').length >= MAX_DIGITS) return state
    next = entry + key
  }
  return { ...state, entry: next, computed: false, equation: null }
}

function changeSign(state) {
  const entry = state.entry ?? '0'
  const next = entry.startsWith('-') ? entry.slice(1) : `-${entry}`
  return { ...state, entry: next, equation: null }
}

function backspace(state) {
  if (state.equation !== null || state.entry === null) return state
  const shorter = state.computed ? '' : state.entry.slice(0, -1)
  const entry = shorter === '' || shorter === '-' ? '0' : shorter
  return { ...state, entry, computed: false }
}

function divisionByZero(tokens) {
  return { ...initialState, equation: formatExpression(tokens), error: DIVIDE_BY_ZERO }
}

function addOperator(state, operator) {
  if (state.entry === null) return { ...state, tokens: [...state.tokens.slice(0, -1), operator] }
  const tokens = [...state.tokens, state.entry]
  if (!evaluate(tokens).isFinite()) return divisionByZero(tokens)
  return { ...initialState, tokens: [...tokens, operator], entry: null }
}

function percent(state) {
  if (state.entry === null) return state
  let value = math.divide(math.bignumber(state.entry), 100)
  const operator = state.tokens.at(-1)
  // In 200 + 10%, the 10% means 10% of 200.
  if (operator === '+' || operator === '-') {
    value = math.multiply(value, evaluate(state.tokens.slice(0, -1)))
  }
  return { ...state, entry: value.toString(), computed: true, equation: null }
}

function equals(state) {
  if (state.equation !== null) return state
  const tokens = state.entry === null ? state.tokens.slice(0, -1) : [...state.tokens, state.entry]
  const result = evaluate(tokens)
  if (!result.isFinite()) return divisionByZero(tokens)
  return { ...initialState, entry: result.toString(), computed: true, equation: `${formatExpression(tokens)} =` }
}

// key is a digit, ".", "+", "-", "*", "/", "%", "=", "sign", "backspace" or "clear".
export function press(state, key) {
  if (key === 'clear') return initialState
  const isCharacter = /^[0-9.]$/.test(key)
  if (state.error) return isCharacter ? typeCharacter(initialState, key) : state
  if (isCharacter) return typeCharacter(state, key)
  if (isOperator(key)) return addOperator(state, key)
  if (key === '%') return percent(state)
  if (key === '=') return equals(state)
  if (key === 'sign') return changeSign(state)
  if (key === 'backspace') return backspace(state)
  return state
}

export function getDisplay(state) {
  const expression = state.equation ?? formatExpression(state.tokens)
  if (state.error) return { expression, value: state.error }
  if (state.entry === null) return { expression, value: formatValue(state.tokens.at(-2)) }
  // A typed number is shown as typed, so that "0." and "1.50" don't change under the user.
  const value = state.computed ? formatValue(state.entry) : state.entry.replace('-', '−')
  return { expression, value }
}
