import { Router } from 'express';
import { articleController } from '../controllers/article.controller';
import { requirePermission } from '../middleware/authenticate';
import { searchRateLimiter } from '../middleware/rate-limit';
import { validate } from '../middleware/validate';
import { articleIdParams, articleListQuerySchema, articleRevisionParams, articleSlugParams } from '@jobsetu/shared';

/** Public article routes: published content only. */
export const publicArticleRouter = Router();
publicArticleRouter.get('/', validate({ query: articleListQuerySchema }), articleController.list);
publicArticleRouter.get('/:slug', validate({ params: articleSlugParams }), articleController.detail);
publicArticleRouter.post('/:slug/open', searchRateLimiter, validate({ params: articleSlugParams }), articleController.recordOpen);

/** Staff article routes, mounted under /admin. Each method needs its own article permission. */
export const adminArticleRouter = Router();
adminArticleRouter.get('/', requirePermission('article:read'), articleController.adminList);
adminArticleRouter.post('/', requirePermission('article:create'), articleController.adminCreate);
adminArticleRouter.get('/:id', requirePermission('article:read'), validate({ params: articleIdParams }), articleController.adminGet);
adminArticleRouter.patch('/:id', requirePermission('article:update'), validate({ params: articleIdParams }), articleController.adminUpdate);
adminArticleRouter.post('/:id/revisions/:revision/restore', requirePermission('article:update'), validate({ params: articleRevisionParams }), articleController.adminRestoreRevision);
adminArticleRouter.delete('/:id', requirePermission('article:delete'), validate({ params: articleIdParams }), articleController.adminDelete);
