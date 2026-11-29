import type { Request, Response } from 'express';
import { validatedQuery } from '../middleware/validate';
import { searchSuggestionService } from '../services/search-suggestion.service';
import { sendSuccess } from '../utils/api-response';
import { searchSuggestionQuerySchema } from '../validators/catalog.validators';

export const searchController = {
  async suggestions(_req: Request, res: Response) {
    const { q } = validatedQuery(res, searchSuggestionQuerySchema);
    res.setHeader('Cache-Control', 'public, max-age=60');
    sendSuccess(res, await searchSuggestionService.suggest(q));
  },
};
