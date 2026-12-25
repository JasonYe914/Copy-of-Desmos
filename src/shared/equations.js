import { create, all } from 'mathjs'

// predictable gives NaN instead of complex numbers, and a real cube root for negative numbers.
export const math = create(all, { predictable: true })
// mathjs's own versions are slow and round numbers that are only close to an integer.
math.import({ floor: Math.floor, ceil: Math.ceil, round: Math.round }, { override: true })

// mathjs looks for a fraction matching the exponent in up to millions of steps, so only the
// exponents that give a negative number a real power are looked for here: thirds, fifths and so on.
const MAX_ROOT = 15
function realPow(x, y) {
  if (x >= 0 || Number.isInteger(y)) return Math.pow(x, y)
  if (!Number.isFinite(y)) return (x < -1 && y > 0) || (x > -1 && y < 0) ? NaN : Math.pow(x, y)
  for (let root = 3; root <= MAX_ROOT; root += 2) {
    const power = Math.round(y * root)
    if (Math.abs(y * root - power) <= 1e-12 * Math.abs(power)) {
      return (power % 2 === 0 ? 1 : -1) * Math.pow(-x, y)
    }
  }
  return NaN
}
const mathjsPow = math.pow
math.import({
  pow: math.typed('pow', { 'number, number': realPow, 'any, any': (x, y) => mathjsPow(x, y) }),
}, { override: true })

