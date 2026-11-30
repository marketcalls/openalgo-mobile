// Which OpenAlgo a server is (owner 2026-11-30): OpenAlgo web, the Flask server with four-part
// 2.x versions (2.0.3.8), or OpenAlgo Desktop, the Rust/Tauri engine. Desktop mirrors web's
// /api/v1 and WebSocket on the same ports, and its /auth/app-info has the same shape, but it numbers
// its own releases 1.0.x (1.0.10, 1.0.11), so every version floor is the product's own. Desktop
// will name itself (`"product": "desktop"` in app-info and in device discovery) when it gets
// device sign-in; until then a three-part version with major 1 is Desktop.
// Relative imports only: core/http/errors.ts reads it, and scripts/golden.test.mjs loads that file
// with Node's own resolver.
import { normalizeVersion } from './version'

export const SERVER_PRODUCTS = ['web', 'desktop'] as const
export type ServerProduct = (typeof SERVER_PRODUCTS)[number]

/**
 * A `product` field, app-info's or discovery's: 'desktop' is Desktop and any other string is web
 * (an unknown product is web, owner 2026-11-30). Null when it is not a string: it names none.
 */
export function readProduct(v: unknown): ServerProduct | null {
  if (typeof v !== 'string') return null
  return v.trim().toLowerCase() === 'desktop' ? 'desktop' : 'web'
}

// Desktop's Cargo version: three parts, major 1, a pre-release or build suffix allowed.
const DESKTOP_VERSION = /^1\.\d+\.\d+(?:[-+][0-9A-Za-z.-]*)?$/

/** A server that names no product: Desktop when its version is three-part with major 1. */
export function productFromVersion(version: string | null): ServerProduct {
  return version !== null && DESKTOP_VERSION.test(normalizeVersion(version)) ? 'desktop' : 'web'
}

/**
 * The server's product: discovery's `product` when it named one (it wins when app-info names
 * another), else app-info's, else the version's shape.
 */
export function serverProduct(o: {
  discovery?: ServerProduct | null
  appInfo?: ServerProduct | null
  version: string | null
}): ServerProduct {
  return o.discovery ?? o.appInfo ?? productFromVersion(o.version)
}

export const PRODUCT_NAMES: Readonly<Record<ServerProduct, string>> = {
  web: 'OpenAlgo',
  desktop: 'OpenAlgo Desktop',
}

/** What the app calls a server: "OpenAlgo 2.0.3.8", "OpenAlgo Desktop 1.0.11". */
export const serverName = (product: ServerProduct, version: string): string =>
  `${PRODUCT_NAMES[product]} ${version}`

/**
 * A version where the app has always shown a bare web one (a gate's reason, a toast, Diagnostics):
 * a web version stays bare, a Desktop one is named, so it is never read as web's.
 */
export const namedVersion = (product: ServerProduct, version: string): string =>
  product === 'web' ? version : serverName(product, version)
