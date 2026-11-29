import { lazy, type ComponentType } from 'react';
import { createBrowserRouter } from 'react-router';
import { GuestOnly, RequireAuth } from '@/components/auth/route-guards';
import { DashboardLayout } from '@/components/dashboard/dashboard-layout';
import { RequireStaff } from '@/components/auth/route-guards';
import { AdminShell } from '@/components/admin/admin-shell';
import { EmployerShell, RequireEmployer } from '@/components/employer/employer-shell';
import { RootLayout } from '@/layouts/root-layout';
import { RouteErrorBoundary } from './route-error-boundary';

/** Route-level code splitting: each page ships as its own chunk. */
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, key: K) =>
  lazy(() => load().then((m) => ({ default: m[key] })));

const collections = () => import('@/pages/public/job-collections');
const landing = () => import('@/pages/public/job-landing-page');
const JobLandingPage = page(landing, 'JobLandingPage');
const updates = () => import('@/pages/public/hiring-updates');
const articles = () => import('@/pages/public/articles');
const info = () => import('@/pages/public/info-pages');

const HomePage = lazy(() => import('@/pages/home-page'));
const JobsPage = lazy(() => import('@/pages/jobs-page'));
const JobDetailPage = lazy(() => import('@/pages/job-detail-page'));
const CompaniesPage = lazy(() => import('@/pages/companies-page'));
const CompanyDetailPage = lazy(() => import('@/pages/company-detail-page'));
const StatusPage = lazy(() => import('@/pages/status-page'));
const NotFoundPage = lazy(() => import('@/pages/not-found-page'));
const LoginPage = lazy(() => import('@/pages/auth/login-page'));
const RegisterPage = lazy(() => import('@/pages/auth/register-page'));
const EmployerRegisterPage = lazy(() => import('@/pages/auth/employer-register-page'));
const VerifyEmailPage = lazy(() => import('@/pages/auth/verify-email-page'));
const ForgotPasswordPage = lazy(() => import('@/pages/auth/forgot-password-page'));
const ResetPasswordPage = lazy(() => import('@/pages/auth/reset-password-page'));
const AccountPage = lazy(() => import('@/pages/account-page'));
const AlertUnsubscribePage = lazy(() => import('@/pages/alert-unsubscribe-page'));
const OverviewPage = lazy(() => import('@/pages/dashboard/overview-page'));
const SavedJobsPage = lazy(() => import('@/pages/dashboard/saved-jobs-page'));
const ApplicationsPage = lazy(() => import('@/pages/dashboard/applications-page'));
const AlertsPage = lazy(() => import('@/pages/dashboard/alerts-page'));
const RecentPage = lazy(() => import('@/pages/dashboard/recent-page'));
const NotificationsPage = lazy(() => import('@/pages/dashboard/notifications-page'));
const ProfilePage = lazy(() => import('@/pages/dashboard/profile-page'));
const SettingsPage = lazy(() => import('@/pages/dashboard/settings-page'));
const AdminDashboardPage = lazy(() => import('@/pages/admin/dashboard-page'));
const AdminJobsPage = lazy(() => import('@/pages/admin/jobs-page'));
const AdminReviewPage = lazy(() => import('@/pages/admin/review-page'));
const AdminPeoplePage = lazy(() => import('@/pages/admin/people-page'));
const AdminAuditPage = lazy(() => import('@/pages/admin/audit-page'));
const adminArticles = () => import('@/pages/admin/articles-page');
const AdminArticlesPage = page(adminArticles, 'AdminArticlesPage');
const AdminArticleEditorPage = page(adminArticles, 'AdminArticleEditorPage');
const AdminSeoPage = lazy(() => import('@/pages/admin/seo-page').then((m) => ({ default: m.AdminSeoPage })));
const employerPages = () => import('@/pages/employer/portal-pages');
const EmployerHomePage = page(employerPages, 'EmployerHomePage');
const EmployerDashboardPage = page(employerPages, 'CompanyDashboardPage');
const EmployerListingsPage = page(employerPages, 'ListingsPage');
const EmployerListingFormPage = page(employerPages, 'ListingFormPage');
const EmployerCompanyPage = page(employerPages, 'CompanyPage');
const EmployerInvitePage = page(employerPages, 'InviteAcceptPage');

