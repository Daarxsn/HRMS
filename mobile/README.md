# Falchion People for Android

A small Capacitor app that opens the live HRMS. It is not part of the npm workspaces or the Vercel deployment.

- `capacitor.config.js`: the address it opens (`HRMS_APP_URL` picks another one for tests).
- `www/google-sign-in.js` with `MainActivity.java` and `GoogleSignInPlugin.java`: the phone's own Google sign-in, in place of Google's web script.
- `www/offline.html`: shown when the site cannot be reached.

Build (needs Node 24, Java 21 and the Android SDK, with its path in `android/local.properties`):

    npm ci
    npx cap sync android
    cd android && ./gradlew assembleDebug

Google sign-in works only when the Google Cloud project of the web client id also has an Android client for
`com.falchionxeniaa.hrms` with the SHA-1 of the certificate that signed the app. A test build made on another
computer has another certificate.
