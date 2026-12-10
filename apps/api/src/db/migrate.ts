/**
 * Versioned data migrations. Each step runs once, is idempotent, and is recorded in `migrations`.
 *   npm run db:migrate              apply pending steps
 *   npm run db:migrate -- --dry-run count what would change, change nothing
 */
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import { JobSubmission } from '../models';

interface Step {
  id: string;
  description: string;
  run(dryRun: boolean): Promise<number>;
}

/** Submissions used to be "pending"; the review queue now calls the same state "submitted". */
const STEPS: Step[] = [
  {
    id: '001-submission-status-pending-to-submitted',
    description: 'Rename submission status "pending" to "submitted"',
    async run(dryRun) {
      // Soft-deleted records are included: a deleted old submission still holds a status the code no longer knows.
      const filter = { status: 'pending' as const };
      if (dryRun) return JobSubmission.countDocuments(filter).setOptions({ withDeleted: true });
      const res = await JobSubmission.updateMany(filter, { $set: { status: 'submitted' } }).setOptions({ withDeleted: true });
      return res.modifiedCount;
    },
  },
];

const MigrationLog = mongoose.model(
  'MigrationLog',
  new mongoose.Schema({ _id: String, description: String, appliedAt: Date, changed: Number }, { collection: 'migrations', versionKey: false }),
);

/** Runs every step that has not been applied yet. Returns what each step changed (or would change, in a dry run). */
export async function runMigrations(dryRun = false): Promise<{ id: string; changed: number; skipped: boolean }[]> {
  const results: { id: string; changed: number; skipped: boolean }[] = [];
  for (const step of STEPS) {
    const done = await MigrationLog.findById(step.id).lean();
    if (done) {
      results.push({ id: step.id, changed: 0, skipped: true });
      continue;
    }
    const changed = await step.run(dryRun);
    if (!dryRun) await MigrationLog.create({ _id: step.id, description: step.description, appliedAt: new Date(), changed });
    results.push({ id: step.id, changed, skipped: false });
    logger.info({ migration: step.id, changed, dryRun }, dryRun ? 'Dry run' : 'Applied');
  }
  return results;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  await connectDatabase();
  try {
    await runMigrations(dryRun);
  } finally {
    await disconnectDatabase();
  }
}

// Only the command line runs the migrations. Importing this module (in tests) must not connect to a database.
if (process.argv[1]?.replace(/\\/g, '/').endsWith('/db/migrate.ts')) {
  main().catch((err: unknown) => {
    logger.fatal({ err }, 'Migration failed');
    process.exitCode = 1;
  });
}
