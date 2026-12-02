# CRM Softphone v2.17 — protected snapshot

Created: 2026-11-30T15:57:21+05:30 (Asia/Kolkata).
Softphone: v2.17. Main CRM package at capture: 2.5.1448 (reference only).
Archive: CRM-Softphone-v2.17.zip. Sources: 95; ZIP entries: 96.
Archive SHA-256: 6ae0f956bb4d98bb3ee87d4af2f3b3636e187e302a985e075e9e395abe2b3aea.

## What this backup contains

The current Softphone components, header launcher and shared CRM wiring reference, Plivo routes/helpers, consultation/incoming/recovery logic, hold/ringtone audio, regression tests, schema references and dependency/configuration references. See BACKUP_MANIFEST.json for every source path, category, byte length and SHA-256. It captures the approved current on-disk implementation, including pre-existing shared-file edits; it is not a standalone full-CRM installation or database backup. Environment files, credentials, database data, node_modules, build caches, installers and older backup artifacts are excluded.

## Permanent protection

Never delete, overwrite, regenerate in place or modify this folder or any historical golden backup. Future approved versions require a separate snapshot. Recording or reading this backup does not authorize runtime edits, dependency changes, database migrations, server restarts, commits, pushes or publishing.

## Verification before restoration

1. Read CHECKSUMS.sha256 and compare SHA-256 for the four listed artifacts. For example, in PowerShell: Get-FileHash -LiteralPath 'CRM-Softphone-v2.17.zip' -Algorithm SHA256.
2. Verify the archive hash equals the manifest value above, then inspect the ZIP without writing into this protected folder.
3. After a separately approved restoration plan, extract into a new review directory, never over the running workspace or into a historical backup. Compare each extracted source file with its manifest hash.
4. Compare the affected current files and preserve unrelated or newer edits. Obtain an exact restoration whitelist from the user before copying runtime files.

## Scoped restore rules

The v2.17 launcher update concerned src/components/CallCenter/GlobalSoftphoneWidget.jsx, src/components/CallCenter/Softphone.module.css, only the Softphone import/header/widget wiring in src/components/CRMContainer.jsx, and tests/softphone-widget-effects.test.mjs. Do not blindly copy the full shared CRMContainer.jsx: this snapshot includes unrelated existing AI work in that reference file.

Files categorized workspace_reference_only or shared/review-required need separate review and authorization. In particular, do not bulk-restore package.json, package-lock.json, team.js, module/permission configuration, Supabase helpers or other shared files. Migration copies are schema references only; do not execute them automatically. Credentials and live database data require their own separately authorized recovery procedure. Preserve current tenant boundaries, active employee sessions, attendance and leads.

## Verification limits

verification.log records the earlier completed feature checks separately from this backup's fresh CRC/hash verification. It does not claim a new real-carrier call or a clean result for every Call Admin/Desk test. The existing Base64-equivalent token-tamper assertion can be intermittent; its routing helper/test was not modified by the v2.17 UI task.
