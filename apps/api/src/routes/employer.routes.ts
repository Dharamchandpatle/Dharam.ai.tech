import { Router } from 'express';
import { employerController } from '../controllers/employer.controller';
import { requireAuth } from '../middleware/authenticate';
import { loadEmployer, requireApprovedSubmission, requireVerifiedEmail } from '../middleware/company-access';
import { requireCompanyMember } from '../middleware/company-access';
import { sensitiveRateLimiter } from '../middleware/rate-limit';

/**
 * Employer portal, mounted at `/api/v1/employer`. Every route needs a signed-in Employer account. Routes under
 * `/companies/:companyId` also need membership of that company and the named permission. Nothing here reads a
 * company or submission by id alone, so a guessed id from another employer returns 404.
 */
export const employerRouter = Router();
employerRouter.use(requireAuth('Employer'), loadEmployer);

// Onboarding and invitations
employerRouter.get('/companies', employerController.myCompanies);
employerRouter.post('/companies', sensitiveRateLimiter, requireVerifiedEmail, employerController.createCompany);
employerRouter.post('/invites/accept', sensitiveRateLimiter, requireVerifiedEmail, employerController.acceptInvite);

const company = '/companies/:companyId';

// Company profile and verification
employerRouter.get(company, requireCompanyMember(), employerController.company);
employerRouter.patch(company, requireCompanyMember('profile:manage'), employerController.updateCompany);
employerRouter.post(`${company}/verification`, sensitiveRateLimiter, requireCompanyMember('verification:request'), employerController.requestVerification);

// Team
employerRouter.get(`${company}/members`, requireCompanyMember(), employerController.members);
employerRouter.get(`${company}/invites`, requireCompanyMember('members:manage'), employerController.invites);
employerRouter.post(`${company}/invites`, sensitiveRateLimiter, requireCompanyMember('members:manage'), requireVerifiedEmail, employerController.invite);
employerRouter.delete(`${company}/invites/:inviteId`, requireCompanyMember('members:manage'), employerController.revokeInvite);
employerRouter.patch(`${company}/members/:memberId`, requireCompanyMember('members:manage'), employerController.changeRole);
employerRouter.delete(`${company}/members/:memberId`, requireCompanyMember('members:manage'), employerController.removeMember);

// Company activity and analytics
employerRouter.get(`${company}/activity`, requireCompanyMember('activity:read'), employerController.activity);
employerRouter.get(`${company}/dashboard`, requireCompanyMember('analytics:read'), employerController.dashboard);

// Submissions
employerRouter.get(`${company}/submissions`, requireCompanyMember(), employerController.listSubmissions);
employerRouter.post(`${company}/submissions`, requireCompanyMember('jobs:create'), requireVerifiedEmail, employerController.createSubmission);
employerRouter.get(`${company}/submissions/:id`, requireCompanyMember(), employerController.getSubmission);
employerRouter.patch(`${company}/submissions/:id`, requireCompanyMember('jobs:edit'), employerController.updateSubmission);
employerRouter.post(`${company}/submissions/:id/submit`, requireCompanyMember('jobs:create'), requireVerifiedEmail, requireApprovedSubmission, employerController.submitSubmission);
employerRouter.post(`${company}/submissions/:id/duplicate`, requireCompanyMember('jobs:create'), employerController.duplicateSubmission);
employerRouter.get(`${company}/submissions/:id/activity`, requireCompanyMember(), employerController.submissionActivity);

// Live listings: pause, resume and close. The permission for each action is checked in the service.
employerRouter.post(`${company}/submissions/:id/listing`, requireCompanyMember(), employerController.listingAction);
