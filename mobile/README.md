# Falchion People for Android and iPhone

Two small Capacitor apps that open the live HRMS. They are not part of the npm workspaces or the Vercel deployment. A change to the website reaches both at once; a new app version is needed only for the files here.

- `capacitor.config.js`: the address they open (`HRMS_APP_URL` picks another one for tests).
- `www/offline.html`: shown when the site cannot be reached.
- `www/google-sign-in.js`: the phone's own Google sign-in, in place of Google's web script. Android: `MainActivity.java` and `GoogleSignInPlugin.java`. iPhone: `google-script.js` and `GoogleSignInPlugin.swift`.
- `www/open-files.js` with `OpenFilePlugin` (`.java`, `.swift`): opens payslips, documents and reports in the phone's own viewer.
- `www/phone-feel.js`: keeps the clock and battery readable in light and dark, and gives iPhones the light tap at check-in (`TapPlugin.swift`).
- `www/clear-clock.js`: iPhone only. Gives every page the real space around the clock and the bottom bar, and starts
  the sign-in page's logo below the clock.
- Android's Back button asks the page first (`closeTop` in `client/src/lib/phone.ts`), so it closes an open sheet before it leaves the page.

## Android

Needs Node 24, Java 21 and the Android SDK, with its path in `android/local.properties`:

    npm ci
    npx cap sync android
    cd android && ./gradlew assembleDebug

Google sign-in works only when the Google Cloud project of the web client id also has an Android client for
`com.falchionxeniaa.hrms` with the SHA-1 of the certificate that signed the app. A test build made on another
computer has another certificate.

### The version for staff

    cd android && ./gradlew assembleRelease

It is signed with a key kept outside this repository. `android/local.properties` names its settings file:
`signing.settings=C:/.../signing.properties` (with `storeFile`, `alias` and `password`). Without that line the
build is unsigned and will not install. Raise `versionCode` in `android/app/build.gradle` for every new version.
If the key is lost, no update can be installed over the app.

## iPhone

The project was written on Windows, where it cannot be built, so GitHub builds it on its own Macs
(`.github/workflows/iphone.yml`) whenever something in this folder is pushed. That job also opens the app on a
simulated iPhone and keeps pictures of the sign-in page. It signs nothing, so its result cannot be installed.

On 2 January 2027 it built with Xcode 26.6 and showed the live sign-in page. **Nothing after that page has been tried
yet**, so check everything once on a real iPhone: sign in, check in (location), open a payslip, attach a photo,
type in a form (the keyboard must not hide the field), switch to dark mode (the clock must stay readable), and open
the app without internet, then press Try again.

To build it on a Mac of your own you need Node 24 and Xcode 26 or later (Apple takes no uploads from older ones).
Putting it on staff phones needs an Apple Developer account.

1. Google sign-in uses the iOS client in `ios/App/App/Google.xcconfig` (made 2 January 2027 for the bundle
   `com.falchionxeniaa.hrms`, in the project of the web client id). Another company's app needs its own.
2. On the Mac:

       npm ci
       npx cap sync ios
       open ios/App/App.xcodeproj

3. In Xcode choose the target App, then Signing & Capabilities, then your team. Pick an iPhone and press Run.
4. For staff: Product, Archive, then Distribute App (TestFlight is the simplest). Raise the build number
   (`CURRENT_PROJECT_VERSION`) for every upload.

`npx cap sync ios` must be run before the first build: it copies `www` and the settings into the project. Xcode
downloads Google's sign-in package itself. An iPhone may ask for location twice: once for the app, once for the site.
