const { getDefaultConfig } = require('expo/metro-config');
const fs = require('node:fs');
const path = require('node:path');

const config = getDefaultConfig(__dirname);
// core/ is linked TypeScript source. realpath: Metro compares path case, Windows does not.
const core = fs.realpathSync.native(path.resolve(__dirname, '../core'));
config.watchFolders = [core];
config.resolver.extraNodeModules = { '@blockassist/core': core };
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules'), path.join(core, 'node_modules')];
module.exports = config;
