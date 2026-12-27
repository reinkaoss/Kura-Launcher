import { Image, Text, View } from '@prosperokit/react'
import { useSystemLogo } from '@/lib/library'
import { SYSTEM_LOGOS } from '@/lib/system-logos'
import { type SystemId, system } from '@/lib/systems'
import { useArt } from './art'

/** `small` stands in a list; the other beside a title. */
const SIZES = {
  normal: { height: 48, wide: 128, tall: 26, side: 16, radius: 10 },
  small: { height: 32, wide: 84, tall: 17, side: 11, radius: 7 },
}
/** For one long line of letters, which would be too low to read in the width of the others. */
const LONG = { ratio: 6, normal: { wide: 176, side: 12 }, small: { wide: 98, side: 6 } }
/** A name with more letters than this is as wide as such a logo. */
const LETTERS = 7
/** A logo that is nearly as high as it is wide needs more of the height to be read. */
const SQUARE = 1.6
/** For systems whose boxes have no strip, or a black one that is lost on a dark page. */
const PLAIN = { color: '#3a4358', ink: '#ffffff' }
/** For logos in colours of their own. */
const WHITE = { color: '#ffffff', ink: undefined }

function badgeColours(band: { color: string; ink: string } | undefined) {
  if (!band) return PLAIN
  const lightest = Math.max(
    ...[1, 3, 5].map((i) => Number.parseInt(band.color.slice(i, i + 2), 16)),
  )
  return lightest < 48 ? PLAIN : band
}

/** What has been looked up of a console's logo, if it can be shown. */
export function useLogo(id: SystemId) {
  const source = useSystemLogo(id)
  const art = useArt(source)
  const logo = source && !art.failed ? SYSTEM_LOGOS[id] : undefined
  return { source, logo, events: art.events }
}

/** The part of a logo that is shown, this high, in `ink` when it is only an outline. */
export function LogoMark({
  id,
  height,
  widest,
  ink,
}: {
  id: SystemId
  height: number
  widest: number
  ink?: string
}) {
  const { source, logo, events } = useLogo(id)
  if (!source || !logo) return null
  const part = logo.part ?? 1
  const shown = logo.ratio / part
  const tall = Math.min(widest / shown, height)
  const width = Math.round(tall * shown)
  return (
    <View className="overflow-hidden" style={{ width, height: Math.round(tall) }}>
      <Image
        source={source}
        resizeMode="contain"
        style={{
          width,
          height: Math.round(tall / part),
          ...(ink && { tintColor: ink }),
        }}
        {...events}
      />
    </View>
  )
}

/**
 * Which console a game is for: its logo in the colours of its boxes, in one size and
 * shape for all of them. Its name stands there until the logo has been looked up.
 */
export function SystemBadge({ id, small = false }: { id: SystemId; small?: boolean }) {
  const size = SIZES[small ? 'small' : 'normal']
  const { short, case: box } = system(id)
  const { logo } = useLogo(id)
  if (logo?.kind === 'field' && !logo.ground) {
    return (
      <View
        testID={`badge-${id}`}
        className="overflow-hidden"
        style={{ borderRadius: size.radius }}
      >
        <LogoMark id={id} height={size.height} widest={size.height * logo.ratio} />
      </View>
    )
  }
  const { color, ink } = logo?.ground
    ? { color: logo.ground, ink: undefined }
    : logo?.kind === 'colours'
      ? WHITE
      : badgeColours(box.band)
  const shown = logo ? logo.ratio / (logo.part ?? 1) : 1
  const isLong = logo ? shown > LONG.ratio : short.length > LETTERS
  const { wide, side } = isLong ? LONG[small ? 'small' : 'normal'] : size
  return (
    <View
      testID={`badge-${id}`}
      className="items-center justify-center"
      style={{
        height: size.height,
        paddingHorizontal: side,
        borderRadius: size.radius,
        backgroundColor: color,
        // Some are white, and so is a row in focus.
        borderWidth: 1,
        borderColor: '#00000033',
      }}
    >
      {logo ? (
        <LogoMark
          id={id}
          height={shown < SQUARE ? size.tall * 1.45 : size.tall}
          widest={wide}
          ink={ink}
        />
      ) : (
        <Text
          numberOfLines={1}
          className={small ? 'text-xs font-bold' : 'text-base font-bold'}
          style={{ color: ink }}
        >
          {short}
        </Text>
      )}
    </View>
  )
}
