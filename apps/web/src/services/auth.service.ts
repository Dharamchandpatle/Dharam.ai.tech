import type {
  AccountType,
  AuthAccountDTO,
  EmployerRegisterInput,
  LoginInput,
  RegisterInput,
  SessionDTO,
  UpdateProfileInput,
} from '@jobsetu/shared';
import { apiRequest } from './api-client';

type AccountResponse = { account: AuthAccountDTO };

const post = async <T>(path: string, body?: unknown) =>
  (await apiRequest<T>(`/api/v1/auth${path}`, { method: 'POST', body })).data;

export const authService = {
  providers: async () => (await apiRequest<{ google: boolean }>('/api/v1/auth/providers')).data,
  async session() {
    return (await apiRequest<{ account: AuthAccountDTO | null }>('/api/v1/auth/session')).data.account;
  },
  login: async (input: LoginInput) => (await post<AccountResponse>('/login', input)).account,
  register: async (input: RegisterInput) => (await post<AccountResponse>('/register', input)).account,
  registerEmployer: async (input: EmployerRegisterInput) => (await post<AccountResponse>('/employer/register', input)).account,
  logout: () => post<{ signedOut: boolean }>('/logout'),
  logoutAll: () => post<{ signedOut: boolean }>('/logout-all'),
  sessions: async () => (await apiRequest<SessionDTO[]>('/api/v1/auth/sessions')).data,
  revokeSession: async (id: string) =>
    (await apiRequest<{ revoked: boolean }>(`/api/v1/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' })).data,
  verifyEmail: async (token: string) => (await post<AccountResponse>('/verify-email', { token })).account,
  resendVerification: () => post<{ sent: boolean }>('/resend-verification'),
  forgotPassword: (email: string, accountType: AccountType) =>
    post<{ message: string }>('/forgot-password', { email, accountType }),
  resetPassword: (token: string, password: string, accountType: AccountType) =>
    post<{ reset: boolean }>('/reset-password', { token, password, accountType }),
  changePassword: (currentPassword: string, newPassword: string) =>
    post<{ changed: boolean }>('/change-password', { currentPassword, newPassword }),
  async updateProfile(input: UpdateProfileInput) {
    return (await apiRequest<AccountResponse>('/api/v1/auth/me', { method: 'PATCH', body: input })).data.account;
  },
};
