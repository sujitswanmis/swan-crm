# CRM Softphone v2.26 backup

Captured 2026-12-18T01:40:23+05:30 in Asia/Kolkata. Workspace CRM package version 2.5.1716. Git HEAD 03a54582b8a1e8d276ac99310195b025b58edb4d.

The archive contains 126 files from the workspace. It includes the v2.26 AGENTS.md lock, GlobalSoftphoneWidget v2.26 room-scoped session & realtime channel guards, PC Lead Data & Lead Profile direct click-to-call with mobile chooser split, Call Admin module & agents CSS, Contact List, auth-hardened Plivo telephony routes, audio, regression tests, and schema references.

## Verify and restore

1. Compare the artifact hashes with CHECKSUMS.sha256. BACKUP_MANIFEST.json records each captured path, size, and SHA-256.
2. Get approval for the exact restore file list. Extract the ZIP into a separate review directory and compare the required source files with the current code.
3. Review LeadTable, LeadProfilePanel, MaskedPhoneDisplay, CRMContainer, serverAuthGuard, package files, permission helpers, and other shared sources individually. Use migration files as schema references only.
4. Run the relevant regression tests and verify live calling for the intended tenant and webhook setup before releasing a restoration.

Keep this snapshot and earlier golden backups (v2.1 through v2.25) intact. See verification.log for the checks at capture.
