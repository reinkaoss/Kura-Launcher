import { act, renderNative } from '@prosperokit/testing'
import { createElement, Fragment } from 'react'
import { expect, it } from 'vitest'
import { textWidth } from '@/lib/titles'
import { dismissToast, Toaster, toast, useMessages, useToastsBesidePanel } from './toast'

function Page({ panel }: { panel: boolean }) {
  useToastsBesidePanel(panel)
  return createElement(Toaster)
}

it('breaks a long message into lines that fit, and leaves nothing out', async () => {
  const view = renderNative(createElement(Page, { panel: false }))
  const title = 'Your installed games could not be read'
  const description = 'These are the games from last time. Is ShadowMountPlus running?'
  let id = ''
  await act(() => {
    id = toast({ title, description })
  })
  const lines = view.findAll('Text').map((line) => line.text)
  expect(lines).toEqual([
    title,
    'These are the games from last time.',
    'Is ShadowMountPlus running?',
  ])
  for (const line of lines) expect(textWidth(line, 24)).toBeLessThan(516)
  await act(() => dismissToast(id))
  expect(view.findAll('Text')).toEqual([])
})

it('stands beside a panel for as long as that is open', () => {
  const at = () => JSON.stringify(view.find('toaster')?.props)
  const view = renderNative(createElement(Page, { panel: false }))
  const usual = at()
  expect(usual).toContain('"translateX":0')
  view.rerender(createElement(Page, { panel: true }))
  expect(at()).toContain('"translateX":-672')
  view.rerender(createElement(Page, { panel: false }))
  expect(at()).toBe(usual)
  // The page with the panel is left altogether.
  view.rerender(createElement(Fragment, null, createElement(Page, { panel: true })))
  view.rerender(createElement(Toaster))
  expect(at()).toBe(usual)
})

let heard: (string | undefined)[] = []
function Reader() {
  heard = useMessages().map((message) => message.title)
  return null
}

it('keeps what was said last to be read again, the latest first', async () => {
  renderNative(createElement(Reader))
  await act(() => {
    // Said twice at the same time, it is one message.
    for (const title of ['1', '2', '3', '4', '5', '6', '6']) toast(title)
  })
  expect(heard).toEqual(['6', '5', '4'])
})
