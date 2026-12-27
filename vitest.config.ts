import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __VERSION__: JSON.stringify('test') },
  resolve: { alias: { '@': resolve(__dirname, 'src') } },
  test: { environment: 'jsdom', include: ['tests/unit/**/*.test.ts'] },
});
