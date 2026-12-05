# CRM Softphone v2.24 backup

Captured 2026-12-04T22:53:16+05:30 in Asia/Kolkata. Workspace CRM package version 2.5.1513. Git HEAD package version 2.5.1500.

The archive contains 122 files from the local working tree. It includes the v2.24 AGENTS.md lock, Lead Data PC direct calling and mobile calling-method chooser, softphone controls, Contact List, telephony routing, audio, regression tests, and schema references.

## Verify and restore

1. Compare the four artifact hashes with CHECKSUMS.sha256. BACKUP_MANIFEST.json records each captured path, size, and SHA-256.
2. Get approval for the exact restore file list. Extract the ZIP into a separate review directory and compare the required source files with the current code.
3. Review LeadTable, MaskedPhoneDisplay, CRMContainer, package files, permission helpers, and other shared sources individually. Use migration files as schema references only.
4. Run the relevant regression tests and verify live calling for the intended tenant and webhook setup before releasing a restoration.

Keep this snapshot and earlier golden backups intact. See verification.log for the checks at capture.
