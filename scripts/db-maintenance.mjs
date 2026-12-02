#!/usr/bin/env node
/**
 * Database backup and restore with MongoDB's own tools (mongodump / mongorestore).
 *
 *   npm run db:backup                         archive to ./backups/<timestamp>.archive.gz
 *   npm run db:backup -- --dry-run            print what would run, with credentials hidden
 *   npm run db:restore -- ./backups/x.archive.gz --confirm
 *
 * Reads MONGODB_URI (never printed in full). Refuses to run without it. Restores are destructive, so they require
 * --confirm, and they refuse a target database whose name is not the one named by MONGODB_DB (defaults to jobsetu).
 * Runs the tool directly with argument arrays, never through a shell.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, existsSync, statSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const [command, ...rest] = args;
const flag = (name) => args.includes(name);
const dryRun = flag('--dry-run');

function fail(message, code = 1) {
  console.error(`✖ ${message}`);
  process.exit(code);
}

/** "mongodb+srv://user:secret@host/db" → "mongodb+srv://user:***@host/db". Used for every printed line. */
export function redact(text) {
  return String(text).replace(/(mongodb(?:\+srv)?:\/\/[^:/@\s]+:)[^@\s]+@/g, '$1***@');
}

function requireUri() {
  const uri = process.env.MONGODB_URI;
  if (!uri) fail('MONGODB_URI is not set. Put the connection string in the environment, not on the command line.');
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) fail('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  return uri;
}

function run(tool, toolArgs) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(tool, toolArgs, { stdio: 'inherit', shell: false });
    child.on('error', (err) => {
      if (err.code === 'ENOENT') {
        reject(new Error(`${tool} is not installed or not on PATH. Install the MongoDB Database Tools, then retry.`));
      } else {
        reject(err);
      }
    });
    child.on('exit', (code) => (code === 0 ? resolvePromise() : reject(new Error(`${tool} exited with code ${code}`))));
  });
}

async function backup() {
  const uri = requireUri();
  const dir = resolve(process.env.BACKUP_DIR ?? 'backups');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `jobsetu-${stamp}.archive.gz`);
  const toolArgs = ['--uri', uri, `--archive=${file}`, '--gzip'];
  console.log(`mongodump → ${redact(file)}`);
  if (dryRun) {
    console.log(`would run: mongodump ${redact(toolArgs.join(' '))}`);
    return;
  }
  mkdirSync(dir, { recursive: true });
  const partial = join(dir, `.${randomUUID()}.archive.gz.partial`);
  try {
    await run('mongodump', ['--uri', uri, `--archive=${partial}`, '--gzip']);
    const size = statSync(partial).size;
    if (size === 0) throw new Error('The backup file is empty. Treat this backup as failed.');
    renameSync(partial, file);
    console.log(`✔ backup written (${(size / 1024).toFixed(1)} KiB). Keep a copy outside this machine.`);
  } finally {
    rmSync(partial, { force: true });
  }
}

async function restore() {
  const uri = requireUri();
  const file = rest.find((a) => !a.startsWith('--'));
  if (!file) fail('Give the archive to restore, for example: npm run db:restore -- ./backups/file.archive.gz --confirm');
  const path = resolve(file);
  if (!existsSync(path)) fail(`No such file: ${path}`);
  const target = process.env.MONGODB_DB ?? 'jobsetu';
  const dbInUri = new URL(uri.replace(/^mongodb(\+srv)?/, 'http$1')).pathname.replace(/^\//, '').split('?')[0];
  if (dbInUri && dbInUri !== target) fail(`The URI points at "${dbInUri}" but MONGODB_DB is "${target}". Refusing to restore.`);
  if (!flag('--confirm') && !dryRun) {
    fail(`Restoring replaces data in "${target}". Re-run with --confirm after checking the target. Use --dry-run to preview.`);
  }
  const toolArgs = ['--uri', uri, `--archive=${path}`, '--gzip', '--drop'];
  console.log(`mongorestore ← ${redact(path)} into ${target}`);
  if (dryRun) {
    console.log(`would run: mongorestore ${redact(toolArgs.join(' '))}`);
    return;
  }
  await run('mongorestore', toolArgs);
  console.log('✔ restore finished. Run `npm run health` and `npm run db:indexes` before opening the site.');
}

const commands = { backup, restore };
if (!command || !commands[command]) {
  console.log('Usage: db-maintenance.mjs <backup|restore> [file] [--dry-run] [--confirm]');
  process.exit(command ? 1 : 0);
}
commands[command]().catch((err) => fail(redact(err.message)));
