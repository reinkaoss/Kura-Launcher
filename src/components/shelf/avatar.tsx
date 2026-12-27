import { Image, Text, View } from '@prosperokit/react'
import { useState } from 'react'
import type { Profile } from '@/lib/profile'

const LETTER_BACKDROP = {
  angle: 160,
  stops: [
    { offset: 0, color: '#67aee8' },
    { offset: 1, color: '#354881' },
  ],
}

// The engine says only once that a picture cannot be drawn, so it is remembered here.
const broken = new Set<string>()

interface AvatarProps {
  profile: Profile
  /** Across, in pixels. */
  size: number
}

/** Someone's picture in a circle, or the first letter of their name. */
export function Avatar({ profile, size }: AvatarProps) {
  const [, again] = useState(0)
  const picture = profile.avatar && !broken.has(profile.avatar) ? profile.avatar : undefined
  const [letter = ''] = profile.name.trim()
  const circle = { width: size, height: size, borderRadius: size / 2 }
  return (
    <View testID="avatar" style={{ width: size, height: size }}>
      {picture ? (
        <View className="overflow-hidden bg-ps-surface" style={circle}>
          <Image
            key={picture}
            source={picture}
            resizeMode="cover"
            style={{ width: size, height: size }}
            onError={() => {
              broken.add(picture)
              again((n) => n + 1)
            }}
          />
        </View>
      ) : (
        <View
          className="items-center justify-center"
          style={{ ...circle, backgroundGradient: LETTER_BACKDROP }}
        >
          <Text
            className="font-normal text-ps-text"
            style={{ fontSize: Math.round(size * 0.46), lineHeight: Math.round(size * 0.6) }}
          >
            {letter.toUpperCase()}
          </Text>
        </View>
      )}
    </View>
  )
}
