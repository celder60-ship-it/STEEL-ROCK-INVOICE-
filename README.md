# Steel Rock Invoice — Shared Team Invoice Library

Steel Rock Energy Services Ltd. invoice app for iPhone, Android and PC. Every active, signed-in employee can **see the team's shared invoices within the regular invoice app**. There is no separate employer dashboard. Each invoice is attributed to the employee who created it, and **only the original creator can edit/delete their shared invoice**. Others can open it read-only and export PDF/PNG.

## Install

**iPhone**: https://celder60-ship-it.github.io/STEEL-ROCK-INVOICE-/

Open in Safari, tap **Share → Add to Home Screen**. Refresh/reopen an existing installation to get this update. No Apple signing needed for the Home Screen version.

**Android**: Download the latest **Steel-Rock-Invoice-APK** from GitHub Actions → Build Android APK. The native APK permits HTTPS communication only with the configured Steel Rock Supabase Auth/REST endpoints; the normal editor works offline.

**Unsigned native iPhone app**: GitHub Actions → Build Steel Rock iPhone IPA (unsigned). The IPA requires Apple signing before installation on a device.

## Shared Team Invoices

1. Have the company add each employee's email/password account to Supabase Authentication and create an active `invoice_profiles` record with their real name. New accounts cannot be created or assigned roles automatically from the employee web page.
2. In the invoice app, go to **SHARED TEAM INVOICES**, sign in with your employee account, and tap **Refresh shared invoices**.
3. The shared list shows the employee name, customer and invoice number. Search by employee, customer, or number.
4. **Save invoice** stores the editable record locally and attempts a cloud save. Newly uploaded invoices receive server-assigned unique sequential numbers. The cloud library is shared with the whole authorized team.
5. **Upload local invoices** is available to explicitly migrate older phone-only invoices. It asks for confirmation and uploads them under the currently signed-in employee name. Any previous local invoice numbers may be replaced with globally unique ones.
6. When not connected, **Save invoice** keeps a local record. A failed upload shows **pending** and can be retried. The shared list itself requires an active account and a connection.
7. Other employees' invoices are view-only; PDF, PNG and Print remain available. The creator can edit/delete their invoice. Concurrent edits are checked by record version so a stale copy will not silently overwrite a newer one.

## Security and initial setup status

Supabase project: **Steel Rock Invoice**, region **Canada Central**, id `snubtbbtvrxkpqxzydva`. The application uses a **publishable public key**, never a service-role key. The database has **RLS enabled**, a profile allowlist, shared **SELECT for active employees**, and creator-only **UPDATE/DELETE** policies. No anonymous access to invoices. **No employer-specific page** exists.

**Important: No employee Auth accounts or profiles had been created at the last verification**, so actual sharing will become operational only after the company's authorized employee email accounts are invited/created and matched to profiles. The application does not expose all invoices to anyone who merely has the public link. For new employees, create Auth user records in Supabase Auth → Users and assign matching profile rows in the SQL editor:

```sql
insert into public.invoice_profiles(user_id,display_name,role,active)
values ('EMPLOYEE_AUTH_UUID', 'Employee Full Name', 'employee', true);
```

Replace the sample UUID/name with real values. Do not use an unverified account or post a shared staff password. Disable public self-signup if not needed, and use individual employee credentials. The database rules are in `supabase/team_shared_invoice_access.sql` and were applied to the live project.

## Invoice functionality preserved

- Original editable Steel Rock invoice layout, logo and pumpjack watermark.
- Employee name on each saved invoice bubble, retained with the invoice and in JSON backups.
- **5% GST, no PST**, and the automatic 15% fuel surcharge.
- Individual invoice line removal, totals, duplicate, save, local backup, restore.
- Letter-size PDF export, high-resolution PNG image export, print.
- iPhone **Save Image / Photos** workflow via share sheet and long-press fallback.

## Data safety

Do not clear phone storage or uninstall before exporting a JSON backup. Prior local invoices remain on each device until you choose to upload them. Importing a JSON backup replaces local records, so export existing data first. The cloud database isn't a replacement for a business backup policy; keep regular backups.

Previously removed employer-dashboard files stay removed. This release adds only the secure shared library **inside** the main invoice app. The independent Timesheet app is unchanged.


## Approved employee invitations

Invitations are approved in the **private** Supabase staff-invites table, not in public GitHub source code. The first employee's name and address have been pre-approved directly in the database. Only a **Supabase Auth Admin invitation** followed by **verified email acceptance** creates an active employee profile. Public signups cannot claim a reserved team email.

### One-time administrator steps

1. Open [Supabase Authentication URL Configuration](https://supabase.com/dashboard/project/snubtbbtvrxkpqxzydva/auth/url-configuration) and set the **Site URL** to https://celder60-ship-it.github.io/STEEL-ROCK-INVOICE-/ . Allow the same URL in the redirect list. The invitation must redirect to the **web app**, not the default localhost URL.
2. Go to [Supabase Authentication → Users](https://supabase.com/dashboard/project/snubtbbtvrxkpqxzydva/auth/users) → **Add user** → **Send invitation**. Enter the previously approved employee email address. Supabase sends the invitation email.
3. The employee opens the invitation email link. It confirms their email and opens the Steel Rock web app. The app recognizes the invitation URL, removes the sensitive token from the address bar, and asks for a private password of at least 12 characters.
4. After password setup, the authorized employee name appears automatically and team invoice sharing becomes accessible.
5. For additional staff, preapprove each person's actual name and email in the private table, then send them their own Auth invitation. Do not share login credentials.

**Current state:** The first employee's invitation is prepared, but no Auth user has yet been created and no invitation email has been sent. An approved email is not an active login until the invite is sent and accepted.

The onboarding SQL is in supabase/employee_invitation_onboarding.sql (which does not publish any staff email address). Authentication invitation and password setup are tested with a simulated browser flow; actual email delivery requires correct Supabase Auth settings and email service.
