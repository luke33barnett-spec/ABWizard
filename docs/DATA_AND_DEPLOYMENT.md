# Data, backup and deployment

## Where the data is

Pitches, player merges, notes, saved reports and settings are in this browser's IndexedDB, on this computer. Nothing is uploaded. That means:

- **Storage belongs to one exact web address.** Your production address, a preview address and `localhost` each have their own separate data. Data does not follow you to another address, browser, profile or computer.
- Private windows forget everything when closed. Clearing site data deletes it.
- Being signed in to Vercel decides who can open the site. It has nothing to do with the data. A fresh browser asks for the Vercel sign-in, then shows an empty app until you import files or restore a backup.

## Upgrading from version 1

Open version 2 **at the same address** as version 1. It copies your saved data into the new format and says so. Nothing is imported again.

The version 1 copy is not changed. If you roll back, version 1 opens with the data it had. Files imported after the upgrade are only in version 2. "Delete all pitch data" on the Data page removes both copies, after you type DELETE.

If saved data cannot be read, the app says so and blocks importing, so it cannot be overwritten. You can download the saved copy from that screen.

## Backup and restore

**Data → Import and backup → Export backup** saves one `.abw` file with the pitches, merges, notes, saved reports and settings. On the other computer, open the app and choose the file under **Restore**. The file holds real player data, so store and send it the way you would a scouting report. Git ignores `.abw` and `.csv` files in this repository.

Export a backup after each import. It is the only copy outside the browser.

## Running locally

Node.js 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. No environment variables are needed.

## Deploying on Vercel

The app needs no environment variables, functions or paid features.

1. **Preview (optional).** Automatic deployments are off for the `abwizard-v2-overhaul` branch in `vercel.json`. Remove the `git` entry and push to get a preview. A preview is a different address, so it starts empty. Version 1 has no backup export, so import CSV files there or use the demo data.
2. **Production.** Merge the branch into `main`. Vercel builds it with the settings you already have. Your data is there because the address is the same.
3. **After it works.** Delete `GEMINI_API_KEY` and any other AI variables from Settings → Environment Variables, and delete the key in Google AI Studio. Version 1 still needs them until version 2 is live.

To go back, use Instant Rollback in Vercel, or redeploy the earlier commit.

Keep Deployment Protection on. The site itself holds no player data, but there is no reason for it to be public.
