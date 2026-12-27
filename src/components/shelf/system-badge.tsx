import { Image, Text, View } from '@prosperokit/react'
import { useSystemLogo } from '@/lib/library'
import { SYSTEM_LOGOS } from '@/lib/system-logos'
import { type SystemId, system } from '@/lib/systems'
import { useArt } from './art'

/** `small` stands in a list; the other beside a title. */
const SIZES = {
  normal: { height: 48, field: 56, wide: 128, tall: 26, side: 16 },
  small: { height: 32, field: 40, wide: 84, tall: 17, side: 11 },
}
/** A logo that is nearly as high as it is wide needs more of the height to be read. */
const SQUARE = 1.6
/** For systems whose boxes have no strip in a colour of their own. */
const PLAIN = { color: '#2b3242', ink: '#ffffff' }

/**
 * Which console a game is for: its logo in the colours of its boxes, in one size and
 * shape for all of them. Its name stands there until the logo has been looked up.
 */
export function SystemBadge({ id, small = false }: { id: SystemId; small?: boolean }) {
  const size = SIZES[small ? 'small' : 'normal']
  const { short, case: box } = system(id)
  const source = useSystemLogo(id)
  const art = useArt(source)
  const logo = source && !art.failed ? SYSTEM_LOGOS[id] : undefined
  if (source && logo?.kind === 'field') {
    const field = { width: Math.round(size.field * logo.ratio), height: size.field }
    return (
      <View
        testID={`badge-${id}`}
        className="overflow-hidden"
        style={{ ...field, borderRadius: Math.round(size.field * 0.16) }}
      >
        <Image source={source} resizeMode="contain" style={field} {...art.events} />
      </View>
    )
  }
  const { color, ink } =
    logo?.kind === 'colours' ? { color: '#ffffff', ink: '' } : (box.band ?? PLAIN)
  // The part of the logo that is shown, and the size that this fits in at.
  const part = logo?.part ?? 1
  const shown = logo ? logo.ratio / part : 1
  const height = Math.min(size.wide / shown, shown < SQUARE ? size.tall * 1.45 : size.tall)
  return (
    <View
      testID={`badge-${id}`}
      className="items-center justify-center"
      style={{
        height: size.height,
        paddingHorizontal: size.side,
        borderRadius: small ? 7 : 10,
        backgroundColor: color,
      }}
    >
      {source && logo ? (
        <View
          className="overflow-hidden"
          style={{ width: Math.round(height * shown), height: Math.round(height) }}
        >
          <Image
            source={source}
            resizeMode="contain"
            style={{
              width: Math.round(height * shown),
              height: Math.round(height / part),
              ...(ink && { tintColor: ink }),
            }}
            {...art.events}
          />
        </View>
      ) : (
        <Text
          className={small ? 'text-xs font-bold' : 'text-base font-bold'}
          style={{ color: ink }}
        >
          {short}
        </Text>
      )}
    </View>
  )
}
