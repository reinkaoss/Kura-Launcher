import { expect, it } from 'vitest'
import { SYSTEM_IDS, system } from '@/lib/systems'
import { densities, gridCell, resizeCase, spacings } from './density'
import { dimensions, layoutSchema } from './layout'

it('preserves proportions and keeps enlarged cases clear of the label and footer', () => {
  for (const id of SYSTEM_IDS) {
    const box = system(id).case
    expect(resizeCase(box, 'Standard')).toBe(box)
    for (const size of densities) {
      const scaled = resizeCase(box, size)
      expect(scaled.w / scaled.h).toBeCloseTo(box.w / box.h)
      expect(scaled.d / scaled.h).toBeCloseTo(box.d / box.h)
      expect(scaled.h).toBeLessThanOrEqual(Math.max(box.h, 176) + 0.01)
      if (box.disc) expect((scaled.disc ?? 0) / scaled.h).toBeCloseTo(box.disc / box.h)
      else expect(scaled.disc).toBeUndefined()
      if (box.band) expect((scaled.band?.size ?? 0) / scaled.h).toBeCloseTo(box.band.size / box.h)
    }
  }
})
it('fits every grid spacing in the safe area and expands a single N64 cover', () => {
  for (const view of ['Compact', 'Gallery'] as const) {
    const { columns } = dimensions[view]
    for (const spacing of spacings) {
      for (let n = 1; n <= columns; n++) {
        const { width, across } = gridCell(view, n, columns, spacing)
        expect(width * n + across * (n - 1)).toBeLessThanOrEqual(1728)
      }
      expect(gridCell(view, 1, columns, spacing).width).toBeGreaterThan(500)
    }
  }
})
it('remembers the TV controls and safely reads old preferences', () => {
  expect(layoutSchema.parse({ density: 'bad' })).toMatchObject({
    density: 'Standard',
    spacing: 'Standard',
    backdrop: 'Moving light',
  })
  const custom = { density: 'Small', spacing: 'Wide', backdrop: 'Game picture' }
  expect(layoutSchema.parse(custom)).toMatchObject(custom)
})
