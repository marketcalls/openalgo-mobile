// The server step as the screens run it (design 7.1 steps 1 and 2, device-only design 3): the
// probe, then discovery; a server that offers device sign-in goes to "Sign in with this device",
// one that cannot sign this phone in to /device-off (which says why), a too-old one to /update,
// and OpenAlgo Desktop without device sign-in to /desktop-not-yet (owner 2026-11-30). No answer
// from discovery stays where it is with a line to try again (a ban with the ban copy). The server
// screen, the signed-out screen's "Sign in again", the turned-off and not-yet screens' "Check
// again" and the device screen (when the code endpoint has gone) share it.
//
// An answer counts only while the screen that asked is still there and asked nothing since: one
// that comes after its screen has gone (Cancel, the header's or Android's back, a server slow to
// answer) changes nothing and goes nowhere. The router is global, and a late draft update could
// otherwise put that server under a device screen showing another server's code.
import { type Href, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { useDeviceKit } from '~/core/auth/contract'
import { userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { useOnboarding } from './context'
import { COPY, serverErrorLines } from './copy'
import { type ServerStepResult, serverRoute, serverStep } from './flow'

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
  // Each step takes the next number; leaving the screen takes one too, so no step's is current.
  const step = useRef(0)
  useEffect(
    () => () => {
      step.current += 1
    },
    [],
  )

  /**
   * Runs the step and routes by its result, which it returns: null when the step threw, or when
   * its answer came after the screen had gone (or after a newer step) and was dropped.
   */
  const submit = async (
    input: string,
    at: { host: string; home: boolean },
    o: SubmitOptions = {},
  ): Promise<ServerStepResult | null> => {
    const mine = ++step.current
    const current = () => step.current === mine
    const go = (to: Href) => {
      if (to === o.here) return
      if (o.nav === 'replace') router.replace(to)
      else router.push(to)
    }
    setErrors([])
    setBusy(true)
    try {
      const r = await serverStep(input, { ...deps, kit })
      if (!current()) return null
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
      } else if (r.kind === 'too_old') {
        update({ tooOldVersion: r.version })
      } else if (r.kind === 'desktop_not_yet') {
        update({ desktop: { url: r.url, host: at.host, version: r.version } })
      } else {
        setErrors(serverErrorLines(r, { home: at.home, ios: Platform.OS === 'ios' }))
        return r
      }
      const to = serverRoute(r)
      if (to) go(to)
      return r
    } catch (e) {
      log.warn('onboarding', 'server step failed', e)
      if (current()) setErrors([COPY.failed])
      return null
    } finally {
      if (current()) setBusy(false)
    }
  }

  return { busy, errors, setErrors, submit }
}
