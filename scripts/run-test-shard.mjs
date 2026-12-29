#!/usr/bin/env node
/**
 * Deterministic test sharding for CI.
 *
 * The full suite (230+ files under src/server/__tests__) runs
 * serially in one process locally because suites share the on-disk
 * store fixture. In CI each shard gets its own runner and its own
 * disk, so files can be split across runners while staying serial
 * inside a shard. Assignment is round-robin over the sorted file
 * list, so every file lands in exactly one shard and the split is
 * stable between runs (a failure names its shard, and re-running
 * that shard reproduces it).
 *
 * Usage:
 *   node scripts/run-test-shard.mjs --shard 1 --total 4 [--list]
 *   npm run test:shard -- --shard 1 --total 4
 *
 * --list prints the shard manifest and exits 0 without running.
 * Exit code is the test runner's exit code; a shard with no files
 * is an error (exit 2), never a silent green.
 */
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testDir = path.join(root, 'src', 'server', '__tests__');

function parseArgs(argv) {
  const args = { shard: 1, total: 1, list: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--list') args.list = true;
    else if (arg === '--shard') args.shard = Number(argv[++i]);
    else if (arg === '--total') args.total = Number(argv[++i]);
    else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  if (
    !Number.isInteger(args.shard) ||
    !Number.isInteger(args.total) ||
    args.total < 1 ||
    args.shard < 1 ||
    args.shard > args.total
  ) {
    console.error(
      `Invalid shard ${args.shard}/${args.total}: need 1 <= shard <= total.`
    );
    process.exit(2);
  }
  return args;
}

const { shard, total, list } = parseArgs(process.argv.slice(2));

const all = readdirSync(testDir)
  .filter((name) => name.endsWith('.test.ts'))
  .sort();
const mine = all.filter((_, index) => index % total === shard - 1);

console.log(
  `[test-shard] shard ${shard}/${total}: ${mine.length} of ${all.length} test files`
);
for (const name of mine) console.log(`[test-shard]   ${name}`);

if (mine.length === 0) {
  console.error('[test-shard] ERROR: shard is empty; refusing to pass.');
  process.exit(2);
}
if (list) process.exit(0);

const files = mine.map((name) =>
  path.join('src', 'server', '__tests__', name)
);
const result = spawnSync(
  'npx',
  [
    'tsx',
    '--test',
    '--test-concurrency=1',
    '--test-timeout=30000',
    ...files,
  ],
  { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' }
);
process.exit(result.status ?? 1);
