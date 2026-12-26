// Set before worker processes fork, not in setupFiles: by the time setupFiles
// runs inside a worker, V8/ICU has already cached the OS default timezone for
// Date/Intl, and reassigning process.env.TZ there no longer takes effect.
// `npm run test:tz` overrides it via JEST_TZ to rerun the zone-sensitive suites.
process.env.TZ = process.env.JEST_TZ || 'UTC'

module.exports = {
  preset: 'jest-expo',
  // Default is cores-1 (9 here), about 1 GB each: one full run fills a 16 GB Mac. CI keeps the default.
  ...(process.env.CI ? {} : { maxWorkers: 2 }),
  setupFiles: ['./jest.setup.js'],
  setupFilesAfterEnv: ['./jest.setupAfterEnv.js'],
  // The screen-level suites render whole screens and take 1-3s alone. Under a
  // full parallel run they compete for CPU and random ones crossed the 5s default.
  testTimeout: 20000,
  // Agent worktrees under .claude/ and .worktrees/ carry their own __mocks__ copies; left visible,
  // Jest picks one of the duplicates at random and a stale mock breaks suites here.
  modulePathIgnorePatterns: ['<rootDir>/.claude/', '<rootDir>/.worktrees/'],
  moduleNameMapper: {
    // Before the '@/' alias — first match wins, and a .lottie is a zip Jest can't parse.
    '\\.lottie$': '<rootDir>/__mocks__/fileMock.js',
    '^@/(.*)$': '<rootDir>/$1',
    // Per-icon deep imports point at TS source; send Jest to the prebuilt CJS instead.
    '^phosphor-react-native/src/icons/(.*)$': '<rootDir>/node_modules/phosphor-react-native/lib/commonjs/icons/$1.js',
  },
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.test.{ts,tsx}'],
}
