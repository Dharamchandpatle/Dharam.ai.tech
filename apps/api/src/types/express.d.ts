import type { AccessTokenPayload } from '../utils/tokens';

declare global {
  namespace Express {
    interface Locals {
      requestId: string;
      /** Parsed + validated request parts, populated by the `validate` middleware. */
      query?: unknown;
      params?: unknown;
      /** Staff acting on an admin route, loaded from the database by `requireStaff`. */
      staff?: {
        id: string;
        email: string;
        roleSlug: string | null;
        perms: string[];
      };
    }
    interface Request {
      id: string;
      auth?: AccessTokenPayload;
    }
  }
}

export {};
