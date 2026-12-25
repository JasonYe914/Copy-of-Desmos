import { describe, expect, it } from 'vitest'
import {
  createShape, defaultShape, ellipsePerimeter, emptyHistory, getHandles, historyReducer, hitTest,
  measure, moveHandle, moveShape, rotateShape, scaleShape,
} from './geometry.js'

const at = (x, y) => ({ x, y })
const polygon = (...points) => createShape('polygon', points[0], points[0], { points })
const values = shape => Object.fromEntries(measure(shape).map(row => [row.label, row.value]))

function expectPoints(actual, expected) {
  expect(actual).toHaveLength(expected.length)
  expected.forEach(([x, y], i) => {
    expect(actual[i].x).toBeCloseTo(x)
    expect(actual[i].y).toBeCloseTo(y)
  })
}

describe('polygon measurements', () => {
  it('measures a 3-4-5 triangle', () => {
    expect(values(polygon(at(0, 0), at(4, 0), at(0, 3)))).toEqual({
      'Side AB': '4', 'Side BC': '5', 'Side CA': '3',
      'Angle A': '90°', 'Angle B': '36.87°', 'Angle C': '53.13°',
      Perimeter: '12', Area: '6',
    })
  })

  it('gives a reflex angle to a concave corner, in either winding order', () => {
    const points = [at(0, 0), at(4, 0), at(4, 4), at(2, 2), at(0, 4)]
    for (const order of [points, [...points].reverse()]) {
      const rows = measure(polygon(...order))
      const angles = rows.filter(row => row.label.startsWith('Angle')).map(row => row.value)
      expect(angles.sort()).toEqual(['270°', '45°', '45°', '90°', '90°'])
      expect(rows.at(-1).value).toBe('12')
    }
  })

  it('shows no area or angles when edges cross', () => {
    const rows = values(polygon(at(0, 0), at(2, 2), at(2, 0), at(0, 2)))
    expect(rows.Area).toBe('none, because the edges cross')
    expect(rows['Angle A']).toBeUndefined()
  })
})

describe('resizing', () => {
  it('changes width and height of a rotated rectangle separately', () => {
    const turned = rotateShape(createShape('rectangle', at(-2, -1), at(2, 1)), Math.PI / 2)
    expectPoints(turned.points, [[1, -2], [1, 2], [-1, 2], [-1, -2]])
    // Corner 2 is at (-1, 2), and corner 0 at (1, -2) stays put.
    const resized = moveHandle(turned, 'corner-2', at(-3, 3))
    expectPoints(resized.points, [[1, -2], [1, 3], [-3, 3], [-3, -2]])
    expect(values(resized)).toMatchObject({ 'Side AB': '5', 'Side BC': '4', Area: '20' })
  })

  it('keeps a square square', () => {
    const square = createShape('square', at(0, 0), at(2, 1))
    expect(values(square).Area).toBe('4')
    const resized = moveHandle(square, 'corner-2', at(5, 1))
    expectPoints(resized.points, [[0, 0], [5, 0], [5, 5], [0, 5]])
  })

  it('moves arc ends and scales regular polygons evenly', () => {
    const arc = createShape('arc', at(0, 0), at(2, 0))
    expect(moveHandle(arc, 'end', at(-5, 0)).sweep).toBeCloseTo(Math.PI)
    const moved = moveHandle(arc, 'start', at(1, -1))
    expect(moved.sweep).toBeCloseTo((3 * Math.PI) / 4)
    expect(moved.radius).toBe(2)

    const hexagon = createShape('regular', at(0, 0), at(1, 0), { sides: 6 })
    expect(values(moveHandle(hexagon, 'scale', at(0, 2))).Perimeter).toBe('12')
    expect(values(scaleShape(hexagon, 3)).Perimeter).toBe('18')
  })
})

