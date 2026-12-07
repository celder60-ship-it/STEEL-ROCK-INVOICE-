# Steel Rock Invoice — Phone Login & Shared Team Library

Steel Rock Energy Services Ltd. employee invoice app for iPhone, Android, and computers.

## Use the app

**iPhone, Android web, PC:** https://celder60-ship-it.github.io/STEEL-ROCK-INVOICE-/

On iPhone Safari: **Share → Add to Home Screen**. Installable Android APK builds and unsigned native iPhone IPA are under GitHub Actions. The native IPA still needs Apple signing.

The app does **not** have a separate employer dashboard.

## Phone number and SMS sign-in

The shared-invoice login uses **mobile phone number + a six-digit text message code**, without requiring an email address or password.

1. An administrator first approves the employee's **name and mobile number** in `private.steel_rock_phone_allowlist` in the secure Supabase database. Phone numbers must be in E.164 international format (e.g. Canadian `+1...`).
2. The employee opens **SHARED TEAM INVOICES**, enters their mobile number, and taps **Text me a sign-in code**.
3. Supabase sends a one-time verification code if **Phone authentication and an SMS provider** are enabled.
4. The employee enters the six-digit code and taps **Verify & sign in**. After Supabase confirms the phone number, the server activates the employee's own profile **only if the number was preapproved**.
5. Authorized employees see the shared invoice library and can save their invoices to it. Others' invoices can be viewed, printed or exported, but only the creator can edit/delete their own invoices.

Approval is verified by a database trigger and RLS. Public signup or proving control of a random phone number **does not** grant team access.

### SMS provider configuration required

Phone sign-in requires additional account setup, which is **not completed by changing the app code**:

- Open [Supabase Authentication → Providers](https://supabase.com/dashboard/project/snubtbbtvrxkpqxzydva/auth/providers), select **Phone**, and enable it.
- Connect a supported SMS provider such as **Twilio, MessageBird or Vonage**, supplying its credentials only in Supabase's private Dashboard settings. **Never publish SMS credentials or service-role keys in GitHub or the mobile app.**
- Set appropriate SMS sending quotas, rate limits and CAPTCHA to reduce abuse and SMS charges. Provider SMS delivery **can have charges**. Confirm the provider's terms and costs before enabling.
- Approve employee numbers privately in `private.steel_rock_phone_allowlist`. See the example in [supabase/phone_otp_employee_access.sql](supabase/phone_otp_employee_access.sql). No real phone numbers are committed to this repository.

**Current rollout status:** The app and database have phone-OTP code and the verified-number approval mechanism, but at the last check there were **zero approved phone numbers and zero Auth users**. The previously prepared email invitation was retired. Live text-message delivery has **not been verified** and requires a configured SMS provider and approved real employee number. Automated OTP tests use simulated server responses; they do not send SMS.

### Shared invoice saving

- Press **Save invoice** when signed in to store it locally and attempt a shared cloud save.
- Newly uploaded invoices get a unique sequence number from the server.
- Press **Refresh shared invoices** to retrieve teammates' invoices. The shared list is searchable by employee, customer and invoice number.
- The **Upload local invoices** button migrates older saved invoices after a confirmation prompt. Old local numbers may be replaced by server-assigned numbers.
- If disconnected or the SMS service is not configured, the local invoice editor remains usable. Saved invoices are stored in the current phone's local storage and **are not automatically shared** until a successful cloud upload.

## Retained invoice features

- Original Steel Rock invoice print layout, logo and pumpjack watermark.
- **Employee name** on each saved invoice bubble.
- **5% GST instead of PST**, plus automatic 15% fuel surcharge.
- Editable invoice lines, customer/site details, print, save, duplicate and delete.
- Letter-size PDF export, high-resolution PNG image, iPhone Share / Save to Photos.
- Local JSON backup and restore.

## Data safety

Invoices are still cached locally on the phone, even if syncing is temporarily unavailable. Back up before deleting the app, changing phones or clearing Safari data. Do not share phone OTPs with coworkers or administrators.

The independent **Timesheet** app is unchanged. The separate **Employer Dashboard** remains removed.
