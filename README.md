# ETH Attendance
School attendance and results app (Firebase Auth + Realtime Database). Static site, deploy the folder to Netlify.

## Setup (one time)
1. Firebase Console > Build > Authentication > enable **Email/Password**.
2. Build > Realtime Database > Create database. Copy its URL into `js/firebase-config.js` (`databaseURL`).
3. Realtime Database > Rules > paste `database.rules.json` > Publish.
4. Authentication > Settings > Authorized domains > add `ethattendance.netlify.app`.
5. Deploy, open the site, click **First time? Create the owner account**. This works only once.
6. Search Console: add the site, submit `https://ethattendance.netlify.app/sitemap.xml`.

## Owner rules
- The first account created through "Create the owner account" becomes the permanent Owner. After that, the database rules reject any other owner.
- Only the Owner can create admins or promote a teacher to admin. Admins cannot change other admins or the Owner.
- Ownership transfer (Users page) needs the Owner's password and a target who is already an active admin. The old owner becomes an admin.
- Re-publish `database.rules.json` after updating.
