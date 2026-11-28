// The server step as the screens run it (design 7.1 steps 1 and 2, device sign-in design 4.2):
// the probe, then, unless the key was chosen, discovery; a capable server goes to "Sign in with
// this device", any other to the API key with discovery's note, a too-old one to /update. The
// server screen and the signed-out screen share it.
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Platform } from 'react-native'
import { useDeviceKit } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { useOnboarding } from './context'
import { COPY, serverErrorLines } from './copy'
import { serverStep } from './flow'

export function useServerSubmit() {
  const { deps, update } = useOnboarding()
  const kit = useDeviceKit()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  /** `device: false` (the user asked for the key) sends no discovery request. */
  const submit = async (
    input: string,
    at: { host: string; home: boolean; device: boolean },
  ): Promise<void> => {
    setErrors([])
    setBusy(true)
    try {
      const r = await serverStep(input, at.device ? { ...deps, kit } : deps)
      if (r.kind === 'ok') {
        update({
          server: { url: r.url, host: at.host, caps: r.caps, device: r.device },
          deviceGone: false,
          key: undefined,
          signIn: undefined,
        })
        router.push(r.device?.kind === 'on' ? '/device' : '/key')
      } else if (r.kind === 'too_old') {
        update({ tooOldVersion: r.version })
        router.push('/update')
      } else {
        setErrors(serverErrorLines(r, { home: at.home, ios: Platform.OS === 'ios' }))
      }
    } catch (e) {
      log.warn('onboarding', 'server step failed', e)
      setErrors([COPY.failed])
    } finally {
      setBusy(false)
    }
  }

  return { busy, errors, setErrors, submit }
}
