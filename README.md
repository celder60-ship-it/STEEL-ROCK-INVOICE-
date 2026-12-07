# Steel Rock Invoice — Employee ID & Access Code Login

Steel Rock Energy Services Ltd. **web-only** invoice app that opens in a browser on **Android phones, iPhones, tablets, laptops and desktop PCs**. All employees use the same website, with a shared team invoice library and Employee ID/access-code logins. Employees **do not need email addresses or phone numbers**. **No APK or native iPhone app is built or distributed.**

## Web app links

- **Employee invoice app:** https://celder60-ship-it.github.io/STEEL-ROCK-INVOICE-/
- **Protected employee ID/code generator:** https://celder60-ship-it.github.io/STEEL-ROCK-INVOICE-/admin/

**Open the same URL on any device.** On Android, use Chrome or another modern browser; on iPhone/iPad, use Safari; on a PC, use Chrome, Edge, Firefox or Safari. There is **nothing to download or install**. Optional: add the webpage to your phone's Home Screen (Safari: Share → Add to Home Screen; Chrome: menu → Add to Home screen) for convenient access. The web app is deployed through GitHub Pages and is available on mobile and desktop.

## Employee invoice bubbles

After signing in to the main app, the **SHARED TEAM INVOICES → EMPLOYEES** section shows large, tappable circular employee bubbles. The first bubble is **All employees**. Each linked employee has their own bubble with initials, full name, and a count of invoices they uploaded to the shared library.

- Tap an employee bubble to see **only that employee's saved shared invoices**.
- Tap an invoice in their filtered list to open the original document. Other employees' invoices stay **view-only**; printing and PDF/PNG exports remain available. Only the creator can edit/delete their shared invoice.
- Newly linked employees appear with **0 invoices** before their first saved upload. If an employee is later disabled, their historical invoices can still appear under that creator for audit/reference.
- Tap **All employees** to return to everyone's invoices; search remains available. Refresh updates both the linked employee bubbles and shared invoices.
- **Local-only invoices on a different phone do not appear in the shared bubbles.** Each employee must sign in and successfully save/upload their invoices to the shared team library. Use **Upload local invoices** for older phone-only records.
- On sign-out the team invoice list and linked employee bubbles disappear, preventing logged-out browsing.

The linked employee directory uses an RLS-protected, column-limited read of **active display names and user UUIDs only**. Employee ID login names, access codes, administrator secrets and phone/email information are not exposed through the employee bubbles.

## How to generate an employee login

1. Open the **protected code generator** link above. Unlock it with the private **administrator code** supplied separately to the project's administrator. **Never include this manager code in messages sent to employees.**
2. Enter an employee's real name and choose **Generate Employee ID & Code**.
3. The generator creates a unique ID like `SR-XXXXXXXX` and a randomly generated 20-character access code, shown in five groups of four characters. The code is shown **only during creation or reset**, not again in the employee list.
4. Tap **Copy employee login message** to copy the employee's name, their ID, their private access code, and the employee web app link. Send that message only to the intended employee.
5. The employee opens the main app, enters the ID and code under **SHARED TEAM INVOICES**, and signs in. Their invoices can then be saved to the secure shared team library.

After entering the private administrator code, the manager page displays an **all-employees shared-invoice summary**: count of uploaded team invoices, total billed before GST (CAD), and total billed including 5% GST (CAD). These are invoiced amounts, **not payments collected**. The total includes historical invoices from disabled employees, excludes offline/local-only drafts, and does not display a misleading amount if any invoice has invalid pricing. The summary is fetched on demand from the existing administrator-code-protected server function; employee login pages never receive the aggregate.

The manager page also lists employee IDs, permits **Disable/Enable account**, and lets the administrator **Reset access code** for a lost or compromised code. Old code stops working for **new sign-ins** after a reset; a device already signed in may remain active until its session expires. Disabling the employee immediately prevents shared invoice access through the database rules. The administrator can also rotate the manager code using the security section of the generator page.

## Credentials and security

The manager code is generated privately and stored on the server as a SHA-256 hash, not as readable plaintext. Do not store it or employee access codes in GitHub, screenshots, shared messages, or public links.

Each employee ID corresponds to a separate Supabase Auth account with an **internal, non-deliverable identifier** used solely by Supabase authentication. The app never needs or requests the employee's real email or phone. The strong access code is the account's password. Auth handles credential verification and provides per-employee sessions.

