// The server step as the screens run it (design 7.1 steps 1 and 2, device-only design 3): the
// probe, then discovery; a server that offers device sign-in goes to "Sign in with this device",
// one that cannot sign this phone in to /device-off (which says why), a too-old one to /update. No
// answer from discovery stays where it is with a line to try again (a ban with the ban copy). The
// server screen, the signed-out screen's "Sign in again", the turned-off screen's "Check again"
// and the device screen (when the code endpoint has gone) share it.
import { type Href, useRouter } from 'expo-router'
import { useState } from 'react'
import { Platform } from 'react-native'
import { useDeviceKit } from '~/core/auth/contract'
import { userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { useOnboarding } from './context'
import { COPY, serverErrorLines } from './copy'
import { type ServerStepResult, serverStep } from './flow'

export type SubmitOptions = {
  /** `replace` swaps the screen that asked for the next one (Check again, a code gone). */
  nav?: 'push' | 'replace'
  /** The route the caller is on: a result that leads there updates the draft and stays. */
  here?: Href
}

export function useServerSubmit() {
  const { deps, update } = useOnboarding()
  const kit = useDeviceKit()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  /** Runs the step and routes by its result, which it returns (null when the step threw). */
  const submit = async (
    input: string,
    at: { host: string; home: boolean },
    o: SubmitOptions = {},
  ): Promise<ServerStepResult | null> => {
    const go = (to: Href) => {
      if (to === o.here) return
      if (o.nav === 'replace') router.replace(to)
      else router.push(to)
    }
    setErrors([])
    setBusy(true)
    try {
      const r = await serverStep(input, { ...deps, kit })
      if (r.kind === 'ok') {
        const device = r.device
        if (device.kind === 'unknown') {
          // nothing is known: a ban stops all traffic (P1 7.5); anything else can be tried again
          setErrors([
            device.error.kind === 'IpBanned' ? userMessage(device.error) : COPY.deviceUnknown,
          ])
          return r
        }
        update({
          server: { url: r.url, host: at.host, caps: r.caps, device },
          signIn: undefined,
        })
        go(device.kind === 'on' ? '/device' : '/device-off')
      } else if (r.kind === 'too_old') {
        update({ tooOldVersion: r.version })
        go('/update')
      } else {
        setErrors(serverErrorLines(r, { home: at.home, ios: Platform.OS === 'ios' }))
      }
      return r
    } catch (e) {
      log.warn('onboarding', 'server step failed', e)
      setErrors([COPY.failed])
      return null
    } finally {
      setBusy(false)
    }
  }

  return { busy, errors, setErrors, submit }
}
