# Mudaala production backup

This workflow creates an encrypted recovery archive in Dropbox at `/Mudaala Production Backups`. It is manual-dispatchable only while setup and restore testing are incomplete. A weekly schedule should be enabled only after the first verified recovery point and restore drill. The workflow does not write to the production database.

## Required GitHub Actions secrets

Add these under Repository Settings → Secrets and variables → Actions. Add only missing names; never paste secret values into chat or commit them.

- `SUPABASE_DB_URL` — PostgreSQL connection string for the Mudaala Supabase project. Prefer the direct connection string. If the runner cannot reach the direct endpoint, use the Supabase session pooler connection string and its required username/port.
- `SUPABASE_SERVICE_ROLE_KEY` — project service-role key; used only by the runner to read every Storage bucket and object. Never expose it in browser code.
- `DROPBOX_APP_KEY` — Dropbox app key.
- `DROPBOX_APP_SECRET` — Dropbox app secret.
- `DROPBOX_REFRESH_TOKEN` — refresh token for a Dropbox app authorized to write files in the backup folder. The app needs the `files.content.write` scope.
- `MUDAALA_BACKUP_AGE_RECIPIENT` — age public recipient string (starts with `age1`).

`SUPABASE_URL` and the Dropbox destination are already configured as non-secret workflow values. The workflow pins its GitHub Actions to immutable commit SHAs and uses the official Supabase setup action to install CLI `2.122.1` explicitly, so action code and dump behavior do not drift with moving tags.

## Create the encryption key

On a trusted local machine with age installed, run:

```sh
age-keygen -o mudaala-backup-identity.txt
```

Keep `mudaala-backup-identity.txt` offline in a secure password manager or encrypted offline storage. Do not commit it, upload it to Dropbox, or send it in chat. Copy only the public `age1...` recipient printed by `age-keygen` into the GitHub secret `MUDAALA_BACKUP_AGE_RECIPIENT`. The private identity is required to decrypt every archive; losing it makes the archives unrecoverable.

## What is included

- PostgreSQL custom roles, schema, and data dumps, excluding Supabase-managed `auth`, `storage`, and extension schemas as required by the Supabase CLI.
- All buckets, bucket settings, object bytes, object metadata returned by Storage, and per-object SHA-256 checksums.
- An encrypted `.tar.gz.age` archive and a separate checksum file uploaded to Dropbox.

Supabase's documented `db dump` command excludes managed schemas. The archive therefore does not contain the managed Auth schema/configuration or internal Storage tables. The Storage API export separately captures bucket settings, object bytes and listing metadata. Project-level settings, Edge Function secrets, API keys, DNS, and Cloudflare configuration require separate recovery documentation; do not assume this archive restores an entire Supabase project by itself.

## Run and verify

1. Add all six secrets above.
2. Open Actions → `Mudaala encrypted production backup` → Run workflow.
3. Confirm the run completes and both encrypted archive and `.sha256` file appear in `/Mudaala Production Backups`.
4. Download the archive and checksum from Dropbox. Verify the checksum with `sha256sum -c mudaala-production-backup-<timestamp>.tar.gz.age.sha256`.
5. Decrypt on a trusted machine using the private identity: `age -d -i mudaala-backup-identity.txt -o mudaala-production-backup.tar.gz mudaala-production-backup-<timestamp>.tar.gz.age`.
6. Extract into a temporary directory and verify `backup/SHA256SUMS` with `sha256sum -c SHA256SUMS` from inside the extracted `backup/` directory.
7. Perform a restore drill only against a disposable, isolated PostgreSQL/Supabase environment—not production. Confirm schema objects, representative row counts, custom roles/policies, and representative Storage objects/checksums.

## Important status rule

A successful workflow upload proves an encrypted archive reached Dropbox; it does not prove the archive can restore a Supabase project. Priority 1 is complete only after checksum verification and an isolated restore drill. No retention deletion is configured, so existing Dropbox backups are not removed.
