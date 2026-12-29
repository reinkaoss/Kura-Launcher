import { Image, Text, View } from '@prosperokit/react'
import { useSystemLogo } from '@/lib/library'
import { SYSTEM_LOGOS } from '@/lib/system-logos'
import { isTile, type SystemId, system } from '@/lib/systems'
import { useArt } from './art'

/** One size for every console. `small` stands in a list; the other beside a title. */
const SIZES = {
  normal: { width: 134, height: 40, radius: 9, letters: 21 },
  small: { width: 107, height: 32, radius: 7, letters: 17 },
}
/** How high a logo is in it: one long line of letters, and one nearly as high as it is wide. */
const LINE = 0.6
const BLOCK = 0.82
const SQUARE = 3
/** For systems whose boxes have no strip, or a black one that is lost on a dark page. */
const PLAIN = { color: '#3a4358', ink: '#ffffff' }
/** For logos in colours of their own. */
const WHITE = { color: '#ffffff', ink: '#0c0d10' }
/** The field of a logo that is one itself: it goes on to both sides of it. */
const FIELDS: Partial<Record<SystemId, string>> = { switch: '#e60012', switch2: '#e60012' }

/**
 * The colours that stand for a console, and what is written on them. `own`: its logo keeps
 * the colours it has.
 */
export function systemColours(id: SystemId): { color: string; ink: string; own?: boolean } {
  if (isTile(id)) return { color: '#ffffff2e', ink: '#ffffff' }
  const logo = SYSTEM_LOGOS[id]
  const ground = logo?.ground ?? FIELDS[id]
  if (ground) return { color: ground, ink: '#ffffff', own: true }
  if (logo?.kind === 'colours') return { ...WHITE, own: true }
  if (id === 'ps5') return WHITE
  const { band } = system(id).case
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
  const { logo } = useLogo(id)
  const { color, ink, own } = systemColours(id)
  const shape = logo ? logo.ratio / (logo.part ?? 1) : 1
  const whole = logo?.kind === 'field' && !logo.ground
  const height = size.height * (whole ? 1 : shape < SQUARE ? BLOCK : LINE)
  return (
    <View
      testID={`badge-${id}`}
      className="items-center justify-center overflow-hidden"
      style={{
        width: size.width,
        height: size.height,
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
          height={height}
          widest={size.width * 0.85}
          ink={own || whole ? undefined : ink}
        />
      ) : (
        <Text
          numberOfLines={1}
          className="font-bold"
          style={{ color: ink, fontSize: size.letters }}
        >
          {isTile(id) ? 'App' : system(id).short}
        </Text>
      )}
    </View>
  )
}
