import { expect, it } from 'vitest'
import { createWheelTurnState, wheelTurnDirection } from './wheelTurn'

const wheel = (deltaY: number, timeStamp: number, deltaX = 0, deltaMode = 0) =>
  ({ deltaY, timeStamp, deltaX, deltaMode })

it('turns down and up once per wheel burst', () => {
  const state = createWheelTurnState()
  expect(wheelTurnDirection(state, wheel(48, 0), 600)).toBe(true)
  expect(wheelTurnDirection(state, wheel(80, 20), 600)).toBeNull()
  expect(wheelTurnDirection(state, wheel(-48, 250), 600)).toBe(false)
})

it('turns on gentle macOS notched mouse wheel ticks without requiring hard flicks', () => {
  const state = createWheelTurnState()
  // A single normal macOS notch (~10px) turns immediately.
  expect(wheelTurnDirection(state, wheel(10, 0), 600)).toBe(true)
  // Ultra-slow gentle clicks (~6px each, spaced 250ms apart) accumulate instead of resetting at 180ms.
  expect(wheelTurnDirection(state, wheel(6, 500), 600)).toBeNull()
  expect(wheelTurnDirection(state, wheel(6, 750), 600)).toBe(true)
})

it('turns on single-line mouse wheels and horizontal wheels', () => {
  const state = createWheelTurnState()
  expect(wheelTurnDirection(state, wheel(10, 0, 48), 600)).toBe(true)
  expect(wheelTurnDirection(state, wheel(-1, 200, 0, 1), 600)).toBe(false)
  expect(wheelTurnDirection(state, wheel(1, 500, 0, 1), 600)).toBe(true)
})

it('does not lock out steady discrete mouse wheel notches', () => {
  const state = createWheelTurnState()
  expect(wheelTurnDirection(state, wheel(16, 0), 600)).toBe(true)
  expect(wheelTurnDirection(state, wheel(16, 120), 600)).toBeNull()
  expect(wheelTurnDirection(state, wheel(16, 240), 600)).toBe(true)
  expect(wheelTurnDirection(state, wheel(16, 360), 600)).toBeNull()
  expect(wheelTurnDirection(state, wheel(16, 480), 600)).toBe(true)
})

it('allows immediate direction reversal while ignoring tiny lift-off bounce', () => {
  const state = createWheelTurnState()
  expect(wheelTurnDirection(state, wheel(20, 0), 600)).toBe(true)
  // Tiny 2px opposite-direction trackpad bounce right after turning is ignored.
  expect(wheelTurnDirection(state, wheel(-2, 30), 600)).toBeNull()
  // Deliberate scroll back up works immediately without waiting for idle timeout.
  expect(wheelTurnDirection(state, wheel(-14, 60), 600)).toBe(false)
})

it('accumulates small trackpad deltas, ignores momentum tail, and responds to fresh flicks', () => {
  const state = createWheelTurnState()
  expect(wheelTurnDirection(state, wheel(3, 0), 600)).toBeNull()
  expect(wheelTurnDirection(state, wheel(4, 16), 600)).toBeNull()
  expect(wheelTurnDirection(state, wheel(4, 32), 600)).toBe(true)

  // Ramp-up peak followed by long 60Hz decaying momentum tail never double-turns.
  const momentum = [18, 28, 24, 20, 17, 15, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 2, 1, 1]
  momentum.forEach((delta, index) => {
    const t = 48 + index * 16
    expect(wheelTurnDirection(state, wheel(delta, t), 600)).toBeNull()
  })

  // A fresh deliberate flick during the tiny tail re-accelerates and turns promptly.
  expect(wheelTurnDirection(state, wheel(16, 48 + momentum.length * 16), 600)).toBe(true)
})

it('ignores diagonal cross-axis drift during a consumed momentum burst', () => {
  const state = createWheelTurnState()
  expect(wheelTurnDirection(state, wheel(20, 0, -4), 600)).toBe(true)
  // Vertical momentum decays below slight horizontal drift — must not reverse direction.
  expect(wheelTurnDirection(state, wheel(3, 80, -6), 600)).toBeNull()
  expect(wheelTurnDirection(state, wheel(0, 96, -5), 600)).toBeNull()
})

it('handles cross-iframe timestamp resets cleanly', () => {
  const state = createWheelTurnState()
  // Event from an older chapter iframe (timeStamp = 120_000)
  expect(wheelTurnDirection(state, wheel(20, 120_000), 600)).toBe(true)
  // Event from a newly loaded chapter iframe (timeStamp = 1_500 < 120_000)
  expect(wheelTurnDirection(state, wheel(20, 1_500), 600)).toBe(true)

  // With explicit monotonic host clock `now`, per-iframe event.timeStamp is ignored.
  const hostState = createWheelTurnState()
  expect(wheelTurnDirection(hostState, wheel(20, 120_000), 600, 10_000)).toBe(true)
  expect(wheelTurnDirection(hostState, wheel(20, 500), 600, 10_300)).toBe(true)
})
