// The name this phone sends as `device_name` (PRD "Clients", M-11): its model, reduced to ASCII
// letters, digits, space and -_.()', at most DEVICE_NAME_MAX characters; the server applies the
// same rule, so the app shows the name the web lists.
import { DEVICE_NAME_MAX } from './contract'

export const FALLBACK_DEVICE_NAME = 'OpenAlgo Mobile'

export function deviceNameFrom(model: string | null | undefined): string {
  if (typeof model !== 'string') return FALLBACK_DEVICE_NAME
  const name = model
    .replace(/[^A-Za-z0-9 \-_.()']/g, '')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, DEVICE_NAME_MAX)
    .trim()
  return name === '' ? FALLBACK_DEVICE_NAME : name
}
