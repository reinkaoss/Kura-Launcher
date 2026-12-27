import { Portal, Text, View } from '@prosperokit/react'
import { UiIcon } from '@prosperokit/ui/primitives'
import { colors, durations, fontSizes } from '@prosperokit/ui/theme'
import { cva, type VariantProps } from 'class-variance-authority'
import { CircleAlert, CircleCheck, Info } from 'lucide'
import { useEffect, useSyncExternalStore } from 'react'
import { titleLines } from '@/lib/titles'
import { cn } from '@/lib/utils'

const toastVariants = cva('flex-row items-center gap-4 rounded-lg border-2 bg-ps-bg-elevated p-4', {
  variants: {
    variant: {
      default: 'border-ps-border',
      destructive: 'border-ps-danger',
      success: 'border-ps-success',
    },
  },
  defaultVariants: { variant: 'default' },
})

export type ToastVariant = NonNullable<VariantProps<typeof toastVariants>['variant']>

export interface ToastOptions {
  title?: string
  description?: string
  variant?: ToastVariant
  /** Milliseconds until it dismisses itself. Default 4000; `0` keeps it until `dismiss`. */
  duration?: number
}

export interface ToastItem extends ToastOptions {
  id: string
}

/** A toast that was shown, and when. */
export type Said = ToastItem & { at: Date }

/** More than this would cover what the page is about. */
const MOST = 2
/** How many are kept to be read again: as many as fit on their panel, however long. */
const KEPT = 3

let items: ToastItem[] = []
let said: Said[] = []
let nextId = 1
let besidePanel = false
const listeners = new Set<() => void>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()

function tell() {
  for (const listener of [...listeners]) listener()
}

function emit(next: ToastItem[]) {
  items = next
  tell()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function snapshot(): ToastItem[] {
  return items
}

/** What was said since the app was started, the latest first. */
export function useMessages(): Said[] {
  return useSyncExternalStore(
    subscribe,
    () => said,
    () => said,
  )
}

/** Dismisses a toast by the id `toast()` returned. */
export function dismissToast(id: string): void {
  clearTimeout(timers.get(id))
  timers.delete(id)
  if (items.some((t) => t.id === id)) emit(items.filter((t) => t.id !== id))
}

/** Shows a toast from anywhere (no hook needed); returns its id. Needs a mounted `<Toaster />` to be visible. */
export function toast(options: string | ToastOptions): string {
  const opts: ToastOptions = typeof options === 'string' ? { title: options } : options
  // The same one again only stays longer.
  const same = items.find((t) => t.title === opts.title && t.description === opts.description)
  const id = same?.id ?? `toast-${nextId++}`
  if (!same) {
    for (const old of items.slice(0, 1 - MOST)) dismissToast(old.id)
    said = [{ ...opts, id, at: new Date() }, ...said].slice(0, KEPT)
    emit([...items, { ...opts, id }])
  }
  clearTimeout(timers.get(id))
  const duration = opts.duration ?? durations.toast
  if (duration > 0)
    timers.set(
      id,
      setTimeout(() => dismissToast(id), duration),
    )
  return id
}

export interface UseToast {
  toast: typeof toast
  dismiss: typeof dismissToast
}

const api: UseToast = { toast, dismiss: dismissToast }

export function useToast(): UseToast {
  return api
}

/** While `open`, there is a panel at the right, and toasts stand to the left of it. */
export function useToastsBesidePanel(open: boolean): void {
  useEffect(() => {
    if (!open) return
    besidePanel = true
    tell()
    return () => {
      besidePanel = false
      tell()
    }
  }, [open])
}

function variantIcon(variant: ToastVariant) {
  switch (variant) {
    case 'success':
      return { icon: CircleCheck, color: colors.success }
    case 'destructive':
      return { icon: CircleAlert, color: colors.danger }
    default:
      return { icon: Info, color: colors.textMuted }
  }
}

/** The longest line, so that a card with its icon and edges fits the panel with all of them. */
const LINE = 516

/** Each line is a text of its own, so that a card is as wide as its longest one and no wider. */
function Message({
  children,
  size,
  className,
}: {
  children: string
  size: number
  className: string
}) {
  return titleLines(children, LINE, size, Number.POSITIVE_INFINITY).map((line, i) => (
    <Text
      // biome-ignore lint/suspicious/noArrayIndexKey: the lines never change places
      key={i}
      className={className}
      style={{ fontSize: size, lineHeight: Math.round(size * 1.34) }}
    >
      {line}
    </Text>
  ))
}

export function ToastCard({ item }: { item: ToastItem }) {
  const variant = item.variant ?? 'default'
  const { icon, color } = variantIcon(variant)
  return (
    <View testID={item.id} focusable={false} className={toastVariants({ variant })}>
      <UiIcon icon={icon} size={32} color={color} />
      <View>
        {item.title ? (
          <Message size={fontSizes.base} className="font-normal text-ps-text">
            {item.title}
          </Message>
        ) : null}
        {item.description ? (
          <Message size={fontSizes.sm} className="text-white/80">
            {item.description}
          </Message>
        ) : null}
      </View>
    </View>
  )
}

/** From the margin of the page to 48 pixels beside a panel, which is 720 wide. */
const ASIDE = 96 - (720 + 48)

/**
 * Stack at the right, on the margin of the page and below the top bar, so that the tabs and
 * the buttons there are never under it; never takes focus. Mount once.
 */
export function Toaster({
  className,
  testID = 'toaster',
}: {
  className?: string
  testID?: string
}) {
  const stack = useSyncExternalStore(subscribe, snapshot, snapshot)
  const aside = useSyncExternalStore(
    subscribe,
    () => besidePanel,
    () => besidePanel,
  )
  return (
    <Portal>
      <View
        focusable={false}
        testID={testID}
        className={cn(
          'absolute right-[96px] top-[120px] w-[640px] items-end gap-3',
          // Back again it goes at once, together with the panel: most toasts are sent by what
          // closes one, and would fly in from beside it.
          aside && 'transition-all duration-150',
          className,
        )}
        // Above a panel that was opened after it, while it slides out of the way.
        style={{ zIndex: 10, transform: [{ translateX: aside ? ASIDE : 0 }] }}
      >
        {stack.map((item) => (
          <ToastCard key={item.id} item={item} />
        ))}
      </View>
    </Portal>
  )
}
