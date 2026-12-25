import { describe, expect, it } from 'vitest'
import { formatFormula, formatNumber, math, parseEquation, parseNumber } from './equations.js'

const valueAt = (text, ...values) => parseEquation(text).evaluate(...values)

describe('parseEquation in 2D', () => {
  it('sorts equations into kinds', () => {
    for (const text of ['y = x^2', 'x^2', 'f(x) = x^2', 'g(x)=x', 'x^2 = y', 'x = y', '3']) {
      expect(parseEquation(text).kind, text).toBe('y')
    }
    for (const text of ['x=3', 'x = y^2', '3 = x']) expect(parseEquation(text).kind, text).toBe('x')
    for (const text of ['x^2+y^2=9', 'tan(x)*y=1', 'x^2=4']) {
      expect(parseEquation(text).kind, text).toBe('implicit')
    }
    expect(parseEquation('   ')).toEqual({ kind: 'empty' })
    expect(valueAt('x=3', 10)).toBe(3)
    expect(valueAt('x^2+y^2=9', 3, 4)).toBe(16)
  })

  it('reads maths the way it is written', () => {
    expect(valueAt('2xy^2 = 0', 3, 4)).toBe(96)
    expect(valueAt('x(x+1)', 3)).toBe(12)
    expect(valueAt('(x+1)(x-1)', 3)).toBe(8)
    expect(valueAt('xsin(x)', Math.PI / 2)).toBeCloseTo(Math.PI / 2)
    expect(valueAt('|x|+|y|=3', -1, -2)).toBe(0)
    expect(valueAt('||x|-5|', -2)).toBe(3)
    expect(valueAt('2|x|', -2)).toBe(4)
    expect(valueAt('|x|(x)', -2)).toBe(-4)
    expect(valueAt('(-8)^(1/3)', 0)).toBeCloseTo(-2)
    expect(valueAt('x² + x³', 2)).toBe(12)
    expect(valueAt('2π×x÷2 − 1', 1)).toBeCloseTo(Math.PI - 1)
    expect(valueAt('√(x)', 9)).toBe(3)
    expect(valueAt('arcsin(x)', 1)).toBeCloseTo(Math.PI / 2)
    expect(valueAt('floor(x)', 0.9999999999999999)).toBe(0)
  })

  it('reads a root sign before a single number or variable', () => {
    expect(valueAt('√x', 9)).toBe(3)
    expect(valueAt('2√x', 9)).toBe(6)
    expect(valueAt('√2', 0)).toBeCloseTo(Math.SQRT2)
    expect(valueAt('√(x+1)', 8)).toBe(3)
    expect(valueAt('√x + 1', 9)).toBe(4)
    expect(valueAt('x√x/2', 4)).toBe(4)
    expect(valueAt('|√x - 5|', 9)).toBe(2)
    expect(valueAt('√π', 0)).toBeCloseTo(Math.sqrt(Math.PI))
    expect(parseNumber('√4')).toEqual({ value: 2 })
  })

  it.each(['√', '√2x', '√xy', '√x^2', '√x²', '√x!', '√x(x+1)', '√-x', '√sin(x)', '√√x'])(
    'asks for brackets in %s', text => {
      expect(parseEquation(text)).toEqual({ kind: 'error', message: 'Put brackets after √, like √(x+1).' })
    })

  it('takes ln as natural and log as base 10', () => {
    expect(valueAt('ln(x)', Math.E)).toBeCloseTo(1)
    expect(valueAt('log(x)', 1000)).toBeCloseTo(3)
    expect(valueAt('log(x, 2)', 8)).toBeCloseTo(3)
    expect(valueAt('ln(ln(x))', Math.E ** Math.E)).toBeCloseTo(1)
    expect(valueAt('ln(x)', -1)).toBeNaN()
  })

  it('gives NaN rather than throwing or going complex', () => {
    expect(valueAt('sqrt(x)', -1)).toBeNaN()
    expect(valueAt('x!', -1)).toBeNaN()
  })

  it.each([
    ['x^', "This isn't finished yet."],
    ['y =', "This isn't finished yet."],
    ['sin(x', "This isn't finished yet."],
    ['x)', 'There is a ) without a matching (.'],
    ['|x', 'Every | needs a matching |.'],
    ['abc', 'I don\'t know what "abc" means.'],
    ['a=1', 'I don\'t know what "a" means.'],
    ['import(x)', 'I don\'t know what "import" means.'],
    ['"x"', '""" can\'t be used here.'],
    ['[1, 2]', '"[" can\'t be used here.'],
    ['x # 2', '"#" can\'t be used here.'],
    ['sin x', 'Put brackets after sin, like sin(x).'],
    ['sin(x, 2)', 'sin has the wrong number of values in its brackets.'],
    ['y = x = 2', 'Use only one equals sign.'],
    ['y > x', "Inequalities can't be graphed yet. Use an equals sign."],
    ['y + x', 'Add an equals sign to use y, like y = x.'],
    ['2 = 3', 'There is no x or y to plot.'],
    ['z = x', 'z needs the 3D grapher. Use x and y here.'],
    ['f(x) = y', 'f(x) can only use x.'],
    ['x,2', "I can't read this. Check the operators and brackets."],
  ])('explains what is wrong with %s', (text, message) => {
    expect(parseEquation(text)).toEqual({ kind: 'error', message })
  })
})

