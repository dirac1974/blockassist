const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const config = getDefaultConfig(__dirname);
// core/ is linked TypeScript source.
config.watchFolders = [path.resolve(__dirname, '../core')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules'), path.resolve(__dirname, '../core/node_modules')];
module.exports = config;