describe('circles, lines, arcs and ellipses', () => {
  it('writes circle and line equations', () => {
    expect(values(createShape('circle', at(1, -2), at(4, -2)))).toMatchObject({
      Radius: '3', Circumference: '18.8496', Area: '28.2743', Equation: '(x − 1)² + (y + 2)² = 9',
    })
    expect(values(createShape('circle', at(0, 0), at(0, 2))).Equation).toBe('x² + y² = 4')
    expect(values(createShape('segment', at(0, 1), at(2, 5)))).toEqual({
      Length: '4.47214', Slope: '2', Equation: 'y = 2x + 1',
    })
    expect(values(createShape('line', at(0, 0), at(1, -1))).Equation).toBe('y = −x')
    expect(values(createShape('line', at(0, 3), at(1, 3))).Equation).toBe('y = 3')
    expect(values(createShape('line', at(-2, 0), at(-2, 5)))).toEqual({
      Slope: 'undefined (vertical)', Equation: 'x = −2',
    })
  })

  it('measures a quarter arc', () => {
    expect(values(createShape('arc', at(0, 0), at(2, 0)))).toMatchObject({
      Angle: '90°', 'Arc length': '3.14159', 'Sector area': '3.14159',
    })
  })

  it('uses the circle circumference for a round ellipse', () => {
    expect(ellipsePerimeter(3, 3)).toBeCloseTo(6 * Math.PI, 10)
  })

  it('writes an ellipse equation only for quarter turns', () => {
    const ellipse = createShape('ellipse', at(-3, -2), at(3, 2))
    expect(values(ellipse).Equation).toBe('x²/9 + y²/4 = 1')
    expect(values(rotateShape(ellipse, Math.PI / 2)).Equation).toBe('x²/4 + y²/9 = 1')
    expect(values(rotateShape(ellipse, Math.PI / 12)).Equation).toBeUndefined()
  })
})

describe('creating and hit testing', () => {
  it('rejects shapes with no size', () => {
    expect(createShape('segment', at(1, 1), at(1, 1))).toBeNull()
    expect(createShape('rectangle', at(0, 0), at(3, 0))).toBeNull()
  })

  it('makes a ready-made shape for every click tool', () => {
    for (const tool of ['point', 'triangle', 'rectangle', 'square', 'regular', 'circle', 'ellipse', 'arc']) {
      expect(defaultShape(tool, at(1, 1), 1, { sides: 5 })).not.toBeNull()
    }
  })

  it('hits outlines and filled insides', () => {
    const square = createShape('square', at(0, 0), at(2, 2))
    expect(hitTest(square, at(1, 1), 0.1)).toBe(true)
    expect(hitTest(square, at(3, 1), 0.1)).toBe(false)
    expect(hitTest(moveShape(square, at(2, 0)), at(3, 1), 0.1)).toBe(true)

    const line = createShape('line', at(0, 0), at(1, 1))
    expect(hitTest(line, at(50, 50), 0.1)).toBe(true)
    expect(hitTest({ ...line, type: 'segment' }, at(50, 50), 0.1)).toBe(false)

    const arc = createShape('arc', at(0, 0), at(2, 0))
    expect(hitTest(arc, at(Math.SQRT2, Math.SQRT2), 0.1)).toBe(true)
    expect(hitTest(arc, at(-2, 0), 0.1)).toBe(false)
  })

  it('has no handles on points and only a radius on circles', () => {
    expect(getHandles(createShape('point', at(0, 0), at(0, 0)), 0.02)).toEqual([])
    expect(getHandles(createShape('circle', at(0, 0), at(1, 0)), 0.02).map(h => h.id)).toEqual(['radius'])
  })
})

describe('history', () => {
  it('undoes, redoes, and drops redo after a new edit', () => {
    const commit = (history, present) => historyReducer(history, { type: 'commit', present })
    const first = commit(emptyHistory, ['a'])
    const second = commit(first, ['a', 'b'])
    const undone = historyReducer(second, { type: 'undo' })
    expect(undone.present).toEqual(['a'])
    expect(historyReducer(undone, { type: 'redo' }).present).toEqual(['a', 'b'])

    const edited = commit(undone, ['a', 'c'])
    expect(edited.future).toEqual([])
    expect(historyReducer(edited, { type: 'redo' })).toBe(edited)
    expect(historyReducer(emptyHistory, { type: 'undo' })).toBe(emptyHistory)
  })
})