The server-only Edge Function is `steel-rock-staff`, with source in `supabase/functions/steel-rock-staff/index.ts`. It uses a secret service credential **only on Supabase servers** for account creation, disabling, resetting, and listing users; the public webpage uses only the project publishable key. The Edge Function requires the manager code on every management action. Its JWT gateway check is disabled because it validates the independently secured administrator code inside the function. Without the administrator code, it cannot generate or manage accounts.

The employee directory and manager-code hash tables have **RLS enabled** and no grants to public/anonymous/normal authenticated users. The existing Steel Rock invoice table uses RLS to permit active employee accounts to **read team invoices**, while only the original invoice creator can edit or delete their invoice. A plain web link does not grant invoice access.

The manager code can be rotated from the generator at any time. Keep it in a password manager and do not share it with employees. For accounts created with an earlier SMS/email flow, use a reviewed migration; this project had zero active Auth users and zero shared invoices before the switch, so the old unused SMS approval setup was retired.

## Invoice features preserved

- Full editable invoice layout, business details, logo, pumpjack watermark.
- Employee name on every saved invoice bubble.
- **5% GST instead of PST** and automatic 15% fuel surcharge.
- PDF Letter-size export and high-resolution PNG export.
- iPhone **Save Image / Photos** workflow.
- Local save, reopen, delete, duplicate, line editing, JSON backup and restore.
- Shared team invoice list with searching by employee name, customer or invoice number, and read-only access to invoices created by others.

## Shared invoice date order

The **SHARED TEAM INVOICES** list is explicitly sorted **oldest to newest by the original invoice date**, not the time an employee uploaded or edited the record. The date is displayed on each invoice card and a date-range indicator shows which numbers begin and end the displayed list. Employee bubbles use the same chronological order, and the app's separate **Saved on this device** list also shows dates and distinguishes shared copies from local-only records.

For the 15 imported Cody Elder invoices, the date/number sequence is **November 16, 2026 = 03959** through **December 6, 2026 = 03973**; subsequent newly created shared invoices follow the server sequence starting at **03974**. If you see an old order on any phone or PC browser, **reload the webpage, then tap Refresh shared invoices**. The client cache is updated with this release. Previously printed PDFs or old local-only records are not silently renumbered.

## Corrected historical invoice numbering

A reverse-order upload of 15 existing invoices temporarily assigned the newest invoice the lowest number. On December 6, 2026, the shared database numbering was corrected by **invoice date in chronological order**, without deleting or duplicating invoices:

- **November 16, 2026:** 03959 (earliest in the uploaded set).
- **December 5, 2026:** 03972.
- **December 6, 2026:** 03973 (most recent in the uploaded set).
- **Next shared invoice:** 03974.

The other 12 invoices retain their original work dates and are numbered sequentially between those endpoints. The server sequence was not reset or reused, and invoice version numbers were incremented to protect against stale edits.

Use **Refresh shared invoices** to update synced invoice copies in the phone's **Saved on this device** list. Unsynced local changes and local-only invoices are preserved. If an older invoice is open with unsaved changes, back it up and reopen the corrected invoice from the shared list before editing it again. Once the shared list loads, new blank invoices start at the next available number.

Previously printed or downloaded PDFs/PNGs cannot be renumbered automatically. Export a revised copy if an older invoice was already sent.

## Offline and data safety

An invoice can be saved locally when offline, but shared team upload and login require internet. If an upload fails, the app keeps the local draft and indicates a pending upload. Signed-in employees can use **Upload local invoices** to move existing records into the team database; new cloud invoice numbers may replace old local numbers.

**Back up invoices before uninstalling or clearing app data.** The old local records are preserved by this upgrade. The separate employer dashboard stays removed; the independent Timesheet project is unchanged.

## Verification

GitHub Actions browser tests cover login-code validation, approved/disabled access, shared invoice attribution, PDF/PNG exports, and the protected employee generator. Real live administrator account creation must also be verified against Supabase Auth after first use. No phone SMS provider is needed.

## Web-only publishing policy

Only the **Publish Steel Rock Web App (Mobile and PC)** GitHub Pages workflow and the web-based invoice tests are maintained for Steel Rock Invoice. Automatic and manual Android APK and native iPhone IPA workflows for **the invoice app** have been removed. Older downloaded APK/IPA files may still exist outside this repository, but are no longer updated or required; use the web link above. The independent Timesheet project is unchanged.
