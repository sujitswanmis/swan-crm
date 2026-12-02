# CRM Softphone v2.18 backup

Captured 2026-11-30T18:43:35+05:30 (Asia/Kolkata). The CRM package version at capture was 2.5.1450.

Archive: CRM-Softphone-v2.18.zip
SHA-256: e71f04aec9526f1a3b4b0566fd70e8551a2e3cd3ae2e509704c9225a4190f758
Contents: 102 source files and one internal source manifest.

The snapshot covers the browser and Via Mobile chooser, the incoming agent history and routing, the Add Call picker and its permissions checks, the consultation controls, audio, telephony routes, regression tests and schema references. BACKUP_MANIFEST.json lists all captured paths and their SHA-256 digests. This is a source and restoration reference for the Softphone inside this CRM workspace. Environment files, credentials, live database data, caches, dependencies and installers are outside the snapshot.

## Verify and restore

1. Check the four artifacts against CHECKSUMS.sha256. In PowerShell, use Get-FileHash -Algorithm SHA256 -LiteralPath with each artifact name.
2. Inspect the ZIP in place. After an approved restoration plan, extract into a separate review directory and verify source hashes against BACKUP_MANIFEST.json.
3. Compare the affected files with current runtime code. Restore only the explicitly approved file list.
4. Review shared CRMContainer.jsx wiring separately. This saved reference includes other workspace work. Treat package/configuration files, permission and branch helpers, shared actions and migration SQL as reference material. A restore must preserve current tenant, branch and permission rules.
5. Re-run the relevant regression tests and verify live calling with the intended account and webhook configuration.

Keep this folder and historical backup folders intact. Future snapshots belong in separate version directories. verification.log records the automated checks performed at capture. No carrier call was placed during this backup.
