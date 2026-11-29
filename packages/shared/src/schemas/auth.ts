import { z } from 'zod';

export const PASSWORD_RULES = { min: 8, max: 72 } as const;

/** Public account-type values used in request bodies and URLs. */
export const ACCOUNT_TYPES = ['user', 'employer', 'admin'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
const accountTypeSchema = z.enum(ACCOUNT_TYPES).default('user');

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);

export const passwordSchema = z
  .string()
  .min(PASSWORD_RULES.min, `Use at least ${PASSWORD_RULES.min} characters`)
  .max(PASSWORD_RULES.max, `Use at most ${PASSWORD_RULES.max} characters`)
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number');

const nameSchema = z.string().trim().min(2, 'Enter your full name').max(80);

/** Indian mobile, optional. Accepts "+91 98765 43210" and normalises to 10 digits. */
export const indianMobileSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'));

const optionalMobile = z
  .union([z.literal(''), indianMobileSchema])
  .optional()
  .transform((v) => (v ? v : undefined));

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const employerRegisterSchema = registerSchema.extend({
  companyName: z.string().trim().min(2, 'Enter your company name').max(120),
  designation: z.string().trim().max(80).optional(),
  phone: optionalMobile,
});
export type EmployerRegisterInput = z.input<typeof employerRegisterSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // Do not apply strength rules on login — only presence and bcrypt's length limit.
  password: z.string().min(1, 'Enter your password').max(PASSWORD_RULES.max),
  accountType: accountTypeSchema,
});
export type LoginInput = z.input<typeof loginSchema>;

export const tokenSchema = z.object({ token: z.string().trim().min(20).max(200) });

export const forgotPasswordSchema = z.object({ email: emailSchema, accountType: accountTypeSchema });

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20).max(200),
  password: passwordSchema,
  accountType: accountTypeSchema,
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(PASSWORD_RULES.max),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ['newPassword'],
    message: 'New password must be different',
  });

export const updateProfileSchema = z
  .object({
    name: nameSchema.optional(),
    phone: z.union([z.literal(''), indianMobileSchema]).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;
