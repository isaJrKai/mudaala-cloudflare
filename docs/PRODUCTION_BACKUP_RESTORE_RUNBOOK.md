# Mudaala production backup and restore runbook

## Status and safety boundary

This runbook is for the founder/authorized operator to produce and verify a protected backup. It does not claim that a production backup has already been taken. Never restore into the production project as part of a drill.

Check the current Supabase organization plan and the project's backup settings before relying on provider-managed backups. Do not assume a daily backup or point-in-time recovery is available; verify the feature, retention window, and restore eligibility in the Dashboard before relying on it.

**Do not put database dumps, Storage objects, connection strings, passwords, API keys, or encryption private keys in Git, GitHub Actions logs/artifacts, chat, or an unencrypted shared folder.** Do not enable paid infrastructure without founder approval.

## What must be protected

1. Application PostgreSQL database: application schemas/data, policies, functions/triggers, and relevant roles. **Important:** `supabase db dump` excludes Supabase-managed schemas such as `auth` and `storage`; this logical export does not, by itself, back up authentication users/sessions or Storage metadata.
2. Supabase Storage object bytes, separately from the database. The database contains object metadata, not the actual uploaded photos.
3. Recovery instructions and non-secret configuration needed to rebuild the application (already represented in the repository and provider dashboards).

A successful application-database restore alone is not a complete Mudaala recovery drill. Authentication records/configuration and Storage object bytes require separately verified recovery paths.

## Before the first production export

- Confirm the project ref and environment in the Supabase Dashboard. Use the production project's **Connect** panel to obtain a database connection string.
- Confirm there is an approved encrypted off-site destination with restricted access and a retention policy. If no destination is approved, stop after the local encrypted export and do not call the off-site gate complete.
- Install a current Supabase CLI, Docker, PostgreSQL client tools, and an encryption tool such as `age`.
- Store the database URL and encryption private key in a password manager or secret manager. Do not paste either into a terminal transcript that will be shared.
- Create a private working directory and ensure it is excluded from cloud sync and Git.

## Create an encrypted logical database export

Run this from a trusted workstation, with `DATABASE_URL` set securely in the shell environment to the production connection string. Set `BACKUP_DIR` to a private local directory outside the repository and outside cloud-sync folders. Do not use the application's restricted runtime credential if it cannot read all required backup data; use a separately authorized database credential with only the access needed for export.

```bash
set -euo pipefail
umask 077
: "${DATABASE_URL:?Set DATABASE_URL securely before continuing}"
: "${AGE_RECIPIENT:?Set AGE_RECIPIENT to the approved backup recipient's public age key}"
: "${BACKUP_DIR:?Set BACKUP_DIR to a private directory outside the repository and cloud-sync folders}"
mkdir -p "$BACKUP_DIR"

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
archive="$BACKUP_DIR/mudaala-db-backup-$stamp.tar.gz.age"

supabase db dump --db-url "$DATABASE_URL" --role-only -f "$workdir/roles.sql"
supabase db dump --db-url "$DATABASE_URL" -f "$workdir/schema.sql"
supabase db dump --db-url "$DATABASE_URL" --use-copy --data-only -f "$workdir/data.sql"

tar -C "$workdir" -czf "$workdir/mudaala-db-backup.tar.gz" roles.sql schema.sql data.sql
age -r "$AGE_RECIPIENT" -o "$archive" "$workdir/mudaala-db-backup.tar.gz"
sha256sum "$archive" > "$archive.sha256"
printf 'Encrypted archive: %s\nChecksum file: %s\n' "$archive" "$archive.sha256"
```

