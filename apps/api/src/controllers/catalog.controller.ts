import type { Request, Response } from 'express';
import { alertService } from '../services/alert.service';
import { catalogService } from '../services/catalog.service';
import { sendSuccess } from '../utils/api-response';

const cache = (res: Response, seconds: number) =>
  res.setHeader('Cache-Control', `public, max-age=${seconds}, stale-while-revalidate=${seconds * 2}`);

export const catalogController = {
  async categories(_req: Request, res: Response) {
    cache(res, 300);
    sendSuccess(res, await catalogService.categories());
  },

  async locations(_req: Request, res: Response) {
    cache(res, 300);
    sendSuccess(res, await catalogService.locations());
  },

  async skills(_req: Request, res: Response) {
    cache(res, 600);
    sendSuccess(res, await catalogService.skills());
  },

  async unsubscribeAlert(req: Request, res: Response) {
    sendSuccess(res, await alertService.unsubscribe((req.body as { token: string }).token));
  },

  async stats(_req: Request, res: Response) {
    cache(res, 120);
    sendSuccess(res, await catalogService.stats());
  },
};
