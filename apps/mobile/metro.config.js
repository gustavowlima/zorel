// Expo's own bundler settings, with two changes.
const { getDefaultConfig } = require("expo/metro-config")

// The web page of an Expo DOM component goes in one file: split, its parts are renamed on export and stop finding each other ("Asset not found").
process.env.EXPO_NO_BUNDLE_SPLITTING = "1"

const config = getDefaultConfig(__dirname)
config.transformer.minifierPath = require.resolve("./metro-minify.js")
module.exports = config