The CLI dump is a **partial logical application-database export**, not a full Supabase project backup. Current Supabase documentation states that `supabase db dump` excludes Supabase-managed schemas including `auth` and `storage`. Therefore, do not describe this archive as containing Auth users/sessions, Storage metadata, or file bytes. Establish and test a separate, provider-supported recovery path for those systems before calling the overall platform recoverable.\n\nThe script leaves only the encrypted archive and checksum in `BACKUP_DIR`; its temporary plaintext files are removed when it exits. Verify the archive and checksum exist. Upload **only** the encrypted `.age` file and checksum to the approved off-site destination. Confirm the upload completed and verify the checksum against the uploaded bytes. Keep the decryption private key separate from the backup destination. Record the timestamp, project ref, CLI version, checksum, destination, and operator in the private operations log—not secrets or row contents.

This command creates a logical database export. It does not back up Storage object bytes.

## Storage object backup

Use an approved method supported by the project's configured Supabase Storage access. Supabase documents the Storage CLI commands and an optional S3-compatible endpoint; the S3 protocol must be enabled and its access credentials generated in the Dashboard before an S3 client can use it. Keep any generated S3 credentials private. See [Supabase: Download Objects](https://supabase.com/docs/guides/storage/management/download-objects) and [Supabase: Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore). Copy object bytes and required bucket/access metadata to the approved private destination. Keep private credentials out of logs and never change the existing bucket's public/private setting as part of a backup.

After copying, compare bucket names, object counts, total bytes, and per-object checksums where the chosen transfer method supports them. Verify a small sample can be accessed from the backup destination without changing or deleting production objects. If no safe destination or supported authenticated copy method is available, document this as an open blocker; do not claim photos are backed up.

## Restore drill — disposable target only

- Use a **local disposable Supabase stack or another isolated test target** with a compatible PostgreSQL/Supabase version and required extensions. Do not use the production project, production connection string, or a live customer account as the restore target.
- Download the encrypted database archive from the off-site destination; verify its checksum before decryption.
- Decrypt into a private temporary directory. Restrict file permissions and ensure the plaintext files are removed after the drill.
- Follow the current Supabase platform-to-local restore instructions for the installed CLI/version. Restore roles, schema, and data into the disposable target, resolving only documented version/extension incompatibilities. Never work around an error by disabling production protections.
- Run read-only verification against the restored target:
  - expected public application tables and migrations are present;
  - schema, indexes, constraints, RLS policies, grants, functions, and extensions are present;
  - key-table row counts match the source snapshot where comparison is available;
  - representative application records can be read in the isolated target;\n  - the separately approved Auth recovery method has been exercised and its completeness/limitations recorded;
  - Storage bucket metadata and backed-up object counts/checksums match the recorded snapshot.
- Do not print private row contents, emails, phone numbers, tokens, or object paths in logs. Do not connect the restored database to the live Worker.
- Remove the disposable target and plaintext temporary files after recording pass/fail evidence and any blockers.


## Supabase-managed schema boundary — verified 2026-11-27

The Supabase CLI reference for `supabase db dump` states that the command excludes Supabase-managed schemas, including `auth` and `storage`. This runbook's SQL export therefore covers the application database only. It must not be described as a complete user-account backup or as including Storage metadata/files. See [the CLI dump reference](https://supabase.com/docs/reference/cli/supabase-db-dump) and [the platform restore guide](https://supabase.com/docs/guides/self-hosting/restore-from-platform). A separate supported Auth recovery method is a prerequisite to closing the production recovery gate.

## Completion criteria

The production recovery gate is complete only when all of the following are evidenced:

- [ ] Encrypted logical export created from the intended production project.
- [ ] Encrypted database backup copied to an approved off-site destination and checksum verified.
- [ ] Storage object bytes backed up separately; counts/bytes/checksums verified.
- [ ] Database archive successfully restored to a disposable isolated target.
- [ ] Schema/security structure and key-table counts verified against the source snapshot.\n- [ ] Supabase Auth users/identity records have a separately verified, supported recovery path; the CLI dump above is not sufficient.
- [ ] Storage restore/sample-object checks pass.
- [ ] Timestamp, tool versions, destination, checksum, restore duration, results, and unresolved limitations recorded without secrets.

The CI logical dump/restore test is useful regression evidence, but does not satisfy these production-data criteria.
