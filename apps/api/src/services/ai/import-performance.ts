import { AiImportSessionModel, AiUsage } from '../../models';

const sampleSize = 1000;

export function latencyPercentiles(values: number[]) {
  const sorted = values.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  const at = (fraction: number) => sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
  return { samples: sorted.length, p50Ms: at(0.5), p95Ms: sorted.length >= 20 ? at(0.95) : null };
}

export async function importPerformance(since: Date) {
  const terminal = { processingEndedAt: { $gte: since } };
  const outcome = { $ifNull: ['$processingStatus', '$status'] };
  const [attempts, sessions, [counts]] = await Promise.all([
    AiUsage.find({ at: { $gte: since }, operation: /^universal_/, attempt: { $gt: 0 } }).sort({ at: -1 }).limit(sampleSize).select('latencyMs').lean(),
    AiImportSessionModel.find({ ...terminal, processingStartedAt: { $exists: true } }).sort({ processingEndedAt: -1 })
      .limit(sampleSize).select('processingStartedAt processingEndedAt').lean(),
    AiImportSessionModel.aggregate<{ total: number; failed: number; partial: number; validationFailures: number; recoveries: number }>([
      { $match: terminal },
      { $group: { _id: null, total: { $sum: 1 },
        failed: { $sum: { $cond: [{ $eq: [outcome, 'failed'] }, 1, 0] } },
        partial: { $sum: { $cond: [{ $eq: [outcome, 'partially_failed'] }, 1, 0] } },
        validationFailures: { $sum: '$validationFailures' }, recoveries: { $sum: '$recoveries' } } },
    ]),
  ]);
  return {
    ...counts,
    providerLatency: latencyPercentiles(attempts.map(({ latencyMs }) => latencyMs)),
    processingLatency: latencyPercentiles(sessions.flatMap(({ processingStartedAt, processingEndedAt }) =>
      processingStartedAt && processingEndedAt ? [processingEndedAt.getTime() - processingStartedAt.getTime()] : [])),
  };
}
