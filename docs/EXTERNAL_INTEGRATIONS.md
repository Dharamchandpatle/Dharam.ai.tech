# External integrations

Use `/admin/integrations` for configured/active status and `/admin/health` for the MongoDB probe and scheduler history. These pages do not reveal connection strings or API keys.

| Service | Configuration | Current behavior |
| --- | --- | --- |
| MongoDB Atlas | `MONGODB_URI`, `MONGODB_IN_MEMORY=false` in `apps/api/.env` | Persistent API database. Confirm the database name in `/admin/health`; use `db:indexes` after deployment. |
| Resend | `RESEND_API_KEY`, `MAIL_FROM` | Live email when `MAIL_TRANSPORT=resend`; development may use console or memory transport. |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Configuration is detected; provider is not active in the current media storage service. Do not assume a configured key enables cloud uploads. |
| Redis | `REDIS_URL` | Configuration is detected; no Redis client is wired to current background tasks. The scheduler uses MongoDB task leases. |
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Enabled when all three are set. |
| Google Analytics | `VITE_GA_MEASUREMENT_ID` in the web build | Client-side analytics tag; status reflects the built frontend environment. |
| Search Console | `VITE_GOOGLE_SITE_VERIFICATION` in the web build | Verification tag only; no Search Console API connection. |
| Backups | `BACKUP_DIR` on the API host | Archive inventory and gzip integrity check. Backup and restore commands are operator CLI workflows; there is no web restore control. |

Keep secrets in host environment variables or a secret manager. Never put them in `VITE_` variables, Postman files or commits. See `DEPLOYMENT_GUIDE.md` for domain, CORS and cookie configuration, `NOTIFICATIONS.md` for mail delivery, and `JOB_IMPORT.md` for source setup.
