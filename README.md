# Discord Server Importer Bot

## Setup

1. Copy `.env.example` to `.env` and paste your bot token:
   ```
   DISCORD_TOKEN=your_bot_token_here
   ```

2. Install dependencies:
   ```
   npm install
   ```

3. Run the bot:
   ```
   npm start
   ```

## Host 24/7 for free on Railway

1. Go to https://railway.app and sign up (free)
2. Click **New Project → Deploy from GitHub repo** (upload this folder first to a GitHub repo)
3. Set the environment variable `DISCORD_TOKEN` in Railway's Variables tab
4. Railway will run `npm start` automatically — bot stays online 24/7

## Commands

| Command | What it does |
|---|---|
| `/import-server-file` | Upload a `.json` template file to build the server |
| `/import-server` | Paste JSON directly in chat |
| `/preview-server` | Preview what the template will create (no changes) |

### Options for import commands
- `delete_channels` — wipe all existing channels before importing
- `delete_roles` — wipe all existing roles before importing
- `rename` — rename the server to match `server_name` in the JSON
