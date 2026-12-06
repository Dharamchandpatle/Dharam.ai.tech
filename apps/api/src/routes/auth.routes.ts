import { Router } from 'express';
import {
  changePasswordSchema,
  employerRegisterSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  tokenSchema,
  updateProfileSchema,
} from '@jobsetu/shared';
import { authController, sessionParamsSchema } from '../controllers/auth.controller';
import { requireAuth } from '../middleware/authenticate';
import { sensitiveRateLimiter } from '../middleware/rate-limit';
import { validate } from '../middleware/validate';

/** Mounted at `/api/v1/auth`. The refresh cookie is scoped to this path. */
export const authRouter = Router();
authRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

authRouter.post('/register', sensitiveRateLimiter, validate({ body: registerSchema }), authController.register);
authRouter.post('/employer/register', sensitiveRateLimiter, validate({ body: employerRegisterSchema }), authController.registerEmployer);
authRouter.post('/login', sensitiveRateLimiter, validate({ body: loginSchema }), authController.login);
authRouter.post('/refresh', authController.refresh);
authRouter.get('/providers', authController.providers);
authRouter.get('/google', sensitiveRateLimiter, authController.googleStart);
authRouter.get('/google/callback', authController.googleCallback);
authRouter.get('/session', authController.session);
authRouter.post('/logout', authController.logout);
authRouter.post('/logout-all', requireAuth(), authController.logoutAll);

authRouter.get('/sessions', requireAuth(), authController.listSessions);
authRouter.delete(
  '/sessions/:id',
  requireAuth(),
  validate({ params: sessionParamsSchema }),
  authController.revokeSession,
);

authRouter.get('/me', requireAuth(), authController.me);
authRouter.patch('/me', requireAuth('User', 'Employer'), validate({ body: updateProfileSchema }), authController.updateMe);

authRouter.post('/verify-email', sensitiveRateLimiter, validate({ body: tokenSchema }), authController.verifyEmail);
authRouter.post('/resend-verification', sensitiveRateLimiter, requireAuth('User', 'Employer'), authController.resendVerification);
authRouter.post('/forgot-password', sensitiveRateLimiter, validate({ body: forgotPasswordSchema }), authController.forgotPassword);
authRouter.post('/reset-password', sensitiveRateLimiter, validate({ body: resetPasswordSchema }), authController.resetPassword);
authRouter.post('/change-password', sensitiveRateLimiter, requireAuth(), validate({ body: changePasswordSchema }), authController.changePassword);
