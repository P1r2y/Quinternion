# Quinternion server

[简体中文](QUICKSTART.zh-CN.md)

One server can host several teams and books. Each book has its own address, access code, database, and backups. The admin page defaults to English. Switch languages in the header.

## Start

- **Windows** — Extract the server ZIP and open `Start.cmd`. It uses Node.js 24+ if installed. Otherwise, it asks once to download and verify a portable Node.js 24.19 runtime in `.runtime/`. Keep the window open.
- **Linux** — Point a domain at the host, install Docker Compose v2, and make ports 80 and 443 available to Caddy. Run these commands in the server folder with your own domain.

```sh
sh deploy.sh sync.example.com
curl -fsS https://sync.example.com/health
```

## Invite writers

Open [local admin](http://127.0.0.1:8787/admin) on Windows or `https://sync.example.com/admin` on Linux. Sign in with `admin.key` or `QUINTERNION_ADMIN_TOKEN` from `.env`. Keep the admin code private.

Use the default book immediately, or create a team and add books. Copy the selected book’s address and access code. Share both privately with its writers. Use HTTPS for other devices. A loopback address works only on the server computer.

| Example address | Book |
| --- | --- |
| `https://sync.example.com` | Default book |
| `https://sync.example.com/north` | North’s main book |
| `https://sync.example.com/north/notes` | North’s notes |

In **Collaborate → Cloud**, connect with that address and code. Choose **Upload** once on the device with the manuscript. Other writers check the title and choose **Join**.

## Maintain

Use **Admin** to review devices, pause access, back up a book, or check the server’s own signed update feed. Start with `node start.mjs` when launching manually.

For a direct Node deployment, run `node backup.mjs` in the server directory. For Docker, run the commands below from the Compose directory. The snapshots include hosted images. Back up the team registry, the snapshots and your original keys or `.env` somewhere private.

```sh
docker compose exec -T sync node backup.mjs
docker compose cp sync:/var/lib/quinternion ./private-backup
```

Stop the server before restoring. For Node, replace the team, book, and snapshot path below. The default IDs are `default` and `main`.

```sh
node restore.mjs north notes /path/to/snapshot.sqlite3
```

For Docker, use a snapshot already in the volume.

```sh
docker compose stop sync
docker compose run --rm --no-deps sync node restore.mjs north notes /var/lib/quinternion/teams/north/notes/backups/SNAPSHOT.sqlite3
docker compose up -d
```

After a restore, export pending drafts on every device, then leave and rejoin the book. Older revisions cannot overwrite the restored copy.
