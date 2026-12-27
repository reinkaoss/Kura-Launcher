import * as native from '@prosperokit/native/client'
import { toast } from '@/components/ui/toast'

/** Asks for a text on the console's keyboard. `null` when it was closed or did not open. */
export async function askText(
  options: Parameters<typeof native.ime.open>[0],
): Promise<string | null> {
  try {
    return await native.ime.open(options)
  } catch (e) {
    console.error('keyboard:', e)
    toast({
      title: 'The keyboard did not open',
      description: 'Wait a moment, then try again.',
      variant: 'destructive',
    })
    return null
  }
}
