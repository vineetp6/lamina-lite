import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Req 1.6: the Quick Pen Solver must not depend on the DOM, Canvas or React.
const domGlobals = [
  'window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage',
  'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle',
  'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'Element', 'Node', 'Event',
  'CanvasRenderingContext2D', 'OffscreenCanvas', 'ImageData', 'ImageBitmap', 'Path2D',
  'createImageBitmap', 'Image',
];

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'src-tauri/target', 'src-tauri/gen', 'release-artifacts', 'staging'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    files: ['src/solver/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['react', 'react/*', 'react-dom', 'react-dom/*'], message: 'src/solver must not import React (Req 1.6).' },
          { group: ['**/ui', '**/ui/*', '**/render', '**/render/*', '**/tools', '**/tools/*'], message: 'src/solver must not import DOM/Canvas-dependent modules (Req 1.6).' },
        ],
      }],
      'no-restricted-globals': ['error', ...domGlobals.map((name) => ({
        name,
        message: 'src/solver must not use DOM or Canvas APIs (Req 1.6).',
      }))],
      'no-restricted-properties': ['error',
        { object: 'globalThis', property: 'document', message: 'No DOM in src/solver.' },
        { object: 'globalThis', property: 'window', message: 'No DOM in src/solver.' },
      ],
    },
  },
);
