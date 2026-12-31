#!/usr/bin/env node
/**
 * Repair sessions poisoned by the old dashboard wakeup message bug.
 * Run after fully quitting DSH. Node.js 24+ is required for built-in zstd.
 */
import path from 'node:path'
import process from 'node:process'
import { defaultSessionsRoot, findSessionLogs, repairSessionFile, zstdSupported } from '../lib/session-repair.mjs'

function usage() {
  console.log([
    'Usage:',
    '  node scripts/repair-poisoned-session.mjs --file <session.v4.jsonl.zstd> [--dry-run]',
    '  node scripts/repair-poisoned-session.mjs --all [--root <sessions-dir>] [--dry-run]',
    '',
    'Fully quit DSH before writing. The default --all root is',
    `  ${defaultSessionsRoot()}`,
    'Only malformed user/message and agent/inbox/spliced entries are changed; other lines are preserved.',
  ].join('\n'))
}

const args = process.argv.slice(2)
if (!args.length || args.includes('--help') || args.includes('-h')) { usage(); process.exit(args.length ? 0 : 2) }
if (!zstdSupported()) {
  console.error('This script needs Node.js 24+ (built-in zstd). Use the Node runtime shipped with DSH.')
  process.exit(2)
}
let file = ''
let all = false
let dryRun = false
let root = ''
for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--all') all = true
  else if (arg === '--dry-run') dryRun = true
  else if (arg === '--file') file = args[++i] || ''
  else if (arg === '--root') root = args[++i] || ''
  else if (!arg.startsWith('-') && !file) file = arg
  else { console.error(`Unknown argument: ${arg}`); usage(); process.exit(2) }
}
if ((file && all) || (!file && !all)) { console.error('Choose exactly one of --file or --all.'); process.exit(2) }
if (file && !file.toLowerCase().endsWith('.jsonl') && !file.toLowerCase().endsWith('.jsonl.zstd')) {
  console.error('The file must be a session .jsonl or .jsonl.zstd log.'); process.exit(2)
}
const files = file ? [path.resolve(file)] : findSessionLogs(root || defaultSessionsRoot())
if (!files.length) { console.error('No session log files found.'); process.exit(1) }
let scanned = 0
let changedFiles = 0
let repairedEvents = 0
let repairedMessages = 0
let failures = 0
for (const log of files) {
  scanned++
  try {
    const result = repairSessionFile(log, { dryRun })
    if (!result.repairedMessages) continue
    changedFiles++
    repairedEvents += result.repairedEvents
    repairedMessages += result.repairedMessages
    console.log(`${dryRun ? '[dry-run] ' : ''}Repaired ${result.repairedMessages} message(s) in ${result.repairedEvents} event(s): ${log}`)
    if (result.backup) console.log(`  backup: ${result.backup}`)
  } catch (error) {
    failures++
    console.error(`Repair failed for ${log}: ${error.message}`)
  }
}
console.log(`Scanned ${scanned} session log(s); repaired ${repairedEvents} event(s), ${repairedMessages} malformed message(s) in ${changedFiles} file(s).${dryRun ? ' Dry run: nothing written.' : ''}`)
if (failures) process.exitCode = 1
