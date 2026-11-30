#!/usr/bin/env node
/**
 * Offline transcript compaction: remove token deltas that a later final
 * assistant.message already supersedes, while keeping interrupted-turn deltas.
 *
 * Safe by default: --dry-run is the default. --apply creates a backup under
 * data/transcripts-archive/ before atomically replacing the file.
 *
 * Stop the claude-web service before applying; a running session may append
 * while the file is being rewritten.
 *
 * Run after `npm run build` (imports dist/server/transcriptCompaction.js):
 *   node scripts/compact-transcripts.mjs
 *   node scripts/compact-transcripts.mjs --apply --min-mb 5
 */
import fs from 'node:fs';
import path from 'node:path';
import { compactTranscriptText } from '../dist/server/transcriptCompaction.js';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const valueAfter = (flag, fallback) => {
  const index = args.indexOf(flag);
  if (index < 0) return fallback;
  return args[index + 1] ?? fallback;
};
const minMb = Number(valueAfter('--min-mb', '1'));
const session = valueAfter('--session', '');
const dataDir = path.resolve(valueAfter('--data-dir', process.env.DATA_DIR || 'data'));
const transcriptDir = path.join(dataDir, 'transcripts');
const backupDir = path.join(dataDir, 'transcripts-archive');
const minBytes = Number.isFinite(minMb) && minMb > 0 ? minMb * 1024 * 1024 : 0;

function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

if (!fs.existsSync(transcriptDir)) {
  console.error(`transcript directory not found: ${transcriptDir}`);
  process.exit(1);
}

const files = fs
  .readdirSync(transcriptDir)
  .filter((name) => name.endsWith('.jsonl'))
  .filter((name) => !session || name === `${session}.jsonl`)
  .map((name) => path.join(transcriptDir, name))
  .filter((file) => fs.statSync(file).size >= minBytes)
  .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);

if (files.length === 0) {
  console.log('no transcripts matched');
  process.exit(0);
}

let beforeTotal = 0;
let afterTotal = 0;
let droppedTotal = 0;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

for (const file of files) {
  const raw = fs.readFileSync(file, 'utf8');
  const { text, summary } = compactTranscriptText(raw);
  beforeTotal += summary.beforeBytes;
  afterTotal += summary.afterBytes;
  droppedTotal += summary.droppedDeltas;
  console.log(
    [
      path.basename(file),
      `${mb(summary.beforeBytes)} -> ${mb(summary.afterBytes)}`,
      `dropped=${summary.droppedDeltas}`,
      `keptDeltas=${summary.keptDeltas}`,
      `invalid=${summary.invalidLines}`,
    ].join('  '),
  );

  if (apply && summary.droppedDeltas > 0) {
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    const backup = path.join(backupDir, `${path.basename(file, '.jsonl')}-${stamp}.jsonl`);
    fs.copyFileSync(file, backup);
    fs.chmodSync(backup, 0o600);
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    const fd = fs.openSync(tmp, 'r+');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
    console.log(`  backup: ${backup}`);
  }
}

console.log(`\n${apply ? 'applied' : 'dry-run'}: ${files.length} file(s)`);
console.log(`total: ${mb(beforeTotal)} -> ${mb(afterTotal)}  droppedDeltas=${droppedTotal}`);
if (!apply && droppedTotal > 0) {
  console.log('re-run with --apply (stop the service first) to rewrite with backups.');
}
