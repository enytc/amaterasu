import type { Config } from 'jest';

const baseConfig: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  clearMocks: true,
  restoreMocks: true,
  transform: {
    '^.+\\.[tj]sx?$': [
      'ts-jest',
      {
        useESM: true,
      },
    ],
  },
  moduleNameMapper: {
    '^@config/(.*)$': '<rootDir>/config/$1',
    '^@gateways/(.*)$': '<rootDir>/gateways/$1',
    '^@domains/(.*)$': '<rootDir>/domains/$1',
    '^@shared/(.*)$': '<rootDir>/shared/$1',
    '^@framework/(.*)$': '<rootDir>/framework/$1',
    '^@/(.*)$': '<rootDir>/$1',
  },
  transformIgnorePatterns: ['/node_modules/(?!(jose)/)'],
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
    '!**/index.ts', // Usually just exports
  ],
  ...(process.env.ENFORCE_COVERAGE === 'true'
    ? {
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

const config: Config = {
  ...baseConfig,
  projects: [
    {
      displayName: 'unit',
      ...baseConfig,
      testMatch: ['<rootDir>/**/*.test.ts'],
      testPathIgnorePatterns: ['\\.e2e\\.test\\.ts$', '/node_modules/'],
    },
    {
      displayName: 'e2e',
      ...baseConfig,
      testMatch: ['<rootDir>/**/*.e2e.test.ts'],
      testPathIgnorePatterns: ['/node_modules/'],
      setupFilesAfterEnv: ['<rootDir>/tests/setup-e2e.ts'], // Specialized setup for DB/Infra
    },
  ],
};

export default config;
