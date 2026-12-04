import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

let commit = process.env['GITHUB_SHA']?.slice(0, 7) ?? '';
if (!commit) {
  try {
    commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    commit = 'unknown';
  }
}

const builtAt = new Date().toISOString();
const content = `export const BUILD_INFO = {\n  commit: '${commit}',\n  builtAt: '${builtAt}',\n};\n`;
writeFileSync(resolve(process.cwd(), 'src/environments/build-info.ts'), content, 'utf8');
console.log(`Stamped build-info.ts: commit=${commit} builtAt=${builtAt}`);
