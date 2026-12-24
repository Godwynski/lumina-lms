import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  // Run by hand; see the top of each file.
  entry: ['scripts/*.ts'],
  ignoreExportsUsedInFile: true,
  ignore: [
    // Canonical Supabase database schema types
    'types/database.ts',
  ],
};

export default config;
