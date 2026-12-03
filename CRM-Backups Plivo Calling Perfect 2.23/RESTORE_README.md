# CRM Softphone v2.23 backup

Captured 2026-12-02T14:02:16+05:30 in Asia/Kolkata. CRM package version 2.5.1480.

The archive contains 119 source files and an internal manifest. It covers Browser/WebRTC and Via Mobile calling, incoming routing, call controls, the Add Call picker, Contact List calling, audio, regression tests, and schema references.
The source snapshot excludes credentials, environment files, live database data, build caches, installed dependencies, and release binaries.

## Verify and restore

1. Compare the four artifact hashes with CHECKSUMS.sha256. BACKUP_MANIFEST.json lists each source path and hash.
2. Get approval for the exact files to restore. Extract the ZIP into a separate review directory and compare the selected files with the current code.
3. Review shared wiring, package files, permission helpers, and other workspace references individually. Treat migration files as schema references.
4. Run the relevant regression tests and verify live calling for the intended tenant and webhook setup.

Keep this snapshot and historical golden backups intact. Store future snapshots in separate version directories. See verification.log for the checks at capture.
