/* eslint-disable security/detect-non-literal-fs-filename -- All paths come from the checkout or a temporary consumer directory. */

import { execFile, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  mkdtemp, readFile, rm, writeFile,
} from 'node:fs/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
// npm supplies the CLI path so the chosen Node version runs every npm subprocess.
// eslint-disable-next-line n/no-process-env
const npm = process.env.npm_execpath;

if (!npm) throw new Error('Run this check with npm run smoke:pack');

const consumer = await mkdtemp(path.join(tmpdir(), `${manifest.name}-pack-`));
const install = ['install', '--ignore-scripts', '--no-audit', '--no-fund'];
const runFile = promisify(execFile);

/**
 * @param {string[]} args
 * @param {string} cwd
 * @returns {Promise<void>}
 */
function run (args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd, stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Command failed (${code ?? signal}): ${args.join(' ')}`));
    });
  });
}

try {
  await run([npm, 'run', 'build'], root);

  const { stdout } = await runFile(process.execPath, [
    npm, 'pack', '--json', '--ignore-scripts', '--pack-destination', consumer,
  ], { cwd: root });
  const [{ filename }] = JSON.parse(stdout);

  await writeFile(path.join(consumer, 'package.json'), JSON.stringify({ 'private': true, type: 'module' }));
  await writeFile(path.join(consumer, 'consumer.mts'), `
import assert from 'node:assert/strict';
import { getMdastOutputter, getOutputStyler } from 'markdown-or-chalk';
import type { AnyStyledOutput } from 'markdown-or-chalk';

const block = { type: 'code', lang: 'js', value: 'const answer = 42;' } as const;

for (const style of ['markdown', 'ansi', 'html', 'text'] as const) {
  const format: AnyStyledOutput = getOutputStyler(style);
  assert.equal(format.type, style);
  const output = getMdastOutputter(style)(block);
  assert.ok(output.includes(block.value), style);
  assert.equal(format.fromMdast(block), output, style);
}

process.env.FORCE_COLOR = '1';
const ansi = getOutputStyler('ansi');
const escape = String.fromCharCode(27);
assert.ok(ansi.dim('outer ' + ansi.bold('inner') + ' tail').includes(escape + '[2m tail'));
delete process.env.FORCE_COLOR;

if (process.argv.includes('--rich')) {
  const rich = getMdastOutputter('ansi-rich')(block);
  assert.ok(rich.includes('answer'));
  assert.notEqual(rich, getMdastOutputter('ansi')(block));
} else {
  assert.throws(() => getOutputStyler('ansi-rich'), /optional peer dependencies/);
}
`);

  await run([npm, ...install, '--omit=optional', '--omit=peer', '--engine-strict', path.join(consumer, filename)], consumer);

  await run([
    path.join(root, 'node_modules/typescript/bin/tsc'),
    '--strict', '--module', 'nodenext', '--typeRoots', path.join(root, 'node_modules/@types'),
    '--types', 'node', 'consumer.mts',
  ], consumer);
  await run(['consumer.mjs'], consumer);

  await run([
    npm, ...install, '--engine-strict',
    ...Object.entries(manifest.peerDependencies).map(([name, range]) => `${name}@${range}`),
  ], consumer);
  await run(['consumer.mjs', '--rich'], consumer);
  process.stdout.write(`Packed consumer passed on Node ${process.versions.node}\n`);
} finally {
  await rm(consumer, { recursive: true, force: true });
}
