# Field Invoice Pro — independent commercial edition (v1.0 beta)

A standalone, rebrandable Canadian field-service invoice web application. It is derived from the invoice workflow, not a copy of any customer's records. No production database credentials, company identity, invoice history, or employee accounts ship with this edition.

## Deployment and first use

1. Download/copy **only this directory** (the workflow artifact "Field-Invoice-Pro-standalone-web-app" contains it). Serve it over HTTPS at a dedicated domain or subdomain per customer. For example, `https://invoices.yourcompany.example/`. The original shared-origin preview has been retired. Do not deploy on that origin.
2. The purchasing company creates a new Supabase project in its own organization. It is responsible for project hosting and backups. Do not use the existing Steel Rock project or reuse another customer's project.
3. Open the app. Its first-run wizard requests a project URL and publishable/anon key, legal company name, address, billing email, phone, tax registration, logo, tax percentage, payment terms, default fuel/hotel/subsistence charges, owner's name/email and starting ticket number.
4. In that project's Auth settings enable email verification and configure SMTP/email delivery, minimum password length, allowed redirect URLs and the deployed app URL. Use actual email addresses controlled by each employee. **Do not disable email confirmation**: verified email is the invitation trust boundary.
5. The wizard produces an installation SQL file (no password or privileged API key). Run the file exactly once in the SQL Editor of the NEW project. It creates the company table, owner invitation, employee profiles, invoice storage, counter, version trigger and RLS policies. The schema installer intentionally fails if the product tables already exist.
6. Connect and use Create account / accept invitation with the approved owner email and a strong password (12+ characters). Verify the email, then sign in. The backend grants the owner role only to the pre-approved verified email. Do not enter a service-role/secret key in the app.
7. Open Company & employees, invite employees by approved email and name, copy the invitation message, and share it privately. Invitations approve access but do not automatically send email. The employee connects to the existing company (same project URL and publishable key), chooses a password and verifies their email. An employee's ticket series starts at 10000, 20000, etc. The owner chooses 1–9999.
8. Install the PWA on phones/tablets through the browser's home-screen installation feature. The app also works in supported desktop browsers. No APK or App Store submission is included.

## Security model

- Dedicated database per buyer, with customer-owned Supabase Auth and project billing.
- Verified pre-approved email activation; anonymous/uninvited accounts receive no invoice access.
- Active staff can see/edit/delete their own invoices only. Active administrators can view and edit company invoices, review totals and manage permitted employee invitations. Deletion of shared invoices is owner-of-invoice only. Only the initial owner can invite administrators or disable other administrators. The initial owner cannot be disabled from the app.
- Row-level security is enforced in PostgreSQL, not by hidden UI alone. Privileged functions check authenticated user, invitation, role and active state. Shared saves use optimistic version checks and unique client IDs/ticket numbers. Company branding and tax are stamped on the server for newly saved invoices and retained for historic invoices.
- The only browser-configured key is publishable (or legacy anon). Never provide the database password, management token or secret/service-role key.
- Offline drafts use project- and account-scoped browser storage. Browser storage is **not independently encrypted** by this app. Use device encryption, screen lock, trusted devices, backups and a dedicated deployment origin. Signing out hides the workspace but does not securely erase local pending invoices from the device. A disabled employee cannot upload/access online records, but disabling does not remotely erase previously downloaded files or cached offline data.
- Uploaded data is protected by the customer's Supabase configuration, HTTPS, and RLS; this is not an end-to-end encryption claim. Configure retention, backups, incident response, privacy notices and access recovery to the customer's requirements.

## Scope

Included: responsive invoice editor, automatic local saving/upload, per-employee numbering, company logo and invoice header, configurable tax, next-ticket carry-forward, hotel/fuel defaults, templates, PDF and PNG creation, image sharing or download fallback, multiple invoice deletion, administrator invoice totals, approved employee invitations, enable/disable, company settings and JSON backup export.

Not included in this beta: payment processing/licence enforcement, customer billing/subscription portal, automated Supabase project provisioning, automated SMTP configuration, App Store/Play Store packaging, certified ELD, separate manual timesheet module, self-service password recovery flow (use the customer project's Auth administration), validated backup import, independent security audit or commercial warranty. The setup wizard generates the SQL and guides the customer; the project owner must create/install the database. Do not represent it as fully security-certified or ready for regulated deployment.

## Pre-sale acceptance checklist

- Complete a real customer-owned staging setup with confirmed email delivery and test the owner/employee onboarding, disabled access and password recovery.
- Test on physical iOS and Android devices, including native share/download flows. Test browser emulation is not physical device certification.
- Confirm tax label/rate, invoice legal requirements and any provincial tax requirements; the app applies a single configurable tax rate, not a multi-jurisdiction tax engine.
- Configure database backups, recovery procedures, data retention, company-specific privacy policy and terms, HTTPS hosting and customer support.
- Verify the product name/brand and licensing rights before marketing. Field Invoice Pro is a working product name, not a trademark clearance.
- Decide pricing and licensing. No payments or customer accounts are provisioned or charged by this package.

## Store preparation (V2)
The package has a separate Capacitor project and native app identity. Native release signing, developer accounts, store review and the independent HTTPS domain are not yet configured. The app now offers an account deletion request inside the menu and a public privacy/data-rights page. **The company's responsible administrator must actually fulfill the request**, including account removal, retention of required accounting records, owner transfer if necessary, and communicating completion. Do not claim this manual workflow has been approved by Apple or Google. The current schema references authentication users for historical invoice ownership; before deleting an Auth user, the project administrator must design a retention-preserving archival/removal procedure and validate it on a staging copy. Do not remove accounting records or identity references indiscriminately. App Store and Play Store review require a functional deletion pathway, real privacy contact and test login; completion of this workflow remains a launch gate.
