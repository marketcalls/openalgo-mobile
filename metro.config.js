// Metro resolves the pinned web frontend for the tool DOM pages (design 7.7): `@/x` is
// openalgo/frontend/src/x (the frontend's own alias) and `~/x` is the app's src/x. Frontend files
// find their packages in the app's node_modules, since ./openalgo has none.
const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')
const { frontendDirOk } = require('./scripts/openalgo-src.mjs')

const root = __dirname
const frontendSrc = path.join(root, 'openalgo', 'frontend', 'src')
const appSrc = path.join(root, 'src')

const frontend = frontendDirOk(root)
if (!frontend.ok) {
  throw new Error(
    `openalgo/ is missing or not at openalgo.ref: run npm run sync-openalgo -- --extract (${frontend.reason})`,
  )
}

const config = getDefaultConfig(root)

config.watchFolders = [...(config.watchFolders ?? []), frontendSrc]
config.resolver.nodeModulesPaths = [path.join(root, 'node_modules')]

// Two frontend modules Strategy Builder reaches that a DOM page cannot bundle (plan F preflight
// conflict 2): the trader's own JS indicators load by a computed import(), and OpenScript needs
// openalgo-script, which the app does not install. Design 7.9 leaves both out; each resolves to a
// stub with the same exports (jest.config.js maps the same two).
const FRONTEND_STUBS = {
  '@/lib/trading/customIndicators': path.join(
    appSrc,
    'dom',
    'tools',
    'stubs',
    'customIndicators.ts',
  ),
  '@/lib/trading/openscriptFiles': path.join(appSrc, 'dom', 'tools', 'stubs', 'openscriptFiles.ts'),
}

const upstream = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = upstream ?? context.resolveRequest
  if (Object.hasOwn(FRONTEND_STUBS, moduleName)) {
    return resolve(context, FRONTEND_STUBS[moduleName], platform)
  }
  if (moduleName.startsWith('@/')) {
    return resolve(context, path.join(frontendSrc, moduleName.slice(2)), platform)
  }
  if (moduleName.startsWith('~/')) {
    return resolve(context, path.join(appSrc, moduleName.slice(2)), platform)
  }
  return resolve(context, moduleName, platform)
}

module.exports = config
