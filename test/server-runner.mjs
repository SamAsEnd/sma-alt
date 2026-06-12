// Boots the built Nitro server and exits *cleanly* on SIGTERM/SIGINT so that,
// when launched with NODE_V8_COVERAGE set, V8 flushes its coverage profile to
// disk before the process dies. Without the explicit exit(0), a default signal
// kill would terminate immediately and write nothing.
process.on('SIGTERM', () => process.exit(0))
process.on('SIGINT', () => process.exit(0))

await import('../.output/server/index.mjs')
