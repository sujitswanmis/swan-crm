# CRM Softphone v2.27 backup

Captured 2026-12-23T22:56:43+05:30 in Asia/Kolkata. Workspace CRM package version 2.5.1808. Git HEAD package version 2.5.1806.

The archive contains 126 files from the local working tree. It includes the v2.27 AGENTS.md lock, GlobalSoftphoneWidget v2.27 (bounded PlivoLogStorage guard, safe speaker output fallback, single pre-dial registration recovery, room-scoped guards), pre-dial Plivo registration check & 402/2020 diagnostics in start-call and session-status, Contact List, Call Admin, audio, regression tests, and schema references.

## Verify and restore

1. Compare the artifact hashes with CHECKSUMS.sha256. BACKUP_MANIFEST.json records each captured path, size, and SHA-256.
2. Get approval for the exact restore file list. Extract the ZIP into a separate review directory and compare the required source files with the current code.
3. Review LeadTable, LeadProfilePanel, MaskedPhoneDisplay, CRMContainer, serverAuthGuard, package files, permission helpers, and other shared sources individually. Use migration files as schema references only.
4. Run the relevant regression tests and verify live calling for the intended tenant and webhook setup before releasing a restoration.

Keep this snapshot and earlier golden backups (v2.1 through v2.26) intact. See verification.log for the checks at capture.