// Discovery pages (fixed scope)
const FresherJobsPage = page(collections, 'FresherJobsPage');
const InternshipsPage = page(collections, 'InternshipsPage');
const ExperiencedJobsPage = page(collections, 'ExperiencedJobsPage');
const RemoteJobsPage = page(collections, 'RemoteJobsPage');
const GovernmentJobsPage = page(collections, 'GovernmentJobsPage');
const LatestJobsPage = page(collections, 'LatestJobsPage');
const ClosingSoonJobsPage = page(collections, 'ClosingSoonJobsPage');
const HighestPayingJobsPage = page(collections, 'HighestPayingJobsPage');
// Discovery pages (catalog-backed)
const LocationJobsPage = page(collections, 'LocationJobsPage');
const StateJobsPage = page(collections, 'StateJobsPage');
const CategoryJobsPage = page(collections, 'CategoryJobsPage');
const SkillJobsPage = page(collections, 'SkillJobsPage');
const CompanyJobsPage = page(collections, 'CompanyJobsPage');
const BatchJobsPage = page(collections, 'BatchJobsPage');
// Content
const HiringUpdatesPage = page(updates, 'HiringUpdatesPage');
const HiringUpdateDetailPage = page(updates, 'HiringUpdateDetailPage');
const ArticlesPage = page(articles, 'ArticlesPage');
const ArticlePage = page(articles, 'ArticlePage');
// Information and legal
const AboutPage = page(info, 'AboutPage');
const AdvertisePage = page(info, 'AdvertisePage');
const PrivacyPolicyPage = page(info, 'PrivacyPolicyPage');
const TermsOfServicePage = page(info, 'TermsOfServicePage');
const DisclaimerPage = page(info, 'DisclaimerPage');
const FaqPage = page(info, 'FaqPage');
const ContactPage = page(info, 'ContactPage');
const ReportJobPage = page(info, 'ReportJobPage');

/**
 * The complete public route table. Keep it in step with lib/routes.ts; `npm run routes:check`
 * fails when a link in the app points at a path that is not registered here.
 */
