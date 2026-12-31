export default {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests/unit'],
  transform: {
    '\\.tsx?$': ['@swc/jest', { jsc: { target: 'es2022', parser: { syntax: 'typescript', tsx: true } } }],
  },
  collectCoverageFrom: ['src/core/**/*.ts', 'src/state/**/*.ts'],
};
