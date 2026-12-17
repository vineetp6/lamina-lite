import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Fixed port so the Tauri devUrl (http://localhost:5173) always matches.
  server: { port: 5173, strictPort: true },
  // Tauri's Rust side is rebuilt by its own watcher.
  clearScreen: false,
  build: { target: 'es2022', sourcemap: false },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
  },
});
