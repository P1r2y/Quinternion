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

## Per-book controls

Select a team and book at `/admin`. Open **Edit limits** or select a usage indicator. Changes take effect for that book immediately. The table icon opens a paginated comparison of the team's books. The Device and Activity tabs show connected devices and recent administrative actions.

| Control | Default | Range |
| --- | --- | --- |
| Simultaneous devices | `QUINTERNION_MAX_MEMBERS` or 64 | 1–128, in join order. Idle seats expire after 40 seconds |
| Combined transfer | Unlimited | Daily or monthly, up to 1 PiB. Periods begin at midnight UTC |
| Book size | 150 MiB | 1 B to 150 MiB, including revisions and Trash |
| Image file size | 4 MiB | 1 B to 4 MiB, measured on the incoming WebP |
| Image storage | 512 MiB | Up to 1 TiB, including thumbnails. Off blocks uploads |
| Unique images | Unlimited | 1–1,000,000 or unlimited |

Transfer includes admitted request bodies and successful response bodies on the authenticated collaboration API, measured after any compression. This includes image traffic and long polling. It excludes admin traffic, error responses and transport overhead. Uncapped counters are batched for up to one second. Usage can differ from provider billing.

At capacity, sync and image requests must identify an admitted device. Older clients may omit the device ID for some image requests. Leave one seat available for those clients or upgrade them.

Lowering storage limits preserves existing data. Oversized books can still be read and reduced. Restoring defaults keeps the usage counters. Restoring one book leaves administration data unchanged.

## Maintain

Use **Admin** to review devices, pause access, back up a book, or check the server’s own signed update feed. Start with `node start.mjs` when launching manually.

For a direct Node deployment, run `node backup.mjs` in the server directory. For Docker, run the commands below from the Compose directory. The snapshots include hosted images. Back up the team registry, the snapshots and your original keys or `.env` somewhere private.

```sh
docker compose exec -T sync node backup.mjs
docker compose cp sync:/var/lib/quinternion ./private-backup
```

For a complete migration, retain the backup of `management.sqlite3` alongside `library.json`, book snapshots and keys. The backup command includes a consistent management snapshot. Restore that copy only with the server stopped and avoid mixing database and WAL files from different runs.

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
