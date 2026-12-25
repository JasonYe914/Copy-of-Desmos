import { describe, expect, it } from 'vitest'
import { parseEquation } from '../shared/equations.js'
import { differentiate, integrate, isPole, riemannSum, sizeNearby } from './calculus.js'

const fn = text => parseEquation(text).evaluate
const slopeOf = text => differentiate(parseEquation(text))

describe('integrate', () => {
  it.each([
    ['x^2', 0, 3, 9],
    ['sin(x)', 0, Math.PI, 2],
    ['1/sqrt(x)', 0, 1, 2],
    ['ln(x)', 0, 1, -1],
    ['ln(x)^2', 0, 1, 2],
    ['sin(x)/x', -1, 1, 1.892166],
    ['floor(x)', 0, 3.5, 4.5],
    ['x^(1/3)', -1, 8, 11.25],
    ['sqrt(1-x^2)', -1, 1, Math.PI / 2],
    ['x^2', 3, 0, -9],
    ['x', 2, 2, 0],
  ])('%s from %s to %s', (text, a, b, expected) => {
    const result = integrate(fn(text), a, b)
    expect(result.status).toBe('ok')
    expect(result.value).toBeCloseTo(expected, 6)
  })

  it.each([
    ['e^(-x)', 0, 100000, 1],
    ['e^(-x)', 100000, 0, -1],
    ['e^(-x^2)', -5000, 5000, Math.sqrt(Math.PI)],
    ['e^(-x^2)', -100000, 100000, Math.sqrt(Math.PI)],
  ])('%s from %s to %s on a range far wider than the curve', (text, a, b, expected) => {
    const result = integrate(fn(text), a, b)
    expect(result.status).toBe('ok')
    expect(result.value).toBeCloseTo(expected, 6)
  })

  it.each([
    ['e^(-(x-3)^2)', -100000, 100000, Math.sqrt(Math.PI)],
    ['e^(-((x-3000)*1000)^2)', 0, 100000, Math.sqrt(Math.PI) / 1000],
    ['e^(-(x-3012.3)^2)', 0, 100000, Math.sqrt(Math.PI)],
  ])('%s from %s to %s is right or has no value', (text, a, b, expected) => {
    const result = integrate(fn(text), a, b)
    if (result.status === 'ok') expect(result.value / expected).toBeCloseTo(1, 6)
    else expect(result.status).toBe('unreliable')
  })

  it.each([
    ['1/x', -1, 1, 0],
    ['1/x', 0, 1, 0],
    ['1/x^2', -1, 1, 0],
    ['1/(x-0.3)^2', 0, 1, 0.3],
    ['tan(x)', 0, 2, Math.PI / 2],
    ['sec(x)^2', 0, 3, Math.PI / 2],
    ['e^(1/x)', -1, 1, 0],
  ])('%s from %s to %s diverges', (text, a, b, at) => {
    const result = integrate(fn(text), a, b)
    expect(result.status).toBe('diverges')
    expect(result.at).toBeCloseTo(at, 4)
    expect(result.value).toBeUndefined()
  })

  it('is undefined outside the domain', () => {
    expect(integrate(fn('sqrt(x)'), -1, 1)).toMatchObject({ status: 'undefined', at: -1 })
  })

  it('gives no wrong value for hard cases', () => {
    expect(integrate(fn('1/(x ln(x))'), 0, 0.5).status).not.toBe('ok')
    const wavy = integrate(fn('sin(1/x)'), 0, 1)
    if (wavy.status === 'ok') expect(Math.abs(wavy.value - 0.504067)).toBeLessThan(1e-6)
    else expect(wavy.status).toBe('unreliable')
  })

  it('lists asymptotes but not jumps', () => {
    expect(integrate(fn('1/sqrt(x)'), 0, 1).asymptotes).toEqual([0])
    expect(integrate(fn('ln(x)'), 0, 1).asymptotes).toEqual([0])
    expect(integrate(fn('floor(x)'), 0, 3.5).asymptotes).toEqual([])
    expect(integrate(fn('sin(x)/x'), -1, 1).asymptotes).toEqual([])
  })
})

