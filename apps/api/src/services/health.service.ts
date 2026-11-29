import type { HealthReport } from '@jobsetu/shared';
import { env } from '../config/env';
import { isDatabaseConnected, pingDatabase } from '../config/database';

const VERSION = process.env.npm_package_version ?? '0.1.0';

export const healthService = {
  /** Liveness: the process is up and serving. Never touches dependencies. */
  liveness() {
    return {
      status: 'ok' as const,
      service: env.SERVICE_NAME,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  },

  /** Readiness: can we actually serve traffic? Checks MongoDB round-trip. */
  async readiness(): Promise<HealthReport> {
    const checks: HealthReport['checks'] = {};

    if (!isDatabaseConnected()) {
      checks.database = { status: 'down', message: 'Not connected' };
    } else {
      try {
        checks.database = { status: 'up', latencyMs: await pingDatabase() };
      } catch (err) {
        checks.database = { status: 'down', message: (err as Error).message };
      }
    }

    // Cloudinary / Redis / email checks are added here as each integration is implemented.

    return {
      status: checks.database.status === 'up' ? 'ok' : 'down',
      service: env.SERVICE_NAME,
      version: VERSION,
      environment: env.NODE_ENV,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      checks,
    };
  },
};
