import type { CaseShape } from '@/lib/systems'

export const densities = ['Standard', 'Large', 'Small'] as const
export const spacings = ['Standard', 'Wide', 'Tight'] as const
/** What is behind the cases: light in the colours of the game, or its picture. */
export const backdrops = ['Moving light', 'Still light', 'Game picture'] as const
export type Density = (typeof densities)[number]
export type Spacing = (typeof spacings)[number]

// The native shelf takes the size of a box in millimetres. None may be higher than a DVD
// case, which is the most that fits between the tabs and the title.
export function caseScale(h: number, size: Density) {
  return size === 'Small' ? 0.79 : size === 'Large' ? Math.min(1.14, 190 / h) : 1
}

export function resizeCase(box: CaseShape, size: Density): CaseShape {
  const k = caseScale(box.h, size)
  if (k === 1) return box
  const scaled = {
    ...box,
    w: box.w * k,
    h: box.h * k,
    d: box.d * k,
    lip: (box.lip ?? 3) * k,
    hinge: 1.2 * k,
    bevel: (box.bevel ?? 0.9) * k,
    radius: (box.radius ?? 3.5) * k,
    spineRadius: (box.spineRadius ?? 1.6) * k,
    band: box.band && { ...box.band, size: box.band.size * k },
  }
  return scaled
}

export function gridCell(
  layout: 'Gallery' | 'Compact',
  count: number,
  columns: number,
  spacing: Spacing,
) {
  const sparse = count < columns
  const gallery = layout === 'Gallery'
  const across =
    spacing === 'Tight'
      ? sparse
        ? 24
        : 14
      : spacing === 'Wide'
        ? sparse
          ? 64
          : 36
        : sparse
          ? 32
          : gallery
            ? 19
            : 18
  const width = Math.floor((1728 + across) / Math.max(1, Math.min(count, columns))) - across
  return {
    width: Math.min(gallery ? 780 : 580, width),
    height: sparse ? (gallery ? 540 : 420) : gallery ? 290 : 197,
    across,
    down: sparse ? 0 : gallery ? 28 : 36,
  }
}
