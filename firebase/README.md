# Firebase configuration

- `firestore.indexes.json`: composite indexes the Firestore backend needs. **The emulator does not
  enforce indexes; production does**, and a query without its index fails there with
  `FAILED_PRECONDITION`. Every ported query that combines a filter with `orderBy`, or a range on
  one field with equality on another, must be added here in the same change.
  Deploy with `npx firebase-tools@15.40.0 deploy --only firestore --project <project-id>`.
- `firestore.rules`: refuses all direct access. Only the API reaches the data, through the Admin SDK.
- `firebase.json`: also configures the local emulator. Run it from this folder:
  `npx -y firebase-tools@15.40.0 emulators:start --only firestore --project demo-hrms`
  (firebase-tools 16 needs Java 25; 15.40.0 works with Java 21).
