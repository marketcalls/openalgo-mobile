// What the onboarding screens share while the group is mounted: the deps, the saved profile (its
// URL prefills the form), the signed-out notice, and each step's result. A device sign-in's tokens
// live here, in React state only, until they are saved; they are never put in a store, a URL, a
// route param or a log. A sign-in the draft drops before the save (another server, a new code) is
// revoked, best effort, so no unused grant stays on the web.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import type {
  DeviceAvailability,
  DeviceKit,
  DeviceSignIn,
  SignedOutNotice,
} from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import { log } from '~/core/log/logger'
import type { BrokerSession } from '~/core/services/connection'
import type { AppDeps } from '~/core/services/services'

/** The live-feed test and the token store are the device kit's: onboarding needs only these. */
export type OnboardingDeps = Pick<
  AppDeps,
  'fetch' | 'kv' | 'secureKV' | 'uuid' | 'now' | 'allowDevHosts'
>

export type Draft = {
  /** The saved profile, kept after sign-out: its id, URLs and http ack are reused. */
  existing: ServerProfile | null
  httpAcked: boolean
  /** The notice core left when the server signed this device out: the signed-out screen. */
  signedOut: SignedOutNotice | null
  /** From the server step; `device` is what discovery said there. */
  server?: { url: string; host: string; caps: Capabilities; device: DeviceAvailability }
  /** The version a too-old server reported, if any. */
  tooOldVersion?: string | null
  /**
   * OpenAlgo Desktop without device sign-in (`/desktop-not-yet`): the address as typed, its host
   * as the server screen read it, and the version it named.
   */
  desktop?: { url: string; host: string; version: string | null }
  /** From the device screen: an approved sign-in with both required permissions, checked. */
  signIn?: { signIn: DeviceSignIn; broker: string | null; brokerSession: BrokerSession }
}

type OnboardingContextValue = {
  deps: OnboardingDeps
  draft: Draft
  update: (patch: Partial<Draft>) => void
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null)

/** Renders nothing until the saved profile and the signed-out notice have been read. */
export function OnboardingProvider({
  deps,
  kit,
  children,
}: {
  deps: OnboardingDeps
  kit: Pick<DeviceKit, 'takeSignedOutNotice' | 'revoke'>
  children: ReactNode
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  // The draft as it is now: `update` reads it, never a render's copy, so a step that answers
  // late still sees (and revokes) the sign-in the draft holds by then.
  const current = useRef<Draft | null>(null)

  useEffect(() => {
    let live = true
    const profile = createProfileRepo(deps.kv)
      .load()
      .catch((e) => {
        log.warn('onboarding', 'could not read the saved profile', e)
        return null
      })
    const notice = kit.takeSignedOutNotice().catch((e) => {
      log.warn('onboarding', 'could not read the signed-out notice', e)
      return null
    })
    void Promise.all([profile, notice]).then(([existing, signedOut]) => {
      if (live) {
        current.current = { existing, signedOut, httpAcked: existing?.httpWarningAcked ?? false }
        setDraft(current.current)
      }
    })
    return () => {
      live = false
    }
  }, [deps.kv, kit])

  const update = useCallback(
    (patch: Partial<Draft>) => {
      const d = current.current
      if (!d) return
      const dropped = d.signIn
      if (dropped && 'signIn' in patch && patch.signIn?.signIn !== dropped.signIn) {
        const { endpoints, tokens } = dropped.signIn
        kit.revoke(endpoints, tokens.refreshToken).catch(() => {
          log.warn('onboarding', 'could not revoke an unused sign-in')
        })
      }
      current.current = { ...d, ...patch }
      setDraft(current.current)
    },
    [kit],
  )

  if (!draft) return null
  return (
    <OnboardingContext.Provider value={{ deps, draft, update }}>
      {children}
    </OnboardingContext.Provider>
  )
}

export function useOnboarding(): OnboardingContextValue {
  const v = useContext(OnboardingContext)
  if (!v) throw new Error('OnboardingProvider is missing')
  return v
}
