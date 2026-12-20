import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const require = createRequire(import.meta.url);
const configEntry = require.resolve('eslint-config-next');
let packageJsonPath;
try {
  packageJsonPath = require.resolve('eslint-config-next/package.json');
} catch {
  // eslint-config-next 16 exports its flat configs but not package.json.
  const packageRoot = path.dirname(path.dirname(configEntry));
  packageJsonPath = path.join(packageRoot, 'package.json');
}
if (!existsSync(packageJsonPath)) {
  throw new Error(`Could not locate eslint-config-next package metadata from ${configEntry}`);
}
const { version } = JSON.parse(readFileSync(packageJsonPath, 'utf8'));

const nextConfig =
  Number.parseInt(version, 10) >= 16
    ? [
        ...(await import('eslint-config-next/core-web-vitals')).default,
        ...(await import('eslint-config-next/typescript')).default,
      ]
    : new FlatCompat({ baseDirectory: path.dirname(fileURLToPath(import.meta.url)) }).extends(
        'next/core-web-vitals',
        'next/typescript',
      );

export default [
  ...nextConfig,
  {
    name: 'kerifem/custom-rules',
    rules: {
      '@next/next/no-img-element': 'error',
      'jsx-a11y/alt-text': 'error',
      '@next/next/no-page-custom-font': 'off',
      // These React Compiler rules are new in eslint-config-next 16; keep the existing
      // hooks and render-time patterns stable while retaining the Next.js accessibility rules.
      'react-hooks/immutability': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
  },
];