describe('parseEquation in 3D', () => {
  it('sorts equations into surfaces and implicit equations', () => {
    for (const text of ['z = x + y', 'x y', 'f(x,y) = x', 'g(x) = x^2']) {
      expect(parseEquation(text, 3).kind, text).toBe('z')
    }
    for (const text of ['x = 3', 'y = x', 'x^2+y^2+z^2=9', '1/x = z + y^z']) {
      expect(parseEquation(text, 3).kind, text).toBe('implicit')
    }
    expect(parseEquation('z = x - y', 3).evaluate(5, 2)).toBe(3)
    expect(parseEquation('x^2+y^2+z^2=9', 3).evaluate(1, 2, 2)).toBe(0)
    expect(parseEquation('z + 1', 3).kind).toBe('error')
  })
})

describe('parseNumber', () => {
  it('accepts finite numbers only', () => {
    expect(parseNumber('pi/2')).toEqual({ value: Math.PI / 2 })
    expect(parseNumber('-1/3')).toEqual({ value: -1 / 3 })
    for (const text of ['', 'x', '1/0', 'sqrt(-1)', 'a', '2=2']) {
      expect(parseNumber(text).message, text).toBeTruthy()
    }
  })
})

describe('formatting', () => {
  it('writes formulas readably', () => {
    const format = text => formatFormula(math.parse(text))
    expect(format('3 * x ^ 2 - 3')).toBe('3x² − 3')
    expect(format('2 * x * cos(x ^ 2)')).toBe('2x·cos(x²)')
    expect(format('-1 * sin(x) + -2 * x')).toBe('−sin(x) − 2x')
    expect(format('x - (x + 1)')).toBe('x − (x + 1)')
    expect(format('1 / (2 * sqrt(x))')).toBe('1/(2√(x))')
    expect(format('(x + 1) ^ -2 * e ^ (2 * x)')).toBe('(x + 1)⁻²·e^(2x)')
    expect(formatFormula(parseEquation('ln(x) + log(x) + |x|').node)).toBe('ln(x) + log(x) + |x|')
  })

  it('writes repeated division as one fraction', () => {
    const format = text => formatFormula(math.parse(text))
    expect(format('1 / 2 / sqrt(x)')).toBe('1/(2√(x))')
    expect(format('-1 / 2 / sqrt(x) ^ 3')).toBe('−1/(2√(x)³)')
    expect(format('(a / b) / (c / d)')).toBe('a/(b·c/d)')
    expect(format('a / (b / c)')).toBe('a/(b/c)')
  })

  it.each(['sqrt(x)', '1/sqrt(x)', 'atan(x/2)', 'sin(x)/x', 'sqrt(x)/(x+1)', 'ln(x)/x/2'])(
    'shows a derivative of %s that reads back with the same value', text => {
      const derivative = math.derivative(parseEquation(text).node, 'x')
      const shown = parseEquation(formatFormula(derivative))
      for (const x of [0.3, 1, 2.5, 7]) {
        expect(shown.evaluate(x)).toBeCloseTo(derivative.evaluate({ x }), 10)
      }
    })

  it('writes numbers without float noise', () => {
    expect(formatNumber(0.1 + 0.2)).toBe('0.3')
    expect(formatNumber(-0)).toBe('0')
    expect(formatNumber(Math.sin(Math.PI))).toBe('0')
    expect(formatNumber(-2.5)).toBe('−2.5')
    expect(formatNumber(Math.PI, 3)).toBe('3.14')
  })
})
