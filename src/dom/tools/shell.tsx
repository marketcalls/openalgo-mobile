// ToolShell, the provider shell a tool page renders in by default (design 7.8; ux-bar T11): what the
// web's App and Providers give a page, a query client and a router at the tool's path, around the
// shell shellCore.tsx holds. An entry whose pages use no router or query hook mounts BareToolShell
// (shellCore.tsx) instead, so that neither package is in its bundle (design 17.6; ruling 12a); one
// whose pages use a router hook and no query hook mounts RouterToolShell (routerShell.tsx), so the
// query client is not.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type JSX, type ReactNode, useState } from 'react'
import { RouterFrame } from './routerShell'
import { ShellCore, type ShellFrame, type ToolShellProps } from './shellCore'

export {
  FALLBACK_BODY,
  FALLBACK_TITLE,
  type ShellHost,
  type ToolShellProps,
} from './shellCore'

/** QueryClientProvider (retry 0, staleTime 60_000, refetchOnWindowFocus false) > MemoryRouter,
 *  which opens at the tool's path with init's query (a page reads it with useSearchParams). */
function ProviderFrame(p: Parameters<ShellFrame>[0]): ReactNode {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 0, staleTime: 60_000, refetchOnWindowFocus: false } },
      }),
  )
  return (
    <QueryClientProvider client={client}>
      <RouterFrame {...p} />
    </QueryClientProvider>
  )
}

/** The shell with the web's providers: QueryClientProvider > MemoryRouter, initialEntries
 *  [path + (search ? '?' + search : '')]. */
export function ToolShell(p: ToolShellProps): JSX.Element {
  return <ShellCore {...p} frame={ProviderFrame} />
}
