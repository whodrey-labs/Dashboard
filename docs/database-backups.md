# MongoDB backups

The MongoDB Docker volume is persistent storage, not a backup. The current API is
for a trusted single-user dashboard; authentication and per-user authorization are
required before exposing journals to multiple users.

Run these commands from the project directory. They use the production Compose
file, whose MongoDB volume remains `dashboard_mongodb_data` by default.

## Create and copy a backup

```bash
timestamp=$(date +%Y%m%d-%H%M%S)
docker compose exec -T mongodb mongodump --db dashboard --archive=/tmp/dashboard-$timestamp.archive
docker compose cp mongodb:/tmp/dashboard-$timestamp.archive ./backups/dashboard-$timestamp.archive
```

The copied archive is outside the container. Store a further copy off the Docker
host. The `backups/` directory is ignored by Git.

## Verify the archive

```bash
mongorestore --archive=./backups/dashboard-YYYYMMDD-HHMMSS.archive --dryRun --verbose
```

Confirm the output lists both `dashboard.journals` and
`dashboard.google_connections` when they contain data.

## Restore

Restore only after taking a fresh backup and confirming the target database.

```bash
docker compose cp ./backups/dashboard-YYYYMMDD-HHMMSS.archive mongodb:/tmp/dashboard-restore.archive
docker compose exec -T mongodb mongorestore --db dashboard --archive=/tmp/dashboard-restore.archive
```

`mongorestore` merges by default. Add `--drop` only when an intentional full
replacement has been planned and a verified backup exists.

Never use `docker compose down -v`, `docker volume prune`, or Docker volume
pruning commands for normal deployment or maintenance: they can remove database
data.
