# LMS Offline Lecture Sync

A Next.js Progressive Web App that connects to Moodle, discovers lecture PDFs, and stores them in browser OPFS for offline reading.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Moodle must be reachable from the Next.js server. Production deployments must use HTTPS.

## Deploy to Vercel

Import this repository into Vercel and deploy it as a Next.js project. No database, Redis instance, object storage, environment variable, or other external service is required.

## Architecture

- Moodle credentials are submitted once to a server route and are never persisted.
- Moodle cookies stay inside an encrypted, authenticated HTTP-only cookie. The stateless session works across Vercel serverless instances without a shared session database.
- Dexie/IndexedDB stores courses, metadata, queue state, and reading progress.
- OPFS stores complete PDF binaries.
- The application owns and processes its persistent download queue in the browser. Pending, paused, interrupted, and failed work survives refreshes.
- The service worker caches the application shell. Downloads run only while the app is open.

All downloaded files and application data remain in each user's browser. Clearing the site's browser data also clears the offline library.
