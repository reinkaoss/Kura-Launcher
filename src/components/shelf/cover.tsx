import { Image, Text, View } from '@prosperokit/react'
import { useMemo } from 'react'
import { isArt } from '@/lib/box-scans'
import type { Game } from '@/lib/games'
import { type CaseShape, printColours, type SystemId, standInBand, system } from '@/lib/systems'
import { textWidth, titleLines } from '@/lib/titles'
import { cn } from '@/lib/utils'
import { useArt, usePart } from './art'
import { BOLD, Lines } from './lines'
import { LogoMark, useLogo } from './system-badge'

/** How far a scan's shape may be off its box's; art made for a screen is further off. */
const SCAN = 0.05
/** Narrower than this there is no room for letters. */
const LETTERS = 68
/** The same for what is printed on a strip: a logo falls apart into loose strokes. */
const PRINT = 20

/** The strip that a console's boxes have, for covers that were not scanned from a box. */
export function Strip({
  id,
  band,
  width,
  height,
}: {
  id: SystemId
  band: NonNullable<CaseShape['band']>
  width: number
  height: number
}) {
  const { label } = system(id).case
  const { logo } = useLogo(id)
  const { at = 'top', color, end = color, ink, rule } = band
  const line = Math.max(1, Math.round(Math.min(width, height) * 0.04))
  const middle = at !== 'top' || band.centred
  const bare = Math.min(width, height) < PRINT
  return (
    <View
      className={
        middle
          ? 'items-center justify-center overflow-hidden'
          : 'items-start justify-center overflow-hidden'
      }
      style={{
        width,
        height,
        paddingLeft: middle ? 0 : Math.round(height * 0.42),
        backgroundGradient: {
          angle: at === 'left' ? 180 : 90,
          stops: [
            { offset: 0, color },
            { offset: 1, color: end },
          ],
        },
      }}
    >
      {bare ? null : at === 'left' ? (
        // Along the side, from the bottom up.
        <Text
          numberOfLines={1}
          className="absolute text-center font-bold"
          style={{
            left: (width - height) / 2,
            top: (height - width) / 2,
            width: height,
            height: width,
            color: ink,
            fontSize: Math.round(width * 0.62),
            lineHeight: width,
            transform: [{ rotate: '-90deg' }],
          }}
        >
          {label}
        </Text>
      ) : logo ? (
        <LogoMark
          id={id}
          height={logo.kind === 'field' ? height : height * 0.54}
          widest={width * 0.8}
          ink={logo.kind === 'shape' ? ink : undefined}
        />
      ) : (
        <Text
          numberOfLines={1}
          className="font-bold"
          style={{
            color: ink,
            fontSize: Math.round(at === 'corner' ? height * 0.28 : height * 0.5),
            lineHeight: Math.round(height * 0.7),
          }}
        >
          {label}
        </Text>
      )}
      {rule ? (
        <View
          className="absolute bottom-0 left-0"
          style={{ width, height: line, backgroundColor: rule }}
        />
      ) : null}
    </View>
  )
}

/** The most lines a title has on a cover, and its smallest type. */
const MOST = 4
const SMALLEST = 11

/**
 * The type for the title on a cover this large: as large as may be while all of it fits, and
 * without a lone "2" on the last line.
 */
function titleSize(title: string, width: number, height: number, room: number): number {
  // The longest word has to fit.
  const longest = Math.max(1, ...title.split(/\s+/).map((word) => textWidth(word, BOLD)))
  const largest = Math.floor(Math.min(46, width * 0.13, height * 0.12, room / longest))
  let whole: number | undefined
  for (let size = largest; size >= SMALLEST; size--) {
    const lines = titleLines(title, room, size * BOLD, Number.POSITIVE_INFINITY)
    if (lines.length > MOST) continue
    if (lines.length === 1 || (lines.at(-1) ?? '').length > 2) return size
    whole ??= size
  }
  return whole ?? SMALLEST
}

/** What stands in for a picture: the title in the colours of the system's boxes. */
export function Jacket({ game, width, height }: { game: Game; width: number; height: number }) {
  const { top, bottom, rule } = printColours(game.system)
  const pad = Math.round(width * 0.09)
  const room = width - 2 * pad
  const size = useMemo(
    () => (width < LETTERS ? 0 : titleSize(game.title, width, height, room)),
    [game.title, width, height, room],
  )
  // A low box has room for fewer lines.
  const most = Math.max(1, Math.min(MOST, Math.floor((height * 0.8) / (size * 1.34 || 1))))
  return (
    <View
      style={{
        width,
        height,
        paddingHorizontal: pad,
        paddingTop: Math.round(height * 0.1),
        backgroundGradient: {
          angle: 180,
          stops: [
            { offset: 0, color: top },
            { offset: 1, color: bottom },
          ],
        },
      }}
    >
      {size ? (
        <>
          <Lines width={room} size={size} most={most} bold className="text-white">
            {game.title}
          </Lines>
          <View
            style={{
              marginTop: Math.round(size * 0.5),
              width: Math.round(width * 0.16),
              height: Math.max(2, Math.round(height * 0.006)),
              backgroundColor: rule,
            }}
          />
        </>
      ) : null}
    </View>
  )
}

/** Art is cut to fill the box when at least this much of it is kept; else it is shown whole. */
const KEPT = 0.5

/**
 * The strip on a cover of this system. Without the `ratio` of a picture there is none.
 * `art`: it is no scan, whatever its shape.
 */
function stripOf(id: SystemId, ratio: number | undefined, art: boolean) {
  const { band: own, w, h } = system(id).case
  // Nothing is added to a scan: it has its own strip.
  if (!art && ratio && Math.abs(ratio / (w / h) - 1) < SCAN) return undefined
  return ratio ? own : standInBand(id)
}