export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <HomePage /> },

      // Job listings and discovery
      { path: 'jobs', element: <JobsPage /> },
      { path: 'jobs/freshers', element: <FresherJobsPage /> },
      { path: 'jobs/internships', element: <InternshipsPage /> },
      { path: 'jobs/experienced', element: <ExperiencedJobsPage /> },
      { path: 'jobs/remote', element: <RemoteJobsPage /> },
      { path: 'jobs/government', element: <GovernmentJobsPage /> },
      { path: 'jobs/latest', element: <LatestJobsPage /> },
      { path: 'jobs/closing-soon', element: <ClosingSoonJobsPage /> },
      { path: 'jobs/highest-paying', element: <HighestPayingJobsPage /> },
      { path: 'jobs/:kind/in/:city', element: <JobLandingPage /> },
{ path: 'jobs/:kind/category/:category', element: <JobLandingPage /> },
{ path: 'jobs/:kind/category/:category/in/:city', element: <JobLandingPage /> },
{ path: 'jobs/category/:category/in/:city', element: <JobLandingPage /> },
{ path: 'jobs/location/:slug', element: <LocationJobsPage /> },
      { path: 'jobs/state/:slug', element: <StateJobsPage /> },
      { path: 'jobs/category/:slug', element: <CategoryJobsPage /> },
      { path: 'jobs/skill/:slug', element: <SkillJobsPage /> },
      { path: 'jobs/company/:slug', element: <CompanyJobsPage /> },
      { path: 'jobs/batch/:year', element: <BatchJobsPage /> },
      { path: 'jobs/:slug', element: <JobDetailPage /> },

      // Companies
      { path: 'companies', element: <CompaniesPage /> },
      { path: 'companies/:slug', element: <CompanyDetailPage /> },

      // Hiring updates and articles
      { path: 'hiring-updates', element: <HiringUpdatesPage /> },
      { path: 'hiring-updates/:slug', element: <HiringUpdateDetailPage /> },
      { path: 'articles', element: <ArticlesPage /> },
      { path: 'articles/:slug', element: <ArticlePage /> },

      // Information
      { path: 'about', element: <AboutPage /> },
      { path: 'advertise', element: <AdvertisePage /> },
      { path: 'faq', element: <FaqPage /> },
      { path: 'contact', element: <ContactPage /> },
      { path: 'report-job', element: <ReportJobPage /> },
      { path: 'privacy-policy', element: <PrivacyPolicyPage /> },
      { path: 'terms-of-service', element: <TermsOfServicePage /> },
      { path: 'disclaimer', element: <DisclaimerPage /> },
      { path: 'status', element: <StatusPage /> },

      // Auth
      { path: 'login', element: <GuestOnly><LoginPage /></GuestOnly> },
      { path: 'admin/login', element: <GuestOnly><LoginPage staff /></GuestOnly> },
      { path: 'register', element: <GuestOnly><RegisterPage /></GuestOnly> },
      { path: 'employer/register', element: <GuestOnly><EmployerRegisterPage /></GuestOnly> },
      { path: 'verify-email', element: <VerifyEmailPage /> },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
      { path: 'reset-password', element: <ResetPasswordPage /> },
      { path: 'account', element: <RequireAuth><AccountPage /></RequireAuth> },
      { path: 'alerts/unsubscribe', element: <AlertUnsubscribePage /> },

      // Job seeker workspace (auth + job-seeker account required)
      {
        path: 'dashboard',
        element: <DashboardLayout />,
        children: [
          { index: true, element: <OverviewPage /> },
          { path: 'saved', element: <SavedJobsPage /> },
          { path: 'applications', element: <ApplicationsPage /> },
          { path: 'alerts', element: <AlertsPage /> },
          { path: 'recent', element: <RecentPage /> },
          { path: 'notifications', element: <NotificationsPage /> },
          { path: 'profile', element: <ProfilePage /> },
          { path: 'settings', element: <SettingsPage /> },
        ],
      },

      { path: '*', element: <NotFoundPage /> },
    ],
  },

  // Employer portal. Separate from job-seeker accounts. Every page needs a signed-in Employer account, and every company
  // page is checked again by the API for membership and role.
  {
    path: 'employer',
    element: (
      <RequireEmployer>
        <EmployerShell />
      </RequireEmployer>
    ),
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <EmployerHomePage /> },
      { path: 'invite', element: <EmployerInvitePage /> },
      { path: ':companyId', element: <EmployerDashboardPage /> },
      { path: ':companyId/listings', element: <EmployerListingsPage /> },
      { path: ':companyId/listings/new', element: <EmployerListingFormPage /> },
      { path: ':companyId/listings/:id', element: <EmployerListingFormPage /> },
      { path: ':companyId/company', element: <EmployerCompanyPage /> },
    ],
  },

  // Staff console. Its own layout (no public header), and every page needs a signed-in Admin account.
  {
    path: 'admin',
    element: (
      <RequireStaff>
        <AdminShell />
      </RequireStaff>
    ),
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <AdminDashboardPage /> },
      { path: 'jobs', element: <AdminJobsPage /> },
      { path: 'review', element: <AdminReviewPage /> },
      { path: 'articles', element: <AdminArticlesPage /> },
      { path: 'articles/:id', element: <AdminArticleEditorPage /> },
      { path: 'seo', element: <AdminSeoPage /> },
      { path: 'people', element: <AdminPeoplePage /> },
      { path: 'audit', element: <AdminAuditPage /> },
    ],
  },
]);
