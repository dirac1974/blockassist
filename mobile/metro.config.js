// The SDK is a file: dependency (../sdk). Metro must watch it, and packages the SDK and the app
// share (@solana/web3.js above all) must resolve to the app's copy so there is one PublicKey /
// Transaction class in the bundle. Anything the app does not have falls back to sdk/node_modules.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const sdkRoot = path.resolve(projectRoot, '../sdk');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [...(config.watchFolders ?? []), sdkRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules'), path.resolve(sdkRoot, 'node_modules')];

const appOrigin = path.join(projectRoot, 'package.json');
const isBare = (name) => !name.startsWith('.') && !path.isAbsolute(name);
// Always the app's copy. npm leaves a stray peer copy at react-native/node_modules/react-native
// (via @react-native/virtualized-lists' `react-native: *` peer) that hierarchical lookup would find.
const SINGLETONS = ['react', 'react-native', '@solana/web3.js'];
const isSingleton = (name) => SINGLETONS.some((p) => name === p || name.startsWith(`${p}/`));

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (isBare(moduleName) && (isSingleton(moduleName) || context.originModulePath.startsWith(sdkRoot + path.sep))) {
    try {
      return context.resolveRequest({ ...context, originModulePath: appOrigin }, moduleName, platform);
    } catch {
      // not installed in the app: resolve from the SDK's own node_modules below
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
