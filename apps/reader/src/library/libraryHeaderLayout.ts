import { cn } from '@/lib/utils'

/**
 * Class names for the library header row so root search stays single-row and fluid
 * across both narrow mobile screens and wide desktop windows without focus jumps.
 */
export function getLibraryHeaderClassName({ inFolder }: { inFolder: boolean }): string {
  return cn(
    'flex items-center gap-x-2.5 gap-y-2 md:gap-x-3',
    inFolder ? 'flex-wrap sm:flex-nowrap' : 'flex-nowrap',
  )
}

/**
 * Class names for the library search input wrapper.
 */
export function getLibrarySearchContainerClassName({ inFolder }: { inFolder: boolean }): string {
  return cn(
    'relative flex min-w-0 items-center',
    inFolder ? 'order-last w-full sm:order-0 sm:w-40 md:w-48' : 'flex-1',
  )
}
