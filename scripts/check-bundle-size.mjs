// Fails when the production bundle in dist/ exceeds 15 MB (Req 1.3).
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const LIMIT_BYTES = 15 * 1024 * 1024;
const dir = process.argv[2] ?? 'dist';

function sizeOf(path) {
  const st = statSync(path);
  if (!st.isDirectory()) return st.size;
  return readdirSync(path).reduce((sum, name) => sum + sizeOf(join(path, name)), 0);
}

let total;
try {
  total = sizeOf(dir);
} catch {
  console.error(`Bundle directory "${dir}" not found. Run the build first.`);
  process.exit(1);
}

const mb = (total / 1024 / 1024).toFixed(2);
if (total > LIMIT_BYTES) {
  console.error(`Bundle size ${mb} MB exceeds the 15 MB limit.`);
  process.exit(1);
}
console.log(`Bundle size ${mb} MB is within the 15 MB limit.`);
