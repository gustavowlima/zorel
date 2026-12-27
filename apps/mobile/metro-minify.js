// Mermaid's ELK layout engine comes already minified, and Metro's minifier takes many minutes on it: it goes in as it is.
const from = (name, parent) => require.resolve(name, { paths: [parent] })
const minify = require(from("metro-minify-terser", from("@expo/metro-config", require.resolve("expo/package.json"))))

module.exports = (options) => (options.filename.includes("elkjs/lib/") ? { code: options.code } : (minify.default ?? minify)(options))
