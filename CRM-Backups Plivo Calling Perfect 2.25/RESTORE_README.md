# CRM Softphone v2.25 backup

Captured 2026-12-17T10:53:20+05:30 in Asia/Kolkata. Workspace CRM package version 2.5.1701. Git HEAD package version 2.5.1682.

The archive contains 125 files from the local working tree. It includes the v2.25 AGENTS.md lock, PC Lead Data & Lead Profile direct click-to-call with mobile chooser split, softphone controls, Contact List, auth-hardened Plivo telephony routes, audio, regression tests, and schema references.

## Verify and restore

1. Compare the artifact hashes with CHECKSUMS.sha256. BACKUP_MANIFEST.json records each captured path, size, and SHA-256.
2. Get approval for the exact restore file list. Extract the ZIP into a separate review directory and compare the required source files with the current code.
3. Review LeadTable, LeadProfilePanel, MaskedPhoneDisplay, CRMContainer, serverAuthGuard, package files, permission helpers, and other shared sources individually. Use migration files as schema references only.
4. Run the relevant regression tests and verify live calling for the intended tenant and webhook setup before releasing a restoration.

Keep this snapshot and earlier golden backups intact. See verification.log for the checks at capture.
