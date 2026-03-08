import type { Config } from 'jest'; // WHY: Explicit typing for the Jest configuration tree.

/**
 * baseConfig
 *
 * Shared testing parameters for all test suites.
 *
 * HOW IT WORKS:
 * 1. Uses 'ts-jest' and 'moduleNameMapper' to allow testing against the TypeScript source with @ aliases.
 * 2. Enforces ESM treatment for specific modern libraries (like 'jose').
 * 3. Collects coverage from core business directories while excluding non-logic files.
 *
 * WHY: Maintains consistency between unit and e2e tests regarding environment and path resolution.
 */
const baseConfig: Config = {
  preset: 'ts-jest', // WHY: Native support for TypeScript testing without pre-compilation.
  testEnvironment: 'node',
  clearMocks: true, // WHY: Prevents state leakage between individual test cases.
  restoreMocks: true,
  transform: {
    '^.+\\.[tj]sx?$': [
      'ts-jest',
      {
        useESM: true, // WHY: Aligns tests with the modern Node.js 22 runtime.
      },
    ],
  },
  moduleNameMapper: {
    // WHY: Anchors @-prefixed imports to their respective directory to match the production build path resolution.
    '^@config/(.*)$': '<rootDir>/config/$1',
    '^@gateways/(.*)$': '<rootDir>/gateways/$1',
    '^@domains/(.*)$': '<rootDir>/domains/$1',
    '^@shared/(.*)$': '<rootDir>/shared/$1',
    '^@framework/(.*)$': '<rootDir>/framework/$1',
    '^@/(.*)$': '<rootDir>/$1',
  },
  transformIgnorePatterns: ['/node_modules/(?!(jose)/)'], // WHY: Fixes ESM transformation issues with the 'jose' library.
  extensionsToTreatAsEsm: ['.ts'],
  moduleFileExtensions: ['ts', 'js', 'json', 'node'],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'json-summary'],
  collectCoverageFrom: [
    'domains/**/*.ts',
    'framework/**/*.ts',
    'shared/**/*.ts',
    'gateways/**/*.ts',
    '!**/*.d.ts',
    '!**/node_modules/**',
    '!**/index.ts', // Usually just exports or entrypoints
  ],
  ...(process.env.ENFORCE_COVERAGE === 'true'
    ? {
        // WHY: Enforces a strict quality gate in CI/CD environments.
        coverageThreshold: {
          global: {
            branches: 80,
            functions: 80,
            lines: 80,
            statements: 80,
          },
        },
      }
    : {}),
};

/**
 * config
 *
 * Multi-project configuration to separate logic tests from infrastructure tests.
 *
 * WHY: Different types of tests have different performance characteristics and requirements (e.g., E2E needs a real DB).
 */
const config: Config = {
  ...baseConfig,
  projects: [
    {
      displayName: 'unit', // WHY: Fast, logic-only tests.
      ...baseConfig,
      testMatch: ['<rootDir>/**/*.test.ts'],
      testPathIgnorePatterns: ['\\.e2e\\.test\\.ts$', '/node_modules/'],
    },
    {
      displayName: 'e2e', // WHY: Slow, infrastructure-heavy tests that verify system integration.
      ...baseConfig,
      testMatch: ['<rootDir>/**/*.e2e.test.ts'],
      testPathIgnorePatterns: ['/node_modules/'],
      setupFilesAfterEnv: ['<rootDir>/tests/setup-e2e.ts'], // WHY: Injects specialized setup for DB migrations and infra readiness.
    },
  ],
};

export default config;