describe('differentiate', () => {
  it('gives a formula and slopes', () => {
    const slope = slopeOf('x^3-3x')
    expect(slope.formula).toBe('3x² − 3')
    expect(slope.evaluate(2)).toBe(9)
  })

  it('writes log bases exactly', () => {
    expect(slopeOf('log(x)').formula).toContain('ln(10)')
    expect(slopeOf('log(x, 3)').formula).toContain('ln(3)')
    expect(slopeOf('log(x)').evaluate(2)).toBeCloseTo(1 / (2 * Math.LN10), 12)
  })

  it('has no slope where the function is undefined or has a corner', () => {
    expect(slopeOf('ln(x)').evaluate(-1)).toBeNaN()
    expect(slopeOf('ln(x)').evaluate(2)).toBe(0.5)
    expect(slopeOf('|x|').evaluate(0)).toBeNaN()
    expect(slopeOf('|x|').evaluate(-2)).toBe(-1)
    expect(slopeOf('x|x|').evaluate(0)).toBeCloseTo(0, 5)
  })

  it('works without a formula', () => {
    const floor = slopeOf('floor(x)')
    expect(floor.formula).toBeNull()
    expect(floor.evaluate(1.5)).toBe(0)
    expect(floor.evaluate(1)).toBeNaN()
    expect(slopeOf('log2(x)').evaluate(1)).toBeCloseTo(1 / Math.LN2, 5)
    expect(slopeOf('max(x, 1)').evaluate(1)).toBeNaN()
  })

  it('reports a vertical tangent as an infinite slope', () => {
    expect(slopeOf('cbrt(x)').evaluate(0)).toBe(Infinity)
    expect(slopeOf('max(cbrt(x), -5)').evaluate(0)).toBe(Infinity)
  })
})

describe('riemannSum', () => {
  it.each([
    ['left', 1.75],
    ['right', 3.75],
    ['midpoint', 2.625],
  ])('%s rule', (rule, expected) => {
    const { sum, rectangles } = riemannSum(fn('x^2'), 0, 2, 4, rule)
    expect(sum).toBe(expected)
    expect(rectangles).toHaveLength(4)
  })

  it('has no sum when a height is not finite', () => {
    expect(riemannSum(fn('1/x'), 0, 1, 4, 'left').sum).toBeNull()
  })
})

describe('poles, long functions and overflow', () => {
  it('has no slope at a pole that rounding steps beside', () => {
    const poles = [['tan(x)', Math.PI / 2], ['1/cos(x)', Math.PI / 2], ['sec(x)', Math.PI / 2],
      ['tan(x)', 3 * Math.PI / 2], ['csc(x)', Math.PI]]
    for (const [text, x] of poles) {
      expect(isPole(fn(text), x), text).toBe(true)
      expect(slopeOf(text).evaluate(x), text).toBeNaN()
    }
    for (const [text, x] of [['tan(x)', 1.5707], ['e^x', 30], ['1/x', 1e-20]]) {
      expect(isPole(fn(text), x), text).toBe(false)
    }
  })

  it('gives the slope of a long product or sum quickly', () => {
    const factors = Array.from({ length: 30 }, (_, i) => i + 1)
    const product = factors.map(n => `(x-${n})`).join('')
    const start = performance.now()
    const derivative = slopeOf(product)
    const sum = slopeOf(Array(200).fill('x').join('+'))
    expect(performance.now() - start).toBeLessThan(600)
    const exact = fn(product)(0.5) * factors.reduce((total, n) => total + 1 / (0.5 - n), 0)
    expect(derivative.evaluate(0.5) / exact).toBeCloseTo(1, 10)
    expect(derivative).toMatchObject({ formula: null, isTooLong: true })
    expect(sum.evaluate(2)).toBe(200)
  })

  it('differentiates acoth and log2', () => {
    for (const name of ['acoth', 'arccoth', 'arcoth']) {
      expect(slopeOf(`${name}(x)`).evaluate(1.9), name).toBeCloseTo(-0.383142, 5)
    }
    expect(slopeOf('log2(x)').formula).toBe('1/(x·ln(2))')
  })

  it('does not call overflow an asymptote', () => {
    expect(integrate(fn('e^x'), 0, 800).status).toBe('overflow')
    expect(integrate(fn('e^(1/x)'), -1, 1).status).toBe('diverges')
  })

  it('measures noise against the values nearby', () => {
    expect(sizeNearby(fn('e^x'), -30)).toBeLessThan(1e-12)
    expect(sizeNearby(fn('sin(x)'), Math.PI)).toBeGreaterThan(1e-4)
  })
})
