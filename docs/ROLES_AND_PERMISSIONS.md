# Staff roles and permissions

Roles and permission keys live in `apps/api/src/db/rbac.ts` and the `roles` and `permissions` collections. `npm run db:bootstrap` syncs the default matrix without resetting existing accounts. The API reloads staff access for each request; UI visibility follows effective permissions but does not replace the server check.

| Role | Default scope |
| --- | --- |
| Super Admin | `*:manage`; staff, roles, settings, backup inventory and all modules. |
| Admin | Day-to-day jobs, companies, users, content, analytics, imports and notifications. Audit read only; no staff or system management. |
| Job Manager | Jobs and submission approval. |
| Editor | Draft/edit articles and jobs. |
| Moderator | Reports, companies and submission review. |
| Analyst | Read-only jobs, companies and analytics export. |

Route-specific permissions appear in `ADMIN_API_GUIDE.md`. The audit CSV route requires `audit_log:export`; it is granted to Super Admin through `*:manage` by default. `/admin/staff/new` and `/admin/backups` are Super Admin pages. Role changes revoke affected sessions. The Super Admin role itself cannot be edited in the permission matrix. For recovery, use the explicit setup procedure in `SUPER_ADMIN_SETUP.md`; do not reset the database or overwrite a working account.
