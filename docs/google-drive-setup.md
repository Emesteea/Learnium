# Google Drive setup for Learnium

Phase 5 Batch 1 adds a Drive connection only. Learnium can authorise Google Drive, keep the access token in memory, and read the hidden `appDataFolder`. It does not create a dataset, upload learning data, download learning data, or sync.

Drive authorisation is not a Learnium account.

## Owner configuration

1. Create or select a Google Cloud project and enable the Google Drive API.
2. Configure the OAuth consent screen. Add only this scope:

   `https://www.googleapis.com/auth/drive.appdata`

3. Create an OAuth client of type **Web application**.
4. Add authorised JavaScript origins with scheme and host only, no path:
   - `https://emesteea.github.io`
   - `http://localhost:5173`
   - `http://localhost:4173` if preview is used
5. Copy the public client ID. Do not put the client secret in this repository, GitHub Pages, or the JSON export.
6. For local development, set `VITE_GOOGLE_CLIENT_ID` in an uncommitted `.env.local` file. See `.env.example`.
7. For GitHub Pages, add a repository variable named `VITE_GOOGLE_CLIENT_ID`. The deploy workflow reads that variable when it is present. If it is absent, the live Settings page shows that Drive is not configured, and local Learnium still works.
8. While the consent screen is in Testing, add the Google accounts that will use Connect as test users.

## What Batch 1 does

- Loads Google Identity Services from `https://accounts.google.com/gsi/client`
- Requests only `drive.appdata`
- Connect, Disconnect, and Reconnect from Settings
- Lists `appDataFolder` and reports whether a Learnium dataset identity file is visible
- Leaves IndexedDB at version 3
- Leaves the Help JSON export unchanged

## What Batch 1 does not do

- Create or modify dataset, snapshot, device, journal, or tombstone files
- Upload or download learning data
- Apply remote journals
- Add IndexedDB version 4, `syncOutbox`, `syncConflicts`, or `appliedRemote`
- Persist resumable upload URIs
- Resolve conflicts

Those items belong to later Phase 5 batches.
