import { expect, it, vi } from 'vitest'
import { clampFraction, fractionToSliderValue, ProgressScrubController } from './progressScrub'

it('clamps non-finite and out-of-range fractions safely', () => {
  expect(clampFraction(Number.NaN)).toBe(0)
  expect(clampFraction(Number.POSITIVE_INFINITY)).toBe(0)
  expect(clampFraction(-0.25)).toBe(0)
  expect(clampFraction(0.42)).toBe(0.42)
  expect(clampFraction(1.5)).toBe(1)
  expect(fractionToSliderValue(0.3567)).toBe(357)
  expect(fractionToSliderValue(Number.NaN)).toBe(0)
})

it('commits once on a normal click when Radix invokes onValueCommit right after onPointerUp', async () => {
  let resolveJump!: () => void
  const previews: Array<number | null> = []
  const onCommit = vi.fn(() => new Promise<void>((resolve) => { resolveJump = resolve }))
  const controller = new ProgressScrubController((value) => previews.push(value), onCommit)

  controller.onPointerDown()
  controller.onValueChange(620)
  controller.onPointerUp()
  controller.onValueCommit(620)

  await Promise.resolve()
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(onCommit).toHaveBeenCalledWith(0.62)
  expect(previews[previews.length - 1]).toBe(620)

  resolveJump()
  await vi.waitFor(() => expect(previews[previews.length - 1]).toBeNull())
})

it('still commits on a fast tap even if Radix skips onValueCommit', async () => {
  const previews: Array<number | null> = []
  const onCommit = vi.fn().mockResolvedValue(undefined)
  const controller = new ProgressScrubController((value) => previews.push(value), onCommit)

  controller.onPointerDown()
  controller.onValueChange(480)
  controller.onPointerUp()

  await vi.waitFor(() => expect(onCommit).toHaveBeenCalledWith(0.48))
  expect(onCommit).toHaveBeenCalledTimes(1)
  await vi.waitFor(() => expect(previews[previews.length - 1]).toBeNull())
})

it('previews smoothly while dragging and commits only the released position', async () => {
  const previews: Array<number | null> = []
  const onCommit = vi.fn().mockResolvedValue(undefined)
  const controller = new ProgressScrubController((value) => previews.push(value), onCommit)

  controller.onPointerDown()
  controller.onValueChange(200)
  controller.onValueChange(450)
  controller.onValueChange(750)
  expect(onCommit).not.toHaveBeenCalled()
  expect(previews).toEqual([200, 450, 750])

  controller.onPointerUp()
  controller.onValueCommit(750)
  await vi.waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1))
  expect(onCommit).toHaveBeenCalledWith(0.75)
  await vi.waitFor(() => expect(previews[previews.length - 1]).toBeNull())
})

it('commits keyboard changes where Radix fires onValueCommit before onValueChange', async () => {
  const previews: Array<number | null> = []
  const onCommit = vi.fn().mockResolvedValue(undefined)
  const controller = new ProgressScrubController((value) => previews.push(value), onCommit)

  controller.onValueCommit(510)
  controller.onValueChange(510)

  await vi.waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1))
  expect(onCommit).toHaveBeenCalledWith(0.51)
  await vi.waitFor(() => expect(previews[previews.length - 1]).toBeNull())
})

it('keeps the newer preview if an earlier jump resolves mid-scrub', async () => {
  let resolveFirst!: () => void
  let resolveSecond!: () => void
  const previews: Array<number | null> = []
  const onCommit = vi.fn()
    .mockImplementationOnce(() => new Promise<void>((resolve) => { resolveFirst = resolve }))
    .mockImplementationOnce(() => new Promise<void>((resolve) => { resolveSecond = resolve }))
  const controller = new ProgressScrubController((value) => previews.push(value), onCommit)

  controller.onPointerDown()
  controller.onValueChange(300)
  controller.onPointerUp()
  await vi.waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1))

  controller.onPointerDown()
  controller.onValueChange(800)
  resolveFirst()
  await Promise.resolve()
  await Promise.resolve()
  expect(previews[previews.length - 1]).toBe(800)

  controller.onPointerUp()
  await vi.waitFor(() => expect(onCommit).toHaveBeenCalledTimes(2))
  expect(onCommit).toHaveBeenLastCalledWith(0.8)

  resolveSecond()
  await vi.waitFor(() => expect(previews[previews.length - 1]).toBeNull())
})

it('clears preview cleanly on pointer cancel or lost pointer capture without committing', () => {
  const previews: Array<number | null> = []
  const onCommit = vi.fn()
  const controller = new ProgressScrubController((value) => previews.push(value), onCommit)

  controller.onPointerDown()
  controller.onValueChange(650)
  controller.onLostPointerCapture()

  expect(onCommit).not.toHaveBeenCalled()
  expect(previews[previews.length - 1]).toBeNull()
})
