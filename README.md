# Steel Rock Invoice — Standalone iPhone & Android

Steel Rock Energy Services Ltd. invoice editor, with separate local records on each phone or computer. **No employee logins, employer dashboard, Supabase integration or automatic synchronization.**

## Open the app

**iPhone/iPad:** https://celder60-ship-it.github.io/STEEL-ROCK-INVOICE-/

Open in **Safari**, select **Share → Add to Home Screen**, then **Add**. If you used an earlier version, reopen/refresh Safari and the installed Home Screen app to load the latest assets. This web app needs no Apple signing or App Store account.

**Android APK:** GitHub **Actions → Build Android APK** produces a downloadable ZIP artifact. Extract the `Steel-Rock-Invoice-APK` and install the APK. Android uses the same offline web files embedded inside a standalone native WebView app.

**Native iOS source:** GitHub **Actions → Build Steel Rock iPhone IPA (unsigned)** generates an unsigned IPA and Xcode source. Installing the native IPA on an iPhone requires valid Apple signing. The Safari Home Screen version above is the simple installation option.

## Employee name on saved invoices

Enter the **Employee name** in the left-side Employee panel before saving an invoice. Each saved invoice bubble displays **Employee: [name]** under its invoice number, customer and amount. A name is required for new saves; existing older invoices without a name appear **Unassigned** until opened, named and resaved.

The employee name is retained on each invoice and included in exported JSON backups. New invoices use the name most recently entered on that device. Opening an older saved invoice restores the name recorded on that invoice.

## Features

- Original fully editable Steel Rock Letter-size invoice layout, company logo and pumpjack watermark.
- **5% GST**, with **no PST**, plus the 15% automatic fuel surcharge tied to the first billable line.
- Editable customer/job/site/company details, invoice number, rows and descriptions.
- Save, reopen, duplicate and delete invoices; remove or add individual line items.
- PDF export for the single Letter-size invoice page, 300-DPI **PNG** image export and printing.
- On iPhone Safari, **Save Image / Photos** opens the native share-sheet flow or an image preview for saving to Photos.
- JSON **Export backup** and **Import backup** to copy records between devices.

## Offline privacy and backups

All invoices are saved to **this device's local storage only** (`field-invoice-v1`). No employer or cloud account is configured; there is no automatic delivery to another phone or office. A link by itself cannot let someone else see your saved invoices. Use PDF/PNG export to send a finished document or JSON Export backup to move editable records to another device.

**Back up before uninstalling the app, clearing Safari data, changing phones or upgrading an Android APK.** Data in the iPhone Safari/Home Screen version and the unsigned native iOS app lives in separate storage containers.

Existing locally saved invoices are kept when this update removes team syncing. Invoice properties added by previous releases, such as original employee name and cloud metadata, may remain in existing local records but are **not used to contact any server**.

## GST note for previous invoices

Earlier app versions used a PST display. This standalone app continues the already-requested GST change: calculations and new PDF/PNG exports use **GST 5%**. Reopening older invoices may show GST in place of their previous tax label. Check past invoices carefully before resending them or using them for tax reporting.

## Development and verification

The GitHub Actions invoice smoke test checks calculations, **employee name on saved invoice cards**, PDF/PNG exports and iPhone image sharing. The Android and native iPhone builds can be found under Actions in the repository. The existing Timesheet project is independent of this invoice-app change.

**Unused backend:** A separate Supabase project was created during development, but the invoice app no longer references it. The project has not been deleted by this source-code change; at the last database check it contained no Auth users and no invoice records.