/** The box of a system, as large as fits in the room there is. All of one system are alike. */
export function boxSize(id: SystemId, width: number, height: number) {
  const { w, h } = system(id).case
  const scale = Math.min(width / w, height / h)
  return { width: Math.round(w * scale), height: Math.round(h * scale) }
}

/**
 * The front of a box: its strip, and the picture cut to what is left, as on the 3D cases.
 * `frame`: how much of the box's width is not front, in millimetres.
 */
export function Front({
  game,
  width,
  height,
  frame = 0,
}: {
  game: Game
  width: number
  height: number
  frame?: number
}) {
  const { ratio, failed, late, events } = useArt(game.cover)
  const picture = failed ? undefined : game.cover
  // The shape of a picture is not known before it has loaded.
  const art = isArt(picture, game.system)
  const band =
    picture && !ratio ? undefined : stripOf(game.system, picture ? ratio : undefined, art)
  const at = band?.at ?? 'top'
  // Millimetres, and not from the pixels: one answer has to do for a cover in all its sizes.
  const box = system(game.system).case
  const wide = box.w - frame
  const deep = ((band?.size ?? 0) * wide) / box.w
  const shape = (at === 'left' ? wide - deep : wide) / (at === 'top' ? box.h - deep : box.h)
  const strip = Math.round((deep * width) / wide)
  const beside = at === 'left' ? strip : 0
  const above = at === 'top' ? strip : 0
  const sheet = { width: width - beside, height: height - above }
  const kept = ratio ? Math.min(ratio / shape, shape / ratio) : 1
  const cut = kept < 0.97 && kept >= KEPT
  const part = usePart(cut || late ? picture : undefined, cut ? shape : undefined)
  // Nobody can tell whether it can be drawn. If it cannot, what is behind it is seen.
  const unsure = late && part === null
  const known = ratio ? !(cut && part === undefined) : unsure
  return (
    <View style={{ width, height }}>
      <View className="absolute" style={{ left: beside, top: above }}>
        {picture ? (
          <View style={{ ...sheet, overflow: 'hidden', backgroundColor: '#0b0e14' }}>
            {unsure ? <Jacket game={game} {...sheet} /> : null}
            <Image
              key={picture}
              source={picture}
              resizeMode={part ? 'stretch' : kept < KEPT ? 'contain' : 'cover'}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                ...sheet,
                ...(part && {
                  left: Math.round((-part.left * sheet.width) / part.width),
                  top: Math.round((-part.top * sheet.height) / part.height),
                  width: Math.round(sheet.width / part.width),
                  height: Math.round(sheet.height / part.height),
                }),
                opacity: known ? 1 : 0,
              }}
              {...events}
            />
          </View>
        ) : (
          <Jacket game={game} {...sheet} />
        )}
      </View>
      {strip && band ? (
        <View className="absolute left-0 top-0">
          <Strip
            id={game.system}
            band={band}
            width={at === 'top' ? width : strip}
            height={at === 'left' ? height : strip}
          />
        </View>
      ) : null}
    </View>
  )
}

/**
 * How the one in focus stands out from the others beside it: it comes forward, and they
 * step back. `idle`: the focus is not among them at all.
 */
export type Standing = 'front' | 'back' | 'idle'

export const standing = (active: boolean, focused: boolean): Standing =>
  focused ? (active ? 'front' : 'back') : 'idle'

/** The classes for `Standing`, for a cover together with its title. */
export const stance = (at: Standing, reduced = false) =>
  cn(
    !reduced && 'transition-all duration-150',
    at === 'front' ? 'scale-[1.08] opacity-100' : at === 'back' ? 'opacity-60' : 'opacity-100',
  )

const SIDES = {
  center: 'items-center justify-center',
  /** On the line that all the covers of a row stand on. */
  floor: 'items-center justify-end',
  /** On that line too, and flush with the title below it. */
  base: 'items-start justify-end',
  left: 'items-start justify-start',
}

/** A cover in the shape of its box, as large as fits in the room there is. */
export function Cover({
  game,
  width,
  height,
  at = 'center',
  raised = false,
  dim = 0,
}: {
  game: Game
  width: number
  height: number
  at?: keyof typeof SIDES
  /** With a shadow below it. */
  raised?: boolean
  /** How dark it is, from 0 to 1, while another one is in focus. */
  dim?: number
}) {
  const size = boxSize(game.system, width, height)
  return (
    <View className={SIDES[at]} style={{ width, height }}>
      <View
        style={{
          ...size,
          ...(raised && {
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 14 },
            shadowOpacity: 0.6,
            shadowRadius: 26,
          }),
        }}
      >
        <View className="overflow-hidden rounded-sm" style={size}>
          <Front game={game} {...size} />
          {/* Some boxes have a white strip, and a row in focus is white too. */}
          <View className="absolute left-0 top-0 rounded-sm border border-black/20" style={size} />
          {dim ? (
            <View className="absolute left-0 top-0 bg-black" style={{ ...size, opacity: dim }} />
          ) : null}
        </View>
      </View>
    </View>
  )
}

/** The title below a cover, on as many lines as it takes, up to `most`. */
export function CoverTitle({
  children,
  width,
  most = 2,
  left = false,
}: {
  children: string
  width: number
  most?: number
  /** Flush with a cover that stands at the left, not below the middle of it. */
  left?: boolean
}) {
  return (
    <View style={{ width, height: 24 * most }}>
      <Lines
        width={width}
        size={18}
        most={most}
        className={left ? 'text-white' : 'text-center text-white'}
      >
        {children}
      </Lines>
    </View>
  )
}
