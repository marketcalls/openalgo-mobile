// RouterToolShell, the router-only option of ToolShell (design 17.6; plan F rulings 7 and 12): the
// shell in a MemoryRouter at the tool's path, with no QueryClientProvider. An entry whose pages call
// react-router hooks and no query hook mounts it (Strategy Builder and Strategy Portfolio: their
// closures import react-router and never @tanstack/react-query), so its bundle holds the router but
// not the query client, about 91 KB less. ToolShell (shell.tsx) is this frame inside the web's
// QueryClientProvider. This module imports no query package.
import type { JSX, ReactNode } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { ShellCore, type ShellFrame, type ShellLocation, type ToolShellProps } from './shellCore'

/** The router's location, as the shell's routes read it (the query without its `?`). */
function RouterLocation({ children }: { children: (at: ShellLocation) => ReactNode }): ReactNode {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  return children({ pathname, search: search.replace(/^\?/, ''), navigate })
}

/** MemoryRouter, which opens at the tool's path with init's query (a page reads it with
 *  useSearchParams): initialEntries [path + (search ? '?' + search : '')]. */
export function RouterFrame({ path, search, children }: Parameters<ShellFrame>[0]): ReactNode {
  return (
    <MemoryRouter initialEntries={[search ? `${path}?${search}` : path]}>
      <RouterLocation>{children}</RouterLocation>
    </MemoryRouter>
  )
}

/**
 * ToolShell's router-only option: the same shell in a MemoryRouter and no QueryClientProvider, for
 * an entry whose pages use a router hook and no query hook. A page that calls a query hook throws
 * (and shows the route's fallback), so an entry with such a page mounts ToolShell.
 */
export function RouterToolShell(p: ToolShellProps): JSX.Element {
  return <ShellCore {...p} frame={RouterFrame} />
}
