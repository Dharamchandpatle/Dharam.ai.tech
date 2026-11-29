import type { Request, Response } from 'express';
import { healthService } from '../services/health.service';
import { sendSuccess } from '../utils/api-response';

export const healthController = {
  live(_req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, healthService.liveness());
  },

  async ready(_req: Request, res: Response) {
    const report = await healthService.readiness();
    res.setHeader('Cache-Control', 'no-store');
    // 503 lets Render / load balancers pull an instance whose DB link is broken.
    sendSuccess(res, report, report.status === 'ok' ? 200 : 503);
  },
};
