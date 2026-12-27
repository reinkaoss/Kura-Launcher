import { expect, it } from 'vitest'
import { SYSTEM_IDS, system } from '@/lib/systems'
import { densities, gridCell, resizeCase, shelfShade, spacings } from './density'
import { dimensions, layoutSchema } from './layout'

it('preserves proportions and keeps enlarged cases clear of the label and footer', () => {
  for (const id of SYSTEM_IDS) {
    const box = system(id).case
    expect(resizeCase(box, 'Standard')).toBe(box)
    for (const size of densities) {
      const scaled = resizeCase(box, size)
      expect(scaled.w / scaled.h).toBeCloseTo(box.w / box.h)
      expect(scaled.d / scaled.h).toBeCloseTo(box.d / box.h)
      expect(scaled.h).toBeLessThanOrEqual(190.01)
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
    dimming: 'Standard',
  })
  const custom = { density: 'Small', spacing: 'Wide', dimming: 'Strong' }
  expect(layoutSchema.parse(custom)).toMatchObject(custom)
})

it('keeps the center of wide artwork clear and shades the reading column', () => {
  for (const dimming of ['Light', 'Standard'] as const) {
    const {
      left,
      backgroundGradient: { stops },
    } = shelfShade(dimming, false, true, 420)
    expect(left).toBeGreaterThanOrEqual(920)
    expect(stops[0]?.color).toBe('#060c1800')
    expect(stops[1]?.offset).toBeCloseTo((1200 - left) / (1920 - left))
  }
  expect(shelfShade('Strong', true, true, 420).left).toBe(420)
})
