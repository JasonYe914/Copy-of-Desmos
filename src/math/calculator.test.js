import { describe, expect, it } from 'vitest'
import { getDisplay, initialState, press } from './calculator.js'

const NAMES = { s: 'sign', b: 'backspace', c: 'clear' }

// Each character is one key: s is sign change, b backspace and c clear.
function type(keys) {
  const state = [...keys].reduce((current, key) => press(current, NAMES[key] ?? key), initialState)
  return getDisplay(state)
}

const value = keys => type(keys).value

describe('calculator', () => {
  it('starts at 0', () => {
    expect(getDisplay(initialState)).toEqual({ expression: '', value: '0' })
  })

  it('does decimal arithmetic exactly', () => {
    expect(value('0.1+0.2=')).toBe('0.3')
    expect(value('1/3=')).toBe('0.333333333333')
    expect(value('1/3*3=')).toBe('1')
    expect(value('1/3*3-1=')).toBe('0')
    expect(value('1/3=*3=-1=')).toBe('0')
  })

  it('follows operator precedence', () => {
    expect(type('2+3*4=')).toEqual({ expression: '2 + 3 × 4 =', value: '14' })
    expect(value('20-8/2-1=')).toBe('15')
  })

  it.each(['1/0=', '0/0=', '1/0+', '5+1/0='])('rejects dividing by zero in %s', keys => {
    expect(value(keys)).toBe("Can't divide by zero")
  })

  it('recovers from dividing by zero with a digit or clear', () => {
    expect(value('1/0=+s%b=')).toBe("Can't divide by zero")
    expect(type('1/0=7')).toEqual({ expression: '', value: '7' })
    expect(type('1/0=c')).toEqual({ expression: '', value: '0' })
    expect(value('1/0=2+2=')).toBe('4')
  })

  it('works out percentages', () => {
    expect(value('200+10%=')).toBe('220')
    expect(value('200-10%=')).toBe('180')
    expect(value('50%')).toBe('0.5')
    expect(value('200*10%=')).toBe('20')
    expect(value('2+3*4+50%=')).toBe('21')
    expect(value('80=%')).toBe('0.8')
  })

  it('changes sign', () => {
    expect(value('5+3s=')).toBe('2')
    expect(value('5+s3=')).toBe('2')
    expect(value('5s*3=')).toBe('−15')
    expect(value('5=s')).toBe('−5')
    expect(value('7ss')).toBe('7')
  })

  it('deletes back to 0', () => {
    expect(value('12b')).toBe('1')
    expect(value('12bbb')).toBe('0')
    expect(value('5sb')).toBe('0')
    expect(value('2+2=b')).toBe('4')
  })

  it('ignores a second decimal point', () => {
    expect(value('1.2.5')).toBe('1.25')
    expect(value('.5')).toBe('0.5')
  })

  it('replaces a repeated operator', () => {
    expect(type('6+*/2=')).toEqual({ expression: '6 ÷ 2 =', value: '3' })
    expect(value('6+=')).toBe('6')
  })

  it('starts again with a digit after =, and continues with an operator', () => {
    expect(type('2+2=7')).toEqual({ expression: '', value: '7' })
    expect(value('2+2=*3=')).toBe('12')
  })

  it('takes at most 12 digits', () => {
    expect(value('1234567890123')).toBe('123456789012')
  })

  it('switches to scientific form for very large and very small results', () => {
    expect(value('999999999999*999999999999=')).toBe('9.99999999998e+23')
    expect(value('1/999999999999=')).toBe('1e−12')
  })
})
