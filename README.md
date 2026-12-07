# CleanCity AI

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and add your Firebase credentials. Keep `.env` private; it is ignored by Git.
3. Run `npm run dev`.

The Firebase web configuration uses `VITE_FIREBASE_*` environment variables. `GEMINI_API_KEY` is optional and is used only by the server.

## Vercel

The Vercel CLI can be installed with `npm install --global vercel`. This app currently runs an Express server and stores SQLite data and uploads on the local filesystem, so deploying it as a fully functional Vercel app requires adapting the backend and using persistent external storage. Configure Firebase values as Vercel environment variables rather than committing them.
