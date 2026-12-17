import edgeEverLogo from '@/assets/connector-logos/edgeever.svg?url'
import notionLogo from '@/assets/connector-logos/notion.png?url'
import obsidianLogo from '@/assets/connector-logos/obsidian.svg?url'
import { cn } from '@/lib/utils'
import { type ConnectorProvider } from '../api'

const PROVIDER_LOGOS: Record<ConnectorProvider, string> = {
  edgeever: edgeEverLogo,
  obsidian: obsidianLogo,
  notion: notionLogo,
}

export function ConnectorProviderIcon({
  provider,
  className,
}: {
  provider: ConnectorProvider
  className?: string
}) {
  return (
    <img
      src={PROVIDER_LOGOS[provider]}
      alt=""
      aria-hidden="true"
      className={cn(
        'size-4 shrink-0 object-contain',
        provider === 'edgeever' && 'rounded-[4px]',
        className,
      )}
    />
  )
}
