# Employer guide

For companies and recruiters who want to list jobs on JobSetu. This covers registration, verifying your company, inviting your team, and submitting a job for review. The internal design is in `docs/EMPLOYER_PORTAL.md`.

JobSetu lists jobs for discovery. Applications are made on the employer's own site or by email. JobSetu does not collect or store applications for employers.

---

## 1. Register

1. Go to `/employer/register`.
2. Enter your name, your work email, a password (8 to 72 characters), and the company name you are registering for.
3. Check your inbox for the verification email and open the link. Verification is required before you can create a company or invite a team member. The link expires after the period stated in the email; use **Resend verification** from your account page if it has expired.

Employer accounts are kept separate from job-seeker accounts. Signing in as a job seeker does not give access to the employer portal.

**Account status.** When staff approval is enabled, new employer accounts start pending. Verify your email before submitting listings. Staff review and publish each listing separately, and company verification (§2) controls the public company badge.

---

## 2. Create and verify your company

1. Choose **Create company** and enter the legal name, type, website, headquarters and description. Only fields you have are needed to save; a complete profile improves trust.
2. JobSetu checks for a near-duplicate of an existing company. If it finds one, it asks you to confirm that yours is different. Do not register a company that already exists under another name; ask its owner for an invitation instead.
3. **Verify the company** to show the verified mark on your company page and jobs:
   - A **free webmail address** (for example Gmail or Yahoo) cannot verify a company.
   - Your official email address must be on the **company's website domain**. A request made from that address is queued for staff, who approve or reject it.
   - A rejection comes with a written reason. Correct the issue and request again.

Until verification is approved, your company is shown without the verified mark. Do not describe your company as verified before the mark appears.

---

## 3. Your team

Company roles apply only inside the company they belong to. One account can own one company and recruit for another.

| Role | Can do |
|---|---|
| **Company owner** | Everything: company profile, team, verification request, jobs, analytics and activity log. Owners can remove other owners but not themselves; the last owner is always protected. |
| **Recruiter** | Create, edit, pause, resume and close jobs; view analytics and the activity log. Cannot manage the team. |
| **Hiring manager** | Create and edit **their own drafts** and submit them for review. Cannot pause or close listings, and cannot see another member's drafts. |

**Inviting.** An owner or recruiter enters a colleague's email and a role. The invitation link works only for the invited address and only once. An invitation can be revoked. A second pending invitation to the same address is refused until the first is revoked. Owners cannot grant the owner role by invitation.

---

## 4. Post a job

### 4.1 Draft
Create a listing from the company's **Listings** page. You can save a draft with fields missing; the draft stays private to your company.

### 4.2 Required before submitting
Submitting checks the whole listing and lists every missing field, not just the first. The form marks the required fields; the server enforces the same rules, so a submission missing any of them is refused. In general you need:

- job title, description, category and at least one location;
- job type, work mode and experience level;
- an application route: an https link to the employer's own application page, or an email address;
- a last date to apply, if you have one. A date in the past is refused.
- salary: optional. If you do not disclose it, you enter no amount. If you do, enter a minimum and maximum with the period.

Do not paste a job from another site. Copy the employer's own text and check the figures against their original notice.

### 4.3 Submit for review
Choose **Submit for review**. The listing is locked for editing and enters the review queue. JobSetu staff check it for accuracy and policy compliance.

- **Changes requested**: staff write the reason and you receive it by email. Edit the draft and resubmit; it returns to the queue.
- **Rejected**: staff write the reason and you receive it by email. Open the rejected submission and choose **Create corrected draft** to revise and resubmit. The rejected version remains in your history.
- **Approved**: the submission is waiting for a staff member with publishing access.
- **Published**: the job is live and you are notified by email.

### 4.4 After publication
- A **live** listing cannot be edited in place. To change it, **duplicate** it, edit the copy, and submit the copy for review. The original stays live until you close it.
- **Pause** takes a live listing off the public site. **Resume** puts it back. Pausing needs the recruiter or owner role.
- **Close** is final. A closed listing cannot be resumed; to post again, duplicate it.
- A listing whose last date to apply has passed is shown as **expired** on the public site. It shows no apply action. Expired listings are kept for reference but are not presented as open.

---

## 5. Dashboard and activity

- **Dashboard**: counts of your listings by status and of views, from JobSetu's own records. These are counts of what happened on the site, not a figure JobSetu guarantees.
- **Activity log**: every change to listings and team membership, with who made it and when. Owners and recruiters can read it.

---

## 6. What you can see

You see only your own company's records. Another company's listings, submissions and members return "not found", so you cannot tell whether they exist. Staff see all companies.

---

## 7. Rules that apply to every listing

- Describe the actual role and its location. Do not list a job you do not have.
- Do not include personal contact details of candidates or any request for payment from applicants.
- Do not post the same role under several titles to pad results.
- Do not use JobSetu to advertise services unrelated to recruitment.

Staff may reject or remove a listing that breaks these rules. Reports from job seekers also trigger a review.

---

## 8. Common questions

**My job says "pending review" for a long time.** Review is manual. Check the activity log for a message; staff may have requested changes by email.

**I cannot see the verify button.** Verify your email first, then create the company or open its profile as an owner.

**My colleague cannot see my drafts.** Hiring managers see only their own drafts. Share the final text through the review process instead.

**I edited a live listing and nothing changed.** Live listings cannot be edited in place. Duplicate the listing and submit the copy.

**I need to remove an application link or email.** Edit the draft (or a duplicate), submit it, and mention the change in the submission. Staff will review it.

Support contact: the address your administrator publishes for employers.