const VARIABLES = ['x', 'y', 'z']
const CONSTANTS = ['pi', 'e', 'tau', 'phi']
const ONE_ARGUMENT_FUNCTIONS = [
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot',
  'asin', 'acos', 'atan', 'asec', 'acsc', 'acot',
  'sinh', 'cosh', 'tanh', 'sech', 'csch', 'coth',
  'asinh', 'acosh', 'atanh', 'asech', 'acsch', 'acoth',
  'sqrt', 'cbrt', 'abs', 'exp', 'ln', 'log10', 'log2',
  'floor', 'ceil', 'round', 'sign', 'factorial', 'gamma',
]
// How few and how many values each function takes
const FUNCTIONS = new Map([
  ...ONE_ARGUMENT_FUNCTIONS.map(name => [name, [1, 1]]),
  ['log', [1, 2]],
  ['nthRoot', [1, 2]],
  ['mod', [2, 2]],
  ['min', [1, Infinity]],
  ['max', [1, Infinity]],
])
const ALIASES = new Map([
  ...['sin', 'cos', 'tan', 'sec', 'csc', 'cot'].flatMap(name => [
    [`arc${name}`, `a${name}`],
    [`arc${name}h`, `a${name}h`],
    [`ar${name}h`, `a${name}h`],
  ]),
])
const OPERATORS = new Set(['+', '-', '*', '/', '^', '!', '%'])
const SYMBOLS = new Set(['+', '-', '*', '/', '^', '!', '%', '(', ')', '|', ',', '√'])
// What may follow "√x" without leaving it unclear how far the root reaches
const AFTER_ROOT = new Set([undefined, '+', '-', '*', '/', ')', '|', ','])
const CHARACTERS = { 'π': ' pi ', '×': '*', '÷': '/', '·': '*', '−': '-' }
const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹'
const SUPERSCRIPT_RUN = /(⁻?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g
// Letters such as 𝑥, as copied from typeset maths
const MATH_LETTERS = /[\u{1D400}-\u{1D7FF}ℎ]/gu
const TOKEN = /((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\S)/gu
const MAX_LENGTH = 500
const TOO_LONG = `That's too long. Use ${MAX_LENGTH} characters or fewer.`
const TRIG_FUNCTIONS = ['sin', 'cos', 'tan', 'cot']

class InputError extends Error {}

function normalise(text) {
  return text
    .replace(MATH_LETTERS, letter => letter.normalize('NFKC'))
    .replace(SUPERSCRIPT_RUN, (run, minus, digits) => {
      const exponent = [...digits].map(digit => SUPERSCRIPTS.indexOf(digit)).join('')
      return minus ? `^(-${exponent}) ` : `^${exponent} `
    })
    .replace(/[π×÷·−]/g, character => CHARACTERS[character])
}

function isKnown(name) {
  return FUNCTIONS.has(name) || ALIASES.has(name) || CONSTANTS.includes(name) || VARIABLES.includes(name)
}

// "xy" means x times y, and "xsin(x)" means x times sin(x).
function splitName(name) {
  const names = []
  let rest = name
  while (!isKnown(rest) && rest.length > 1 && VARIABLES.includes(rest[0])) {
    names.push(rest[0])
    rest = rest.slice(1)
  }
  if (!isKnown(rest)) throw new InputError(`I don't know what "${name}" means.`)
  return [...names, ALIASES.get(rest) ?? rest]
}

function tokenise(text) {
  return [...text.matchAll(TOKEN)].flatMap(([token, number, name, symbol]) => {
    if (number) return [{ type: 'number', text: token }]
    if (name) {
      return splitName(name).map(part => ({ type: FUNCTIONS.has(part) ? 'function' : 'value', text: part }))
    }
    if (!SYMBOLS.has(symbol)) throw new InputError(`"${symbol}" can't be used here.`)
    return [{ type: 'symbol', text: symbol }]
  })
}

// Turns "√(", "√x" and "√2" into calls of sqrt.
function expandRoots(tokens) {
  const root = { type: 'function', text: 'sqrt' }
  const expanded = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    const operand = tokens[i + 1]
    if (token.text !== '√') {
      expanded.push(token)
    } else if (operand?.text === '(') {
      expanded.push(root)
    } else if ((operand?.type === 'number' || operand?.type === 'value') && AFTER_ROOT.has(tokens[i + 2]?.text)) {
      expanded.push(root, { type: 'symbol', text: '(' }, operand, { type: 'symbol', text: ')' })
      i++
    } else {
      throw new InputError('Put brackets after √, like √(x+1).')
    }
  }
  return expanded
}

function isName(token) {
  return token?.type === 'value' || token?.type === 'function'
}

// Rewrites the tokens into text that mathjs reads the way a person would.
function toSource(tokens) {
  const output = []
  const openBars = []
  let depth = 0
  // Whether the last token finishes a value, so that a bar after it can close
  let afterValue = false
  // Where the latest value begins in the output, which is what a % applies to
  let operandStart = 0
  const openStarts = []

  tokens.forEach((token, index) => {
    const { type, text } = token
    const next = tokens[index + 1]

    if (type === 'function' && next?.text !== '(') {
      throw new InputError(`Put brackets after ${text}, like ${text}(x).`)
    }

    if (text === '|') {
      if (afterValue && openBars.at(-1) === depth) {
        openBars.pop()
        output.push(')')
        operandStart = openStarts.pop()
        afterValue = true
      } else {
        if (afterValue) output.push('*')
        openBars.push(depth)
        openStarts.push(output.length)
        output.push('abs', '(')
        afterValue = false
      }
      return
    }

    // The * is always written, as mathjs would otherwise make "x/2x" mean x/(2x). Two numbers in a row
    // are left to be reported as a mistake.
    const startsValue = type === 'number' || isName(token) || text === '('
    if (afterValue && startsValue && !(type === 'number' && tokens[index - 1].type === 'number')) {
      output.push('*')
    }
    if (text === '(') {
      depth++
      openStarts.push(tokens[index - 1]?.type === 'function' ? output.length - 1 : output.length)
    }
    if (text === ')') {
      if (openBars.at(-1) === depth) throw new InputError('Every | needs a matching |.')
      if (depth === 0) throw new InputError('There is a ) without a matching (.')
      depth--
      operandStart = openStarts.pop()
    }
    if (type === 'number' || type === 'value') operandStart = output.length

    // A % is a remainder only when a value follows it. Otherwise it means "divided by 100".
    if (text === '%' && afterValue) {
      const closesBar = next?.text === '|' && openBars.at(-1) === depth
      const isRemainder = next?.type === 'number' || isName(next) || next?.text === '(' ||
        (next?.text === '|' && !closesBar)
      if (!isRemainder) {
        output.splice(operandStart, 0, '(')
        output.push('/', '100', ')')
        return
      }
      output.push(text)
      afterValue = false
      return
    }

    output.push(text)
    afterValue = type === 'number' || type === 'value' || text === ')' || text === '!'
  })

  const last = tokens.at(-1)?.text
  if (!last || depth > 0 || ['+', '-', '*', '/', '^', '('].includes(last)) {
    throw new InputError("This isn't finished yet.")
  }
  if (openBars.length > 0) throw new InputError('Every | needs a matching |.')
  return output.join(' ')
}

// Only plain arithmetic is allowed, so nothing typed can assign, build data or reach other mathjs features.
function checkNode(node, variables) {
  if (node.isConstantNode && typeof node.value === 'number') return
  if (node.isSymbolNode && VARIABLES.includes(node.name)) {
    variables.add(node.name)
    return
  }
  if (node.isSymbolNode && CONSTANTS.includes(node.name)) return
  if (node.isParenthesisNode) {
    checkNode(node.content, variables)
    return
  }
  if (node.isOperatorNode && OPERATORS.has(node.op)) {
    node.args.forEach(argument => checkNode(argument, variables))
    return
  }
  if (node.isFunctionNode && node.fn.isSymbolNode && FUNCTIONS.has(node.fn.name)) {
    const [fewest, most] = FUNCTIONS.get(node.fn.name)
    if (node.args.length < fewest || node.args.length > most) {
      throw new InputError(`${node.fn.name} has the wrong number of values in its brackets.`)
    }
    node.args.forEach(argument => checkNode(argument, variables))
    return
  }
  throw new InputError("I can't read this. Check the operators and brackets.")
}

// ln is natural and a plain log is base 10, as on calculators. mathjs calls the natural one log.
function renameLogs(node) {
  const mapped = node.map(renameLogs)
  if (!mapped.isFunctionNode) return mapped
  if (mapped.fn.name === 'ln') return new math.FunctionNode('log', mapped.args)
  if (mapped.fn.name === 'log' && mapped.args.length === 1) return new math.FunctionNode('log10', mapped.args)
  return mapped
}

function readExpression(text) {
  const source = toSource(expandRoots(tokenise(text)))
  let node
  try {
    node = math.parse(source)
  } catch {
    throw new InputError("I can't read this. Check the operators and brackets.")
  }
  const variables = new Set()
  checkNode(node, variables)
  return { node: renameLogs(node), variables }
}

// The result takes the variables in the order given. It never throws, and gives NaN for non-real values.
function compileNode(node, names) {
  const code = node.compile()
  return (...values) => {
    const scope = {}
    names.forEach((name, index) => {
      scope[name] = values[index]
    })
    try {
      const result = code.evaluate(scope)
      return typeof result === 'number' ? result : NaN
    } catch {
      return NaN
    }
  }
}

function implicitEquation(left, right, names) {
  const leftValue = compileNode(left.node, names)
  const rightValue = compileNode(right.node, names)
  return { kind: 'implicit', evaluate: (...values) => leftValue(...values) - rightValue(...values) }
}

// For "y = ..." written either way round, returns the other side.
function solvedFor(variable, left, right) {
  const isAlone = ({ node }) => {
    const inner = node.isParenthesisNode ? node.content : node
    return inner.isSymbolNode && inner.name === variable
  }
  if (isAlone(left) && !right.variables.has(variable)) return right
  if (isAlone(right) && !left.variables.has(variable)) return left
  return null
}

function splitSides(text) {
  const normalised = normalise(text)
  if (/[<>≤≥≠]|!=/.test(normalised)) {
    throw new InputError("Inequalities can't be graphed yet. Use an equals sign.")
  }
  const sides = normalised.split('=')
  if (sides.length > 2) throw new InputError('Use only one equals sign.')
  return sides
}

// Matches a left side such as "f(x)" or "g(x, y)".
function readHeader(sides) {
  const match = sides.length === 2 && sides[0].match(/^\s*([A-Za-z])\s*\(\s*(x)\s*(?:,\s*(y)\s*)?\)\s*$/)
  if (!match) return null
  const [, name, ...parameters] = match
  return { name, parameters: parameters.filter(Boolean) }
}

function readFunctionBody(header, text) {
  const body = readExpression(text)
  if ([...body.variables].some(variable => !header.parameters.includes(variable))) {
    throw new InputError(`${header.name}(${header.parameters}) can only use ${header.parameters.join(' and ')}.`)
  }
  return body
}

function read2d(text) {
  const sides = splitSides(text)
  const header = readHeader(sides)
  if (header?.parameters.length === 1) {
    const { node } = readFunctionBody(header, sides[1])
    return { kind: 'y', evaluate: compileNode(node, ['x']), node }
  }

  const expressions = sides.map(readExpression)
  const variables = new Set(expressions.flatMap(expression => [...expression.variables]))
  if (variables.has('z')) throw new InputError('z needs the 3D grapher. Use x and y here.')

  const [left, right] = expressions
  if (!right) {
    if (variables.has('y')) throw new InputError('Add an equals sign to use y, like y = x.')
    return { kind: 'y', evaluate: compileNode(left.node, ['x']), node: left.node }
  }
  if (variables.size === 0) throw new InputError('There is no x or y to plot.')

  const yFormula = solvedFor('y', left, right)
  if (yFormula) return { kind: 'y', evaluate: compileNode(yFormula.node, ['x']), node: yFormula.node }
  const xFormula = solvedFor('x', left, right)
  if (xFormula) return { kind: 'x', evaluate: compileNode(xFormula.node, ['y']) }
  return implicitEquation(left, right, ['x', 'y'])
}

function read3d(text) {
  const sides = splitSides(text)
  const header = readHeader(sides)
  const surface = ({ node }) => ({ kind: 'z', evaluate: compileNode(node, ['x', 'y']), node })
  if (header) return surface(readFunctionBody(header, sides[1]))

  const [left, right] = sides.map(readExpression)
  if (!right) {
    if (left.variables.has('z')) throw new InputError('Add an equals sign to use z, like z = x + y.')
    return surface(left)
  }
  if (left.variables.size + right.variables.size === 0) {
    throw new InputError('There is no x, y or z to plot.')
  }
  const zFormula = solvedFor('z', left, right)
  return zFormula ? surface(zFormula) : implicitEquation(left, right, VARIABLES)
}

export function parseEquation(text, dimension = 2) {
  if (!text.trim()) return { kind: 'empty' }
  if (text.length > MAX_LENGTH) return { kind: 'error', message: TOO_LONG }
  try {
    return dimension === 3 ? read3d(text) : read2d(text)
  } catch (error) {
    if (!(error instanceof InputError)) throw error
    return { kind: 'error', message: error.message }
  }
}

// Sums such as 0.1 + 0.2 - 0.3, and trigonometry such as sin(pi), can miss 0 by a rounding error.
// A number that is simply tiny, such as 1e-20 or 10^-20, is left as typed.
function canLeaveNoise(node) {
  const usesPi = part => part.filter(inner => inner.isSymbolNode && ['pi', 'tau'].includes(inner.name)).length > 0
  return node.filter(part =>
    (part.isOperatorNode && (part.fn === 'add' || part.fn === 'subtract')) ||
    (part.isFunctionNode && TRIG_FUNCTIONS.includes(part.fn.name) && usesPi(part))).length > 0
}

export function parseNumber(text) {
  if (!text.trim()) return { message: 'Type a number.' }
  if (text.length > MAX_LENGTH) return { message: TOO_LONG }
  try {
    const { node, variables } = readExpression(normalise(text))
    if (variables.size > 0) return { message: 'Type a number, without x, y or z.' }
    let value = compileNode(node, [])()
    if (Math.abs(value) < 1e-15 && canLeaveNoise(node)) value = 0
    return Number.isFinite(value) ? { value } : { message: "That isn't a finite number." }
  } catch (error) {
    if (!(error instanceof InputError)) throw error
    return { message: error.message }
  }
}

// scale is the size of the numbers the value was worked out from. Anything tiny beside it is
// floating point noise, as in sin(pi). A scale of 0 shows every value as it is.
export function formatNumber(value, digits = 6, scale = 1) {
  if (Number.isNaN(value)) return 'undefined'
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '−∞'
  if (Math.abs(value) <= 1e-12 * scale) return '0'
  // Rounding never changes a digit before the decimal point: whole numbers are shown in full, and a
  // number with as many whole digits as asked for is rounded to the nearest whole number.
  const size = Math.abs(value)
  const whole = Math.round(value)
  const isShownWhole = size <= 1e15 && (size >= 10 ** (digits - 1) || Math.abs(value - whole) <= 1e-13 * size)
  const shown = isShownWhole ? whole : Number(value.toPrecision(digits))
  return String(shown).replaceAll('-', '−')
}

// How tightly a piece of formula holds together; looser pieces need brackets inside tighter ones.
const SUM = 1
const PRODUCT = 2
const POWER = 4
const ATOM = 5

function atom(text) {
  return { text, level: ATOM }
}

function bracketed(part, level) {
  return part.level < level ? `(${part.text})` : part.text
}

// The value of a whole number exponent such as 2 or -1, or null for anything else.
function wholeNumber(node) {
  if (node.isParenthesisNode) return wholeNumber(node.content)
  if (node.isOperatorNode && node.fn === 'unaryMinus') {
    const value = wholeNumber(node.args[0])
    return value === null ? null : -value
  }
  return node.isConstantNode && Number.isInteger(node.value) && Math.abs(node.value) < 1000 ? node.value : null
}

function withoutParentheses(node) {
  return node.isParenthesisNode ? withoutParentheses(node.content) : node
}

// a/b/c is shown as a/(b·c), which has the same value and is easier to read.
function formatDivision(node) {
  let numerator = node
  const denominators = []
  while (numerator.isOperatorNode && numerator.fn === 'divide') {
    denominators.unshift(numerator.args[1])
    numerator = withoutParentheses(numerator.args[0])
  }
  const denominator = denominators.reduce((product, factor) =>
    new math.OperatorNode('*', 'multiply', [product, factor]))
  const top = bracketed(formatPart(numerator), PRODUCT)
  return { text: `${top}/${bracketed(formatPart(denominator), POWER)}`, level: PRODUCT }
}

function formatOperator(node) {
  if (node.fn === 'divide') return formatDivision(node)
  const [left, right] = node.args.map(formatPart)

  if (node.fn === 'unaryMinus') return { text: `−${bracketed(left, PRODUCT)}`, level: PRODUCT }
  if (node.fn === 'unaryPlus') return left
  if (node.fn === 'factorial') return atom(`${bracketed(left, ATOM)}!`)
  if (node.fn === 'mod') return atom(`mod(${left.text}, ${right.text})`)

  if (node.fn === 'add' || node.fn === 'subtract') {
    let sign = node.fn === 'add' ? '+' : '−'
    let term = node.fn === 'add' ? right.text : bracketed(right, PRODUCT)
    // "a + −b" reads better as "a − b", and "a − −b" as "a + b".
    if (term.startsWith('−')) {
      sign = sign === '+' ? '−' : '+'
      term = term.slice(1)
    }
    return { text: `${left.text} ${sign} ${term}`, level: SUM }
  }

  if (node.fn === 'multiply') {
    if (left.text === '−1') return { text: `−${bracketed(right, PRODUCT)}`, level: PRODUCT }
    const first = bracketed(left, PRODUCT)
    const second = right.text.startsWith('−') ? `(${right.text})` : bracketed(right, PRODUCT)
    const canTouch = /^−?[\d.]+$/.test(first) && /^[a-zπ(√|]/.test(second)
    return { text: `${first}${canTouch ? '' : '·'}${second}`, level: PRODUCT }
  }

  const base = bracketed(left, ATOM)
  const exponent = wholeNumber(node.args[1])
  if (exponent === null) return { text: `${base}^${bracketed(right, ATOM)}`, level: POWER }
  const digits = [...String(Math.abs(exponent))].map(digit => SUPERSCRIPTS[digit]).join('')
  return { text: `${base}${exponent < 0 ? '⁻' : ''}${digits}`, level: POWER }
}

function formatPart(node) {
  if (node.isConstantNode) {
    const text = formatNumber(node.value, 6, 0)
    return { text, level: text.startsWith('−') ? PRODUCT : ATOM }
  }
  if (node.isSymbolNode) return atom(node.name === 'pi' ? 'π' : node.name)
  if (node.isParenthesisNode) return formatPart(node.content)
  if (node.isOperatorNode) return formatOperator(node)

  const args = node.args.map(argument => formatPart(argument).text)
  let name = node.fn.name
  if (name === 'abs') return atom(`|${args[0]}|`)
  if (name === 'sqrt') return atom(`√(${args[0]})`)
  if (name === 'log' && args.length === 1) name = 'ln'
  else if (name === 'log10') name = 'log'
  return atom(`${name}(${args.join(', ')})`)
}

export function formatFormula(node) {
  return formatPart(node).text
}
