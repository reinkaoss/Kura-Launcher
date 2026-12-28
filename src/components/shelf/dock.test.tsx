import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { createRef } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { Dock, type DockId } from './dock'

vi.mock('@/lib/use-profile', () => ({ useProfile: () => ({ name: 'Someone' }) }))

const pressed = vi.fn()
const ids: DockId[] = [
  'home',
  'recent',
  'search',
  'messages',
  'cinema',
  'tabs',
  'online',
  'controller',
  'settings',
  'profile',
  'power',
]

function open(shown = true) {
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform: 'ps5', titleId: 'X', version: '1', uptimeMs: 0 }
  return renderNative(
    <Dock
      items={ids.map((id) => ({ id, label: `About ${id}`, onPress: () => pressed(id) }))}
      first={createRef()}
      messages={createRef()}
      up={createRef()}
      shown={shown}
      reduced
      onFocus={() => {}}
    />,
    { bridge },
  )
}

beforeEach(() => pressed.mockClear())

it('does what each button says, and names only the one in focus', async () => {
  const { find, fireEvent } = open()
  for (const id of ids) {
    const button = () => {
      const found = find(`dock-${id}`)
      if (!found) throw new Error(`There is no button ${id}.`)
      return found
    }
    expect(button().text).not.toContain(`About ${id}`)
    await act(async () => fireEvent(button(), 'focus'))
    expect(button().text).toContain(`About ${id}`)
    await act(async () => fireEvent(button(), 'press'))
    expect(pressed).toHaveBeenLastCalledWith(id)
    await act(async () => fireEvent(button(), 'blur'))
  }
})
