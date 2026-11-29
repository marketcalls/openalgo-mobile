import { act, render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
import type { DeviceEndpoints, DeviceSignIn } from '~/core/auth/contract'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { type Draft, OnboardingProvider, useOnboarding } from './context'

const ORIGIN = 'https://algo.example.com'
const ENDPOINTS: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: 'wss://algo.example.com/ws', reachableFromNetwork: true },
}

/** A checked sign-in as the device screen puts it in the draft; `n` tells them apart. */
function checked(n: number): NonNullable<Draft['signIn']> {
  const signIn: DeviceSignIn = {
    tokens: {
      accessToken: ['hdr', 'claims', `sig${n}`].join('.'),
      refreshToken: `r-${n}-${'q'.repeat(12)}`,
      expiresInS: 900,
      scopes: ['read:market', 'read:account', 'write:orders'],
      deviceId: `dev-${n}`,
      receivedAt: 0,
    },
    endpoints: ENDPOINTS,
    deviceName: 'Pixel 8',
  }
  return { signIn, broker: 'zerodha', brokerSession: 'active' }
}

type Update = (patch: Partial<Draft>) => void
/** The `update` of the first render, as a step that started then and answers late holds it. */
let first: Update | null = null

function Probe() {
  const { draft, update } = useOnboarding()
  first ??= update
  return <Text testID="signed-in">{draft.signIn?.signIn.tokens.deviceId ?? 'none'}</Text>
}

async function mount() {
  first = null
  const kit = {
    takeSignedOutNotice: jest.fn(async () => null),
    revoke: jest.fn<Promise<void>, [DeviceEndpoints, string]>(async () => {}),
  }
  const deps = {
    fetch: jest.fn(),
    kv: memoryKV(),
    secureKV: memoryKV(),
    uuid: () => 'u',
    now: () => 0,
    allowDevHosts: false,
  }
  await render(
    <OnboardingProvider deps={deps} kit={kit}>
      <Probe />
    </OnboardingProvider>,
  )
  await screen.findByTestId('signed-in')
  const stale = (patch: Partial<Draft>) => act(() => (first as Update)(patch))
  return { kit, stale }
}

describe('the draft (device sign-in design 5.5)', () => {
  test('an update from an older render still revokes the sign-in the draft holds now', async () => {
    const { kit, stale } = await mount()
    const a = checked(1)
    const b = checked(2)
    await stale({ signIn: a })
    expect(screen.getByTestId('signed-in')).toHaveTextContent('dev-1')
    expect(kit.revoke).not.toHaveBeenCalled()
    // the same update, from the render before `a` arrived, replaces it: `a` is ended on the server
    await stale({ signIn: b })
    expect(screen.getByTestId('signed-in')).toHaveTextContent('dev-2')
    expect(kit.revoke.mock.calls).toEqual([[ENDPOINTS, a.signIn.tokens.refreshToken]])
    // and one that clears the sign-in (another server) ends `b`
    await stale({ server: undefined, signIn: undefined })
    expect(screen.getByTestId('signed-in')).toHaveTextContent('none')
    expect(kit.revoke.mock.calls).toEqual([
      [ENDPOINTS, a.signIn.tokens.refreshToken],
      [ENDPOINTS, b.signIn.tokens.refreshToken],
    ])
  })

  test('the same sign-in again, or a patch without one, revokes nothing', async () => {
    const { kit, stale } = await mount()
    const a = checked(1)
    await stale({ signIn: a })
    await stale({ signIn: { ...a, brokerSession: 'logged_out' } })
    await stale({ tooOldVersion: null })
    expect(screen.getByTestId('signed-in')).toHaveTextContent('dev-1')
    expect(kit.revoke).not.toHaveBeenCalled()
  })
})
