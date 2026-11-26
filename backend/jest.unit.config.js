module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/engine/*.test.ts', '**/*.security.test.ts'],
  clearMocks: true,
  restoreMocks: true,
};
