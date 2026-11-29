/**
 * The secure store's surface (Keychain this-device-only, Android Keystore); the expo-secure-store
 * binding lives in bindings.ts. Its own module (device-only design 9.1), so the device sign-in's
 * token store and onboarding import it without the API key's store, which the design removes.
 */
export interface SecureKV {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  del(key: string): Promise<void>
}
