import { describe, expect, it } from 'vitest';
import type { Types } from 'mongoose';
import { AuditLog, Company, Job, SystemSetting, User } from '../src/models';
import { hashPassword, verifyPassword } from '../src/utils/password';

const baseJob = (companyId: Types.ObjectId, overrides: Record<string, unknown> = {}) => ({
  title: 'Test Engineer',
  slug: `test-engineer-${Math.random().toString(36).slice(2, 8)}`,
  company: companyId,
  companyName: 'Acme Test Co',
  jobType: 'full_time',
  workMode: 'onsite',
  experienceLevel: 'entry',
  sector: 'private',
  description: 'A test job description.',
  applyMethod: 'external',
  applyUrl: 'https://example.com/apply',
  ...overrides,
} as const);

describe('soft delete', () => {
  it('hides soft-deleted docs from queries and frees the unique slug', async () => {
    const company = await Company.create({ name: 'Ghost Corp', slug: 'ghost-corp', type: 'private' });
    await company.softDelete();

    expect(await Company.findOne({ slug: 'ghost-corp' })).toBeNull();
    expect(await Company.countDocuments({ slug: 'ghost-corp' })).toBe(0);
    const withDeleted = await Company.findOne({ slug: 'ghost-corp' }).setOptions({ withDeleted: true });
    expect(withDeleted?.isDeleted).toBe(true);
    expect(withDeleted?.deletedAt).toBeInstanceOf(Date);

    // Partial unique index ignores deleted rows → slug can be reused.
    await expect(Company.create({ name: 'Ghost Corp 2', slug: 'ghost-corp', type: 'private' })).resolves.toBeTruthy();
    // ...but two live rows still conflict.
    await expect(Company.create({ name: 'Ghost Corp 3', slug: 'ghost-corp', type: 'private' })).rejects.toThrow(/duplicate key/);
  });

  it('excludes soft-deleted docs from aggregations', async () => {
    const company = await Company.create({ name: 'Agg Corp', slug: 'agg-corp', type: 'startup' });
    await company.softDelete();
    const rows = await Company.aggregate([{ $match: { slug: 'agg-corp' } }]);
    expect(rows).toHaveLength(0);
  });
});

describe('model validation', () => {
  it('requires applyUrl for external and applyEmail for email applications', async () => {
    const company = await Company.create({ name: 'Acme Test Co', slug: 'acme-test-co', type: 'private' });
    await expect(Job.create(baseJob(company._id, { applyUrl: null }))).rejects.toThrow(/applyUrl is required/);
    await expect(
      Job.create(baseJob(company._id, { applyMethod: 'email', applyUrl: null })),
    ).rejects.toThrow(/applyEmail is required/);
    await expect(Job.create(baseJob(company._id, { applyUrl: 'javascript:alert(1)' }))).rejects.toThrow(/http\(s\) URL/);
  });

  it('derives annual salary and sets postedAt on publish', async () => {
    const company = await Company.findOne({ slug: 'acme-test-co' });
    const job = await Job.create(
      baseJob(company!._id, {
        status: 'published',
        salary: { min: 20000, max: 30000, period: 'month', isDisclosed: true },
      }),
    );
    expect(job.salary.annualMin).toBe(240000);
    expect(job.salary.annualMax).toBe(360000);
    expect(job.postedAt).toBeInstanceOf(Date);
  });

  it('rejects inverted ranges', async () => {
    const company = await Company.findOne({ slug: 'acme-test-co' });
    await expect(
      Job.create(baseJob(company!._id, { experience: { min: 5, max: 2 } })),
    ).rejects.toThrow(/experience.max/);
  });

  it('normalises emails and enforces case-insensitive uniqueness', async () => {
    const passwordHash = await hashPassword('correct horse battery');
    const user = await User.create({ name: 'Asha', email: '  Asha@Example.COM ', passwordHash });
    expect(user.email).toBe('asha@example.com');
    await expect(User.create({ name: 'Dup', email: 'asha@example.com', passwordHash })).rejects.toThrow(/duplicate key/);
    // passwordHash is never returned unless explicitly selected.
    const fetched = await User.findById(user._id).lean();
    expect(fetched).not.toHaveProperty('passwordHash');
    const withHash = await User.findById(user._id).select('+passwordHash').lean();
    expect(await verifyPassword('correct horse battery', withHash!.passwordHash!)).toBe(true);
    expect(await verifyPassword('wrong', withHash!.passwordHash!)).toBe(false);
  });

  it('type-checks system setting values', async () => {
    await expect(
      SystemSetting.create({ key: 'test.flag', value: 'yes', valueType: 'boolean' }),
    ).rejects.toThrow(/must be of type boolean/);
    await expect(SystemSetting.create({ key: 'test.flag', value: true, valueType: 'boolean' })).resolves.toBeTruthy();
  });
});

describe('audit log', () => {
  it('is append-only', async () => {
    const entry = await AuditLog.create({
      actor: { kind: 'System' },
      action: 'job.publish',
      resource: { type: 'Job' },
    });
    await expect(AuditLog.updateOne({ _id: entry._id }, { action: 'job.delete' })).rejects.toThrow(/immutable/);
    await expect(AuditLog.deleteOne({ _id: entry._id })).rejects.toThrow(/immutable/);
    entry.action = 'job.delete';
    await expect(entry.save()).rejects.toThrow(/immutable/);
  });
});
