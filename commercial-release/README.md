# Field Invoice Pro — native release project
This project uses a separate native app ID `com.fieldinvoicepro.app` and only the independently packaged web directory. It never loads the original website as a remote app URL.

## Build
- Install Node 22+, Android Studio/JDK 21 or Xcode on a Mac.
- Run `npm install`, then `npm run prepareWeb`. In a downloaded package containing `web/` beside this folder, set FIELD_PRO_WEB_SOURCE to that directory.
- Run `npx cap add android` and `npx cap add ios` once. Run `python -m pip install Pillow` then `python make_icons.py` and `npx capacitor-assets generate` to install the Field Invoice Pro icons. Run `npx cap sync` after changing assets.
- Android: `cd android && ./gradlew assembleDebug bundleRelease`. Debug APK is for internal testing only. Sign the release AAB with the developer's upload key and enroll in Play App Signing.
- iOS: `npx cap open ios`; configure unique bundle ID, development team and distribution signing in Xcode; archive and upload through App Store Connect. The CI simulator build is unsigned and is not an installable iPhone IPA.
- Web: host the commercial-only web assets on an independent HTTPS origin. Do not deploy under the original app's domain. Configure the customer's auth verification Site URL to that independent web origin.
- Review platform-specific privacy manifests, native runtime permissions, privacy declarations, Data Safety, legal contact, user deletion request fulfillment, real test accounts, physical phones and app-store guidelines. No submission or acceptance is implied by compilation.
