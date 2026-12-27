import type { CaseShape } from '@/lib/systems'

export const densities = ['Standard', 'Large', 'Small'] as const
export const spacings = ['Standard', 'Wide', 'Tight'] as const
export const dimmings = ['Standard', 'Strong', 'Light'] as const
export type Density = (typeof densities)[number]
export type Spacing = (typeof spacings)[number]
export type Dimming = (typeof dimmings)[number]

// The native shelf accepts physical dimensions, but fixes the gap at 4.1% of
// screen height. Keep the tallest neighbour below the action row at y=478.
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

// One pass for both neighbouring boxes and the text. Leave the center of
// single-game artwork clear. Strong still shades everything past the case.
export function shelfShade(dimming: Dimming, busy: boolean, titled: boolean, caseEdge: number) {
  const left = dimming === 'Strong' ? caseEdge : busy ? 760 : 920
  const opacity = busy
    ? { Light: 'ba', Standard: 'dc', Strong: 'ef' }
    : titled
      ? { Light: '83', Standard: 'b5', Strong: 'dc' }
      : { Light: '30', Standard: '60', Strong: '99' }
  return {
    left,
    backgroundGradient: {
      angle: 90,
      stops: [
        { offset: 0, color: '#060c1800' },
        ...(dimming === 'Strong' ? [{ offset: 0.05, color: '#060c1866' }] : []),
        { offset: (1200 - left) / (1920 - left), color: `#060c18${opacity[dimming]}` },
        { offset: 1, color: `#060c18${opacity[dimming]}` },
      ],
    },
  }
}
