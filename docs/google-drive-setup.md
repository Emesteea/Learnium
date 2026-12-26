# Google Drive setup for Learnium

Phase 5 Batch 1 adds a Drive connection. Phase 5 Batch 2 can publish a complete dataset and sync journal packs. Phase 5 Batch 3 adds recovery snapshots and conflict resolution. After a refresh, Learnium can attempt GIS token-model reauthorisation when Drive was previously connected. The access token stays in memory. If Google requires interaction, Settings asks the user to Reconnect.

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

## What Batch 2 does

- Upgrades IndexedDB to version 4 without dropping version 3 data
- Publishes a complete dataset only after hashes are confirmed
- Restores a remote dataset onto an empty local database
- Stops when both sides already contain data
- Uploads and applies journal packs after join
- Shows open conflicts and both payloads
- Keeps the Help JSON export, which now includes the new sync stores

## What Batch 3 does

- Writes recovery snapshots after a successful reconcile and keeps the latest two valid snapshots
- Recovers from a validated snapshot plus later valid packs when history is missing or corrupt
- Resolves open conflicts with Keep local, Keep remote, or Keep both
- Retries quota, rate-limit, and network failures with bounded backoff
- After refresh, attempts GIS reauthorisation without storing an access token
- Shows Reconnect required when Google needs interaction or reauthorisation fails

## What Batch 3 does not do

- Delete remote data on disconnect
- Provide a restore UI or backup manager
- Migrate Chess Notebook or General Learning Notebook

## Temporary dataset diagnostic

Settings includes Google Drive Dataset Verification (Diagnostic). After Connect in the same browser, Start verification lists `appDataFolder` and downloads the expected identity, snapshot, creating-device, and tombstone files in memory. It checks hashes, formats, dataset ID, schemaVersion 4, and file relationships. It does not write Drive files or IndexedDB, and it does not show the access token.

Local vs Remote Dataset Consistency reconstructs the current remote logical state from the identity, initial snapshot, and later journal and tombstone packs, then compares that state with the local database. The report shows ids, revisions, and counts. It does not export learning content or tokens.
