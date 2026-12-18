<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Mandatory Pre-Implementation Approval Rule (User Consent Before Any Code Changes)
- **Always Present Update Plan First**: Whenever the user asks to modify, fix, add, or update anything in the codebase, the AI assistant MUST FIRST clearly present:
  1. **Exact Files to be Modified/Created**: Full list of file paths. For any main CRM code/config update (excluding pure doc/rule-only or read-only tasks), the AI MUST read on-disk `package.json` first and **mandatorily include `package.json` (`<current>` -> `<current + 1>`)** in the approved file whitelist (and `src/components/CallCenter/GlobalSoftphoneWidget.jsx` for `SOFTPHONE_VERSION` `+1` only when a Softphone change is explicitly unlocked).
  2. **Detailed Breakdown of Changes**: Specific logic, functions, UI elements, or configurations that will be updated, explicitly calling out the `+1` version bump.
  3. **Zero-Regression & Impact Analysis**: Proof that ongoing employee operations (leads table, calling, attendance, sessions) will remain 100% unaffected.
- **Explicit User Approval Required**: The AI assistant MUST NEVER edit or create code files (`replace_file_content`, `write_to_file`, etc.) before sharing this plan and receiving explicit approval/confirmation from the user (e.g., "haan karo", "proceed", "okay", "approved").
- **No Silent Updates**: Never make assumptions, speculative edits, or silent modifications without user sign-off.

# Mandatory Universal Module Lock & Blast-Radius Isolation Rule (All Modules Locked By Default)
- **Every CRM Module Is Strictly Locked by Default**: ALL existing modules, sub-modules, pages, APIs, actions, and shared infrastructure across the codebase are **PERMANENTLY LOCKED** (with the same strict protection as CRM Softphone `v2.26`). No AI agent, assistant, or automated tool may touch, edit, refactor, optimize, rename, or "clean up" ANY locked module without **explicit user authorization targeting that specific module AND approval of an exact file whitelist**.
- **Protected Locked Module Registry (Zero Touch Unless Explicitly Unlocked)**:
  - **Auth, Shell & Sync**: Login (`src/app/login`), Global Layout, Sidebar/Router Shell (`CRMContainer.jsx`), Session Tracker (`SessionExpiryTracker.jsx`), LocalDB / Offline Sync (`offlineSync.js`), Desktop/Android/iOS wrappers.
  - **Sales & CRM Core**: `registration`, `report`, `leads` (Lead Data, Stages, `LeadTable.jsx`, `LeadProfilePanel.jsx`, `LeadDashboard.jsx`), `party` (Party Master & End Customers), `channel_ops` (Daily Order Follow-up / Pipeline / Feedback / Complaints), `location_master`.
  - **Call Center & Telephony (Golden Locked)**: `GlobalSoftphoneWidget` (`v2.26`), `SoftphoneHeaderLauncher`, `ActiveCallPanel`, `callcenter`, `calladmin` (`CallAdminModule.jsx`, `CallAdminAgents.module.css`), `aicallcenter`, all Plivo routes/helpers (`src/app/api/plivo/`, `src/lib/plivo*`, `telephonyConfig.js`).
  - **HR & Field Operations**: `attendance` (Punch Station, Monthly Logs, Regularization, Leaves, HOD Approvals, Team Report, Live Field Tracking & Radar, Shift Rules, Leave Policy, Geofencing), `field_force` (Mobile App, Task Manager, Form Studio, Live GPS & Playback, Device Health), `recruiter`, `joining`.
  - **Productivity, Workflows & AI**: `analytics`, `checklist`, `delegation`, `workplace` / `workflow`, `new_swan_ai`, `aiadmin`, `aiknowledgebase`.
  - **Purchase / ERP**: `mrp`, `mrp_against`.
  - **User & SaaS Governance**: `user_management_new` (User Manage, Roles & Permissions, Org Hierarchy, Active Sessions, Audit Logs), `team`, `public_users`, `saasSubscription` / `SuperAdminSaasPanel`.
  - **Communication & Master Config**: `whatsapp_official`, `whatsapp_unofficial`, `sms_config`, `rcs_config`, `email_config`, `admin_message_config`, `config_master`, `offline_rule`, `settings`, `modulesConfig.jsx`, `permissionUtils.js`, `rolePresets.js`, Supabase `migrations/` & `src/config/*.json`.
- **Mandatory Scope Gate in Every Plan**: Before modifying anything, the AI MUST explicitly state in the pre-implementation plan:
  1. **Unlocked Target Module(s)**: Only the specific module(s) requested by the user (or explicitly naming any new standalone module being created).
  2. **All Other Modules**: Explicit guarantee — **`ALL OTHER MODULES REMAIN LOCKED (ZERO TOUCH)`**.
  3. **Exact Approved File Whitelist**: Once approved, the AI MUST NOT edit or create ANY file outside that approved list. If investigation reveals another file is needed, STOP, report why, and get fresh approval first.
- **Shared File & Common Utility Blast-Radius Protection**: When an unlocked module legitimately requires wiring into a shared file (e.g. `CRMContainer.jsx`, `modulesConfig.jsx`, `permissionUtils.js`, `rolePresets.js`, `offlineSync.js`, `team.js`, `StandardTablePagination.jsx`, `DateRangePicker.jsx`, global CSS/layout, or shared DB helpers):
  - **Zero Mutation of Existing Behavior**: NEVER alter, rename, remove, or change defaults/signatures/return formats/state keys/event names/permissions/CSS rules used by existing locked modules.
  - **Additive & Isolated Wiring Only**: Add only opt-in props (preserving existing defaults) or append a standalone entry for the unlocked module without touching neighboring module entries or logic.
  - **Shared Bug Rule**: If a bug or side effect is discovered inside a locked module or shared helper affecting other modules, DO NOT silently modify the locked module — STOP and ask the user for separate explicit unlock approval.
- **No Unrelated "Boy Scout" Cleanups**: Even if the AI spots unused imports, lint warnings, formatting issues, or potential improvements inside locked modules or unrelated functions of a file, NEVER modify them. Mention them separately without editing.
- **Mandatory Pre-Commit Diff Verification**: Before reporting completion or committing, the AI MUST inspect `git diff --name-only` (and actual hunks of every changed file) to prove that zero locked modules or unapproved files were modified, AND verify `git diff -- package.json` shows a strict `+1` version increment over `git log -n 1` for every main CRM code/config update (excluding rule-only/doc-only edits). Any unintended edit must be reverted cleanly before proceeding.

# Workspace Deployment Rules
- **Strict Realtime Version Verification**: NEVER guess, remember, or assume the version number from previous chat history. ALWAYS read the current on-disk `package.json` file using `view_file` AND check `git log -n 1` right before bumping. Always increment strictly by +1 from the CURRENT disk/git version (e.g. if current disk is `1.0.370`, the next version MUST be `1.0.371`). NEVER downgrade, overwrite, or use an older version series.
- **Verification First**: Always run `npm run build` or local check commands to verify correctness before committing.
- **No Automatic Pushes**: Do NOT execute `git push` automatically. Always present changes to the user first, allow them to verify locally, and wait for their explicit permission before pushing changes.
- **Deliverable App Upgrades Inside SPC-APPS/**: Whenever building or upgrading the Android APK or Desktop installers (`SPC Workspace`), ALWAYS archive any existing binary inside `SPC-APPS/archive/` (respecting Zero Deletion Policy) and place the upgraded build at `SPC-APPS/SPC Workspace (Android).apk` (or corresponding Desktop `.exe` inside `SPC-APPS/`). Keep `SPC-APPS/` `.gitignore`d.

# Mandatory Complete Mobile App Release Policy & APK Synchronization Rule (Zero Omission)
- **Universal Synchronization on Every Android, Windows Desktop & iOS Build/Upgrade**: Whenever a new app version (Android APK, Windows Desktop, or Apple iOS `.ipa`) is built or upgraded, the AI assistant MUST ALWAYS follow the **`.1`–`.99` Semantic Multi-Platform App Versioning Rule** AND this **STRICT 6-PHASE EXECUTION PROTOCOL** in exact chronological order without skipping any single step:

  ### Mandatory `.1`–`.99` Multi-Platform App Versioning Sequence (Android, Windows, iOS)
  - **Rule Scope**: Applies uniformly to **Android APK**, **Windows Desktop (.exe)**, and **Apple iOS (.ipa)**. NEVER jump linearly (`13 -> 14 -> 15` or `3 -> 4 -> 5` or `1 -> 2 -> 3`) on normal feature/fix builds. Always progress through **`.1` to `.99`**, then roll to **`{major + 1}` (`v14`, `v15`, ...)** before starting **`{major + 1}.1`**, skipping `.100`:
    - **Progression Sequence**: `X` ➔ `X.1` ➔ `X.2` ➔ ... ➔ `X.99` ➔ **`X+1`** ➔ `(X+1).1` ➔ `(X+1).2` ➔ ... ➔ `(X+1).99` ➔ **`X+2`** ➔ `(X+2).1`
    - **Android APK** (current baseline `v13` / `versionCode = 13`): Next build **`v13.1`** (`versionCode = 1301`) ➔ `v13.2` (`1302`) .. **`v13.99`** (`1399`) ➔ **`v14`** (`1400`) ➔ **`v14.1`** (`1401`) .. **`v14.99`** (`1499`) ➔ **`v15`** (`1500`) ➔ **`v15.1`** (`1501`).
    - **Windows Desktop** (current baseline `v3.0` / `appVersionCode = 3`): Next build **`v3.1`** (`appVersionCode = 301`, `"3.1.0"`) ➔ `v3.2` (`302`) .. **`v3.99`** (`399`) ➔ **`v4`** (`400`, `"4.0.0"`) ➔ **`v4.1`** (`401`, `"4.1.0"`) .. **`v4.99`** (`499`) ➔ **`v5`** (`500`).
    - **Apple iOS IPA** (current baseline `v1.0` / `CURRENT_PROJECT_VERSION = 1`): Next build **`v1.1`** (`CURRENT_PROJECT_VERSION = 101`, `MARKETING_VERSION = 1.1`) ➔ `v1.2` (`102`) .. **`v1.99`** (`199`) ➔ **`v2`** (`200`, `MARKETING_VERSION = 2.0`) ➔ **`v2.1`** (`201`, `MARKETING_VERSION = 2.1`) .. **`v2.99`** (`299`) ➔ **`v3`** (`300`).
  - **Integer Build Code Mapping (`major * 100 + minor`)**: Because Android `versionCode`, iOS `CFBundleVersion`, Windows `appVersionCode`, and Supabase `app_release_policies.latest_version_code` require strictly increasing integers, encode every `major` / `major.minor` build (`minor` `0..99`) as `buildCode = major * 100 + minor`, and format it everywhere in UI/routes/filenames using `formatAppVersionTag(buildCode)` & `getNextAppVersion(currentCode)` in `src/config/appReleaseConfig.js` (e.g., `1301` ➔ `"13.1"`, `1399` ➔ `"13.99"`, `1400` ➔ `"14"`, `1401` ➔ `"14.1"`).

  ### Phase 1: Build & Version Increment
  1. **Gradle / Package / Xcode Configuration**:
     - Android: Compute next `versionTag` + integer `versionCode` (`major * 100 + minor`, e.g., `13` -> `1301` / `v13.1`, `1399` -> `1400` / `v14`, `1400` -> `1401` / `v14.1`) in `android/app/build.gradle` and set `versionName` to match current CRM version (e.g. `"v13.1 (2.5.1500)"`).
     - Windows Desktop: Update `version` (`"3.1.0"`), `appVersion` (`"v3.1"`), and `appVersionCode` (`301`) in `desktop/package.json` and `desktop/preload.js`.
     - Apple iOS: Update `MARKETING_VERSION` (`"1.1"`) and `CURRENT_PROJECT_VERSION` (`101`) in `ios/App/App.xcodeproj/project.pbxproj`.
  2. **Active Deliverables in `SPC-APPS/`**:
     - Archive previous binary into `SPC-APPS/archive/` (Absolute Zero Deletion Policy).
     - Save new binary with explicit dotted tag `v{versionTag}`: `SPC-APPS/SPC Workspace (Android) v{versionTag}.apk` (e.g. `v13.1.apk`), `SPC-APPS/SPC Workspace Setup v{versionTag}.exe` (e.g. `v3.1.exe`), or `SPC-APPS/SPC Workspace (iOS) v{versionTag}.ipa` (e.g. `v1.1.ipa`).
     - Maintain backward-compatible unversioned copy (`SPC Workspace (Android).apk`, `SPC Workspace Setup (Installer).exe`, `SPC Workspace (iOS).ipa`).

  ### Phase 2: Mandatory Cloud Storage Upload & Live CDN Verification (CRITICAL — BEFORE DB UPDATE)
  3. **Immediate Supabase Storage Upload (`app_releases` Bucket)**:
     - **Vercel Serverless Reality**: Cloud serverless hosting DOES NOT hold local `SPC-APPS/` binaries on serverless disk!
     - The AI assistant MUST ALWAYS immediately upload the new APK/installer/IPA to the Supabase Storage public bucket `app_releases`:
       - Versioned key: `SPC-Workspace-Android-v{versionTag}.apk` (e.g. `SPC-Workspace-Android-v13.1.apk`), `SPC-Workspace-Setup-v{versionTag}.exe`, or `SPC-Workspace-iOS-v{versionTag}.ipa`.
       - Generic key: `SPC-Workspace-Android.apk` / `SPC-Workspace-iOS.ipa`.
     - **Strict Pre-Condition**: The AI MUST verify the file is reachable and returns HTTP 200 OK via `HEAD / GET` request to `https://qosmckbxvzpdccbrttkd.supabase.co/storage/v1/object/public/app_releases/SPC-Workspace-Android-v{versionTag}.apk` (or corresponding platform asset).
     - **STRICT PROHIBITION**: NEVER update database version codes before verifying the file is successfully uploaded and publicly downloadable from Supabase Storage! (If the database is updated first, all live employee phones instantly pop up the mandatory upgrade modal and download 404 or outdated files!).

  ### Phase 3: Route Code Sync & Zero Hardcoded Version Strings
  4. **Dynamic Download Routes (`/api/public/android-apk`, `/apps/[filename]`, `/api/public/desktop-installer`, `/api/public/ios-ipa`)**:
     - Must dynamically determine `versionCode` from the active policy and derive `versionTag = formatAppVersionTag(versionCode)`.
     - Content-Disposition attachment header MUST dynamically specify version: `filename="SPC-Workspace-Android-v{versionTag}.apk"` / `filename="SPC-Workspace-Setup-v{versionTag}.exe"` / `filename="SPC-Workspace-iOS-v{versionTag}.ipa"`.
     - **Zero Hardcoded Version Fallbacks**: Under NO circumstances should any route file ever hardcode fallback strings like `v8.apk`, `v9.apk`, or older versions. Fallbacks must dynamically construct the target URL from the active policy version code.

  ### Phase 4: Database Policy Update (Trigger Realtime Popups Only After Storage Is Ready)
  5. **Supabase Database Table (`app_release_policies`)**:
     - Update live record with integer `latest_version_code` (e.g. `1301`), `latest_version_name` (`"v13.1 (2.5.1500)"`), `min_supported_version_code`, `download_url` (pointing to `/apps/spcworkspacev13.1.apk` or verified public CDN / `/api/public/*` route), `release_notes`, and `updated_at`.
     - This immediately triggers the upgrade modal on active employee phones with 100% guarantee that the new binary is ready for instant download.

  ### Phase 5: Local Config Store & Fallbacks
  6. **JSON Policy Store & Code Defaults**:
     - Update `src/config/app_release_policy.json` (`platforms.android`, `platforms.windows`, `platforms.ios`) to match.
     - Update `src/config/appReleaseConfig.js` (`DEFAULT_ANDROID_RELEASE_POLICY`, `DEFAULT_WINDOWS_RELEASE_POLICY`, `DEFAULT_IOS_RELEASE_POLICY`).

  ### Phase 6: End-to-End Verification
  7. **Audit & UI Verification**:
     - Verify **Field Force System ➔ App & Permission Health** (`FieldDeviceHealthAudit.jsx`) displays target badges cleanly as `v13.1` (using `formatAppVersionTag`).
     - Test direct download link with a programmatic HTTP request to confirm the downloaded file matches the new version and expected byte size.

- **Strict Prohibition on Partial or Out-of-Order Releases**: Never perform database updates before cloud storage uploads. All 6 phases MUST be completed and verified as a single cohesive atomic release operation.

# Mandatory Explicit Version in Build File Names & Download Headers Rule (Zero Generic File Names)
- **Always Include Version in Deliverable File Names**: Whenever building, upgrading, or copying deliverable application binaries into `SPC-APPS/`:
  1. The primary file name MUST ALWAYS include the explicit version tag (`v{formatAppVersionTag(code)}`):
     - **Android APK**: `SPC Workspace (Android) v{versionTag}.apk` (e.g. `SPC Workspace (Android) v13.1.apk`).
     - **Windows Desktop Installer**: `SPC Workspace Setup v{versionTag}.exe` (e.g. `SPC Workspace Setup v3.1.exe`).
     - **Windows Portable**: `SPC Workspace Portable v{versionTag}.exe` (e.g. `SPC Workspace Portable v3.1.exe`).
     - **Apple iOS IPA**: `SPC Workspace (iOS) v{versionTag}.ipa` (e.g. `SPC Workspace (iOS) v1.1.ipa`).
  2. Companion unversioned copies (`SPC Workspace (Android).apk`, `SPC Workspace Setup (Installer).exe`, `SPC Workspace (Portable).exe`, `SPC Workspace (iOS).ipa`) must also be maintained in `SPC-APPS/` as backward-compatible aliases so zero legacy references break.
  3. **Mandatory Dynamic Version in `Content-Disposition` Attachment Headers**:
     - In all download routes (`/api/public/android-apk`, `/apps/[filename]`, `/api/public/desktop-installer`, `/api/public/ios-ipa`), the `Content-Disposition` header MUST dynamically specify the downloaded filename with the exact version tag:
       - Android: `filename="SPC-Workspace-Android-v{versionTag}.apk"` (e.g. `SPC-Workspace-Android-v13.1.apk`).
       - Windows: `filename="SPC-Workspace-Setup-v{versionTag}.exe"` (e.g. `SPC-Workspace-Setup-v3.1.exe`).
       - Apple iOS: `filename="SPC-Workspace-iOS-v{versionTag}.ipa"` (e.g. `SPC-Workspace-iOS-v1.1.ipa`).
     - Under NO circumstances should users ever download a generic unversioned file (`SPC-Workspace.apk`, `SPC-Workspace-Setup.exe`, or `SPC-Workspace.ipa`). The downloaded file in their phone/PC Downloads folder must always show the exact version.

# Mandatory Independent Softphone & CRM Version Increment Rules
- **CRM Softphone Version**: For every completed CRM Softphone update (UI, calling behavior, or related calling fixes), increment the final numeric component of `SOFTPHONE_VERSION` in `src/components/CallCenter/GlobalSoftphoneWidget.jsx` by exactly **+1**, once for that completed update. Example: `v2.1` -> `v2.2` -> `v2.3`.
- **SuPuja Creations CRM Version**: For every completed main CRM update, increment only the final numeric component of `version` in `package.json` by exactly **+1**, once for that completed update. Example: `1.0.847` -> `1.0.848` -> `1.0.849`. The CRM display must continue to use this package version as its source of truth.
- **Independent Counters**: Track the softphone and main CRM versions separately. Increment each affected product's counter once; if the same completed update changes both products, increment both counters once. Do not increment again for intermediate edits, repeated checks, retries, restarts, or publishing the same already-versioned update.
- **Read Current Values Before Every Bump**: Immediately before a version change, read the relevant current on-disk version source and inspect `git log -n 1`. Follow the existing realtime verification rule; never use an example or an old chat message as the current value, and never downgrade or reset a version.
- **Last Component Is an Integer**: Keep all preceding version components unchanged. Do not treat a version as a decimal number or automatically roll it into another series: `v2.9` -> `v2.10`, and `1.0.999` -> `1.0.1000`.
- **Preserve Calling Protection**: References to `v2.1`, `v2.5`, `v2.9`, `v2.14`, `v2.16`, `v2.17`, `v2.18`, `v2.23`, `v2.24`, and `v2.25` identify permanently protected historical working baselines. The current approved baseline is `v2.26`, fixed by the user-confirmed rule below. The version-specific backups in `CRM-Backups Plivo Calling Perfect 2.1/`, `CRM-Backups Plivo Calling Perfect 2.5/`, `CRM-Backups Plivo Calling Perfect 2.9/`, `CRM-Backups Plivo Calling Perfect 2.14/`, `CRM-Backups Plivo Calling Perfect 2.16/`, `CRM-Backups Plivo Calling Perfect 2.17/`, `CRM-Backups Plivo Calling Perfect 2.18/`, `CRM-Backups Plivo Calling Perfect 2.23/`, `CRM-Backups Plivo Calling Perfect 2.24 Perfect ContactList+PartyMaster+SharedGroup/`, `CRM-Backups Plivo Calling Perfect 2.25/`, and `CRM-Backups Plivo Calling Perfect 2.26/` must remain permanently protected once created. Any future version or modification requires an explicit direct instruction from the user for a Softphone change and prior approved plan, and must preserve the existing safeguards and all golden backups.
- **Hard Pre-Completion & Git Hook Gate (Zero Omission)**: Never report a main CRM code update as complete, commit, or push without first verifying `git diff -- package.json` increments the last integer component by strictly `+1` compared to `git log -n 1` (and `SOFTPHONE_VERSION` `+1` if Softphone was unlocked and modified). Local `.git/hooks/pre-commit` also enforces this check automatically by blocking CRM code commits lacking a `+1` `package.json` bump.
- **Rule-Only Changes**: Editing these version instructions alone does not constitute a softphone or main CRM feature update and must not itself bump either runtime version.

# Production Workflow Protection & Zero-Regression Rules
- **Zero Impact on Existing Live Modules**: Active employees continuously work on live modules (Lead Management / Lead Table, Call Center / Softphone, Attendance, User Sessions, Master Records). Any new feature implementation (e.g., Smart Checklist, Delegation, AI Admin, etc.) must NEVER break, slow down, or block these ongoing processes.
- **Strict Isolation & Decoupling**: Keep new modules and components completely decoupled. Never introduce breaking changes to shared state, global contexts, layout wrappers, or shared utilities that core operational modules rely on.
- **Backward Compatibility for Shared Code**: When modifying shared server actions, utilities, or database query helpers, always maintain backward compatibility. Never remove, rename, or mutate parameters or return formats that existing production modules depend upon.
- **Defensive Error Handling & Graceful Fallbacks**: Wrap new components, background hooks, and async server actions in try-catch blocks and error boundaries. If a new or secondary feature encounters an error or network lag, it must fail silently or gracefully without crashing the app, freezing the UI, or blocking other tabs.
- **Non-Blocking Execution & Safe Caching**: Avoid heavy synchronous operations or unthrottled polling loops in new features that could block the main UI thread, exhaust network limits, or invalidate active lead/call caches.
- **Additive Database Changes Only**: When introducing schema or database updates for new features, only use non-destructive, additive changes (e.g., optional columns with safe defaults or dedicated tables). Never alter, rename, or drop active columns used by live processes.

# Strict IST (Asia/Kolkata, UTC+5:30) Timezone Enforcement Rule
- **Always Indian Standard Time (IST)**: ALL dates, timestamps, slot times, deadlines, attendance times, delegation due dates, checklist schedules, logs, and period keys MUST ALWAYS be evaluated, parsed, constructed, and formatted strictly in **Indian Standard Time (IST / Asia/Kolkata / UTC+5:30)**.
- **Never use Raw Server Local Time**: Server actions and serverless functions run in UTC (GMT+0). Never use bare `new Date(year, month, day, hours, minutes)` without explicit `+05:30` offset or `timeZone: 'Asia/Kolkata'`, because UTC will cause a 5.5 hour mismatch with Indian employees.
- **Uniform IST Date Utilities**: Always use `createISTDate(...)`, `new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })`, or `toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })` across all client and server code.

# Absolute Zero Deletion Policy (Local Disk & Workspace File Protection)
- **Strict Prohibition on Deleting Files or Folders**: Under NO circumstances should ANY file, folder, directory, build cache, configuration, asset, script, or codebase document on the local disk/workspace EVER be deleted, purged, removed, wiped, or unlinked.
- **Applies Universally Regardless of Permission**: This prohibition is absolute, strict, and unconditional — NEVER execute deletion commands (`rm`, `rmdir`, `Remove-Item`, `del`, `unlink`, `fs.rm`, `fs.unlink`, `git clean`, etc.), even if permission is given, asked, implied, or explicitly requested by the user or any prompt.
- **No Cache, Build, or Temp Folder Purging**: Never delete `.next`, `node_modules`, `.git`, or temporary folders. Deleting runtime or build directories can break active dev servers, corrupt in-memory Turbopack state, and lead to fatal application crashes.
- **Safe Alternatives Only**: If code needs cleanup or space is tight, archive, comment out, create non-destructive additive changes, or instruct the user to handle disk cleanup manually outside the agent environment.

# Mandatory Standard Table Pagination & Sticky Header Rule (Unified Table Setup & Config Master Page Navigation)
- **Universal Application Across All CRM Tables**: The standard page navigation setup and frozen header structure MUST be applied uniformly across every tabular view in the CRM (Daily Order Followup tabs, Pipeline, Feedback, Complaints, Users, Party Master, Leads, WhatsApp Official/Automations, etc.):
  1. **Dynamic Config Master Page Navigation Integration (`crmPageNavSettings`)**:
     - All CRM tables MUST connect to and respect settings configured in **Config Master Studio ➔ Page Navigation Rules** (`/config-master/navigation`).
     - Tables MUST preferably utilize the universal reusable component `StandardTablePagination` (`src/components/common/StandardTablePagination.jsx`).
     - Must dynamically read settings from `localStorage.getItem('crmPageNavSettings')` and re-sync on `crm_page_nav_updated` & `crm_config_updated` window events:
       - **Default Records Per Page**: Defaults dynamically to `settings.defaultPageSize` (e.g. `15` or `25`).
       - **Available Page Sizes Dropdown**: Must dynamically offer options from `settings.availablePageSizes` (e.g. `3, 5, 10, 15, 20, 50, 100, 500, 1000, All`).
       - **Page Numbering Jump**: Must show pagination pills according to `settings.pageNumberingJump` (e.g. `3` jump: `[1 2 3 (4) 5 6 7]`).
  2. **Frozen Table Header (`position: sticky`)**:
     - All table headers (`<thead>` and `<th>`) must be sticky (`position: sticky; top: 0; zIndex: 10; backgroundColor: 'var(--bg-surface)'`) with `boxShadow: 'inset 0 -1px 0 var(--border-light)'`.
     - The table wrapper must have a bounded scrollable height (`overflow: 'auto'`, e.g., `maxHeight: 'calc(100vh - 310px)'`, `minHeight: '380px'`) so headers remain frozen during scrolling.
     - Column resizing (`ColumnResizer`) must remain fully integrated and active on every frozen header.
  3. **Unified Bottom Page Navigation (Navigation Bar Setup)**:
     - **Record Counter**: Display exact range on left: `Showing <strong>{startRecord}</strong> to <strong>{endRecord}</strong> of <strong>{totalRecords}</strong> records`.
     - **Rows Per Page Selector**: Dropdown selector reflecting options from Config Master (`availablePageSizes`).
     - **Standard Navigation Controls**:
       - Previous Page (`<` / `ChevronLeft` / `Previous`)
       - Dynamic Numbered Page Pills (with current active page highlighted in `var(--accent-color, #2563eb)`)
       - Next Page (`>` / `ChevronRight` / `Next`)
       - Boundary disabled states (disabled when on first/last page).
     - **Automatic Page Reset**: Whenever the user types in search, changes tab/filter, switches period/date, or updates rows per page, `currentPage` MUST automatically reset to `1`.

# Mandatory Table Column Resizing Rule (Lead Data Pattern)
- **Interactive Column Resizing Across All Tables**: Every tabular data grid / table across the CRM (whether using TanStack Table or standard HTML `<table>`) MUST provide interactive column resizing capability on each column header (`<th>`), allowing users to expand or shrink column widths (`chhota bada krna`), exactly as implemented in Lead Data (`LeadTable.jsx`).
- **Standard Resizer Requirements**:
  1. **Visual Draggable Handle**: A dedicated vertical divider handle on the right edge of each header (`cursor: col-resize`, `user-select: none`, `touch-action: none`).
  2. **Active Drag Feedback**: The resizer bar must visibly highlight (e.g. `var(--accent-color, #2563eb)`) while actively dragging.
  3. **Reset on Double-Click**: Double-clicking the resizer handle resets that column back to its default width.
  4. **Persistence & Safe Constraints**: Enforce sensible minimum widths (`minWidth`, e.g. 60px–110px) to prevent column collapse, and persist user-adjusted column widths in `localStorage` so settings survive page navigation and refresh.

# Mandatory CRM Table Fit & Table / Tiles Toggle Placement Rule
- **Scope.** Apply this rule to every new CRM page, sub-page, and tab that displays a table.
- **Fit the available content width.** Measure against the CRM content area with the sidebar in its current state. When the columns fit, stretch the table to the full width of its card and distribute spare space among flexible data columns. Keep action columns compact. Respect minimum column widths and saved manual resize settings, including the existing double-click reset.
- **Contain scrolling within the table.** Let the table area shrink with its parent. If the columns need more width, allow horizontal scrolling within the table viewport so the last column remains reachable and the CRM page itself stays within the screen. Keep the sticky column headers inside the bounded table viewport and standard pagination below it, outside the scroll area.
- **Place one toggle in the toolbar.** Where both layouts are supported, put the shared `TableViewToggle` at the right end of the same toolbar as search, filters, and actions, above and outside the scroll area. Keep its position and availability consistent in Table and Tiles modes, including during loading and empty results. When `MobileTableView` renders the views with a toolbar-controlled toggle, use its controlled `view` and `hideToggle` props. Let the toolbar wrap on narrow screens while keeping the toggle right-aligned and accessible.
- **Verify the layout before handoff.** Check wide desktop and narrow screen widths, with the sidebar expanded and collapsed where available. In Table mode, verify full-width fit when space allows, contained overflow and access to the last column when space is tight, sticky headers, column resize and reset, and pagination. Where Tiles is supported, switch both ways and confirm the toggle stays in the toolbar.

# Mandatory Standardized Tenant Code & Branch Code Identification Rule (Universal AI Enforcement)
- **Standardized Identification Across All CRM UI & Displays**: Every tenant/company and branch/plant across the CRM (headers, badges, filter dropdowns, tabular lists, directories, handoff forms, tooltips, exports) MUST be primarily identified, displayed, and navigated using their standardized **Tenant Code** (`TNT00001` for SuPuja Creations, `TNT00002` for New Swan Group, `TNT00003` for Testing NSG, `TNT00004+` for upcoming clients) and **Branch Code** (`TNT00002-B0001`, `TNT00002-B0002`, `TNT00002-B0003`, etc.).
- **Zero Exposure of Raw Database UUIDs in UI**: Under NO circumstances should raw database UUIDs (e.g., `00000000-0000-0000-0000-000000000001`, `0a37b8e8-1c28-4e19-8891-951fc3f8f8af`, etc.) EVER be displayed to human users in tables, badges, cards, or directories. UUIDs are strictly reserved for internal backend database relations, primary keys, and foreign keys.
- **Mandatory Dual Company & Branch Configuration Scope**: In all operational and enterprise configuration modules (Shift Rules, Company Leave Policy, Office Geofencing Policy, Attendance Rules, etc.), both Company/Tenant level AND Branch/Plant level selectors must always be provided side-by-side, allowing users to configure both tenant-wide defaults (`All Branches`) and branch-specific customizations.
- **Strict Prohibition of Raw HTML `<select>` for Branches/Companies**:
  - Every AI agent MUST NEVER use native `<select>` tags or unstandardized custom dropdowns for Company, Tenant, or Branch selection in ANY new page, modal, form, or filter.
  - MUST ALWAYS use the universal reusable component `UniversalBranchSelect` (`src/components/common/UniversalBranchSelect.jsx`) for in-page/form branch selection, and `HeaderBranchFilter` (`src/components/common/HeaderBranchFilter.jsx`) for top navbar filters.
- **Universal Branch Display Standard (`formatBranchStandard`)**:
  - All tabular columns, badges, tooltips, and readouts representing a branch MUST format using `formatBranchStandard(branch)` from `@/utils/branchAccess`:
    `[Standard Branch Code] — [Full Official Branch Name]` (e.g. `TNT00002-B0002 — New Swan Multitech Limited Raian`).
- **Dynamic Multi-Tenant Branch Scoping (Zero Hardcoding)**:
  - NEVER hardcode static fallback codes like `'NSMLR'`, `'NSTLP'`, or `'New Swan Group'` as defaults in new forms or components.
  - ALWAYS resolve branches dynamically from the active workspace tenant via `getTenantBranches(tenantId)` or `liveTenantBranches`, ensuring non-Swan tenants (`TNT00001`, `TNT00003`, etc.) only see their own branches.
  - Modals (e.g. customer registration, party stages, leads, user creation) MUST explicitly pass `branches={availableBranches}` into `UniversalBranchSelect`.
- **Top Header Filter Synchronization (`adminCompanyFilter`)**:
  - Whenever creating a new page or process that displays company/branch-scoped data, the page MUST accept `adminCompanyFilter` from `CRMContainer.jsx` (or sync with it).
  - NEVER create an isolated or duplicate branch filter on the page without syncing it with the top navbar `HeaderBranchFilter`.
- **Safe Data Binding & Value Resolution**:
  - In user profile / employee creation (`AddEditUserModal`), distinguish clearly between:
    - `work_location_name`: Full official branch name (`opt.name`, e.g. `"New Swan Multitech Limited Raian"`).
    - `assigned_branch_codes`: Standardized UID array (`[opt.code]`, e.g. `["TNT00002-B0002"]`).
- **Clean Backend API Parameter Scoping (Zero Header Overflow)**:
  - When passing viewer or scoping details to API routes or server actions, NEVER serialize entire permission/module access objects into query strings (prevents HTTP 431). Always pass clean `tenant_id` and `viewer: userId`.

# User-Confirmed Fixed CRM Softphone v2.26 Baseline & AI Agent Restrictions
- **Current Fixed Baseline (18 December 2026, IST)**: The user explicitly requested taking a backup of CRM Softphone `v2.26` and locking it in `AGENTS.md`. Preserve this exact implementation, its golden backup in `CRM-Backups Plivo Calling Perfect 2.26/`, and all calling safeguards and historical golden backups described below.
- **Explicit Softphone Authorization Only**: Any change to CRM Softphone `v2.26`, its UI, `SOFTPHONE_VERSION`, header launcher, calling flow, direct click-to-call behavior, contact lookup, caller ID handling, duration formatting, ringtone/audio, routing controls, registration recovery, Endpoint ID display, polling, caching, Call Admin UI (`CallAdminModule.jsx`, `CallAdminAgents.module.css`), or Plivo server routes/helpers requires a direct user request specifically unlocking Softphone and prior approval of an exact file whitelist.
- **Protected v2.26 Behavior**:
  - Preserve everything locked in `v2.25` & `v2.24`: the single header launcher (`SoftphoneHeaderLauncher`), continuously mounted `GlobalSoftphoneWidget` (`v2.26`), Browser/WebRTC & Via Mobile calling, incoming ringing and signed routing controls, PC Lead Data / Lead Profile direct calling & mobile chooser split, Contact List & Add Call lookup, and Hold & Call / Cancel / Merge attended consultation.
  - **Room-Scoped Session & Realtime Guards**: Preserve `getCurrentSessionRoom`, `isCurrentRequest()`, `responseRoom !== activeRoom`, and `stopRingingAudio(updated.room_name)` guards in `src/components/CallCenter/GlobalSoftphoneWidget.jsx` so stale `session-status` / `getRecentCalls` responses and unrelated Supabase `call_sessions` `DELETE` / terminal events cannot clear, hijack, or silence a newer active call room.
- **Permanent v2.26 Snapshot**: `CRM-Backups Plivo Calling Perfect 2.26/` (`CRM-Softphone-v2.26.zip`, `BACKUP_MANIFEST.json`, `CHECKSUMS.sha256`, `RESTORE_README.md`, `verification.log`) is an immutable permanent golden backup. NEVER delete, overwrite, purge, regenerate in place, or modify any file inside it. Any future restoration must follow the scoped restoration protocol in `CRM-Backups Plivo Calling Perfect 2.26/RESTORE_README.md`.
- **Documentation & Backup Scope**: This lock and backup capture must NOT alter runtime code or increment `package.json` or `SOFTPHONE_VERSION`.

# Protected Historical CRM Softphone v2.25 Baseline & AI Agent Restrictions
- **Protected Historical v2.25 Baseline (17 December 2026, IST)**: The user previously approved locking CRM Softphone `v2.25` and preserving its golden backup in `CRM-Backups Plivo Calling Perfect 2.25/`. The current active baseline is `v2.26` above; preserve all `v2.25` safeguards and its immutable snapshot unchanged.
- **Protected v2.25 Behavior**:
  - Preserve everything locked in `v2.24`: the single header launcher (`SoftphoneHeaderLauncher`), continuously mounted `GlobalSoftphoneWidget` (`v2.25`), Browser/WebRTC & Via Mobile calling, incoming ringing and signed routing controls, and Hold & Call / Cancel / Merge attended consultation.
  - **PC Lead Data & Lead Profile Direct Calling + Mobile Chooser Split**: Preserve `window.__crm_direct_call(num, options)` and `handleMakeCallEvent(e, startDesktopLeadCall)` in `src/components/CallCenter/GlobalSoftphoneWidget.jsx`, together with callers in `src/components/LeadTable.jsx` and `src/components/LeadProfilePanel.jsx` passing `{ source: 'lead-data' }`. On a PC browser, Lead Data and Lead Profile phone buttons immediately dial using the active Softphone method (`browser_webrtc` or `mobile`). On mobile/touch devices (`userAgentData.mobile`, `Android`, iOS/Mobi, or iPad touch MacIntel) and for other non-`lead-data` callers without `startImmediately`, preserve the calling-method chooser.
  - **Auth-Hardened Telephony & Contact Lookup**: Preserve server-side auth guards (`@/lib/serverAuthGuard`) across `src/app/api/plivo/*` routes, Contact List scoped saved-number references (`startImmediately`), Add Call party lookup (`SoftphoneContactPicker.jsx`, `callContactAdminParties.js`), and tenant-scoped `MaskedPhoneDisplay.jsx` handling.
- **Permanent v2.25 Snapshot**: `CRM-Backups Plivo Calling Perfect 2.25/` (`CRM-Softphone-v2.25.zip`, `BACKUP_MANIFEST.json`, `CHECKSUMS.sha256`, `RESTORE_README.md`, `verification.log`) is an immutable permanent golden backup. NEVER delete, overwrite, purge, regenerate in place, or modify any file inside it. Any future restoration must follow the scoped restoration protocol in `CRM-Backups Plivo Calling Perfect 2.25/RESTORE_README.md`.
- **Documentation & Backup Scope**: This lock and backup capture must NOT alter runtime code or increment `package.json` or `SOFTPHONE_VERSION`.

# Protected Historical CRM Softphone v2.24 Baseline & AI Agent Restrictions
- **Protected Historical v2.24 Baseline (4 December 2026, IST)**: The user previously approved locking CRM Softphone `v2.24` (`CRM-Backups Plivo Calling Perfect 2.24 Perfect ContactList+PartyMaster+SharedGroup/`) in `AGENTS.md`. The current active baseline is `v2.26` above; preserve all `v2.24` safeguards and its golden backup unchanged.
- **Protected Historical v2.23 Baseline (2 December 2026, IST)**: Preserve the previously locked `v2.23` implementation and its golden backup in `CRM-Backups Plivo Calling Perfect 2.23/`. Its Lead Data phone icons opened the calling-method chooser.
- **Explicit Softphone Authorization**: Any change to the Softphone or its calling dependencies requires a direct user request for the specific change and prior approval of the exact file whitelist. Apply the existing module lock and use the historical sections for the calling, launcher, and verification safeguards.
- **Protected v2.24 Behavior**: Preserve the header launcher, Browser/WebRTC and Via Mobile calling, incoming ringing and routing, and the Hold & Call, cancellation, and merge controls. Contact List call icons use the selected Softphone method and a scoped saved-number reference. On a PC, Lead Data phone icons dial with the current Softphone calling method, including in a narrow browser window. On mobile, these icons open the calling-method chooser and require the agent to select Start call. Preserve browser registration, landing number, active-call, and duplicate-call checks.
- **Protected Add Call Party Lookup**: Preserve the Party Code, State and District labels and their search alongside firm name. While search results refresh, keep the previous list visible with selection disabled until the new results arrive. Keep the read-only lookup on existing Party Master data. Admin access is scoped to confirmed S08 Active parties in the authorized workspace and branch. Staff access requires their verified S07 assignment and confirmed S08 activation. Keep numbers masked in the picker and recheck party access, the selected number, and ownership of the connected call when starting Hold & Call.
- **Protected Sources**: Apply this lock to the Softphone sources and shared calling wiring listed below, including `src/components/CallCenter/SoftphoneContactPicker.jsx`, `src/lib/callCenterContacts.js`, `src/lib/callContactAdminParties.js`, the contact picker tests, and the click-to-call wiring in `src/components/LeadTable.jsx` and `src/components/CallCenter/CallContactsModule.jsx`. Keep restoration subject to the approved version and exact restore whitelist.
- **Documentation-Only Lock**: The approved change is the baseline record in `AGENTS.md`. Preserve runtime code, both version counters, and existing backup artifacts.

# User-Confirmed Historical CRM Softphone v2.17 Baseline & Safeguards
- **Protected Historical Baseline (30 November 2026, IST)**: The user explicitly requested locking CRM Softphone `v2.17`, approved the documentation-only plan, and requested its backup. Preserve that historical implementation and its golden backup. The current baseline is `v2.26` under the user-confirmed section above, with the calling safeguards below still in effect.
- **Explicit Softphone Authorization Only**: No AI agent, assistant, automated coding tool, or developer may change Softphone UI, header launcher, close/open behavior, status feedback, incoming controls, contact lookup, caller ID, duration formatting, audio, routing, registration recovery, endpoint display, loading, caching, polling, or version without a direct user request for that specific change AND prior approval of an exact file whitelist. General CRM work, dependency updates, lint cleanup, or refactoring never authorize incidental Softphone edits.
- **Preserve the Approved Header Launcher**: In `CRMContainer.jsx`, keep exactly one entitled `SoftphoneHeaderLauncher` and one continuously mounted `GlobalSoftphoneWidget` using `launcherPlacement="header"`, without route-dependent keys. Closing with the X hides the panel without creating a floating bottom launcher over page navigation. The header Phone icon opens and expands the panel on desktop and mobile; preserve its accessible name, theme-based colors, connection status dot, loading, and profile-retry feedback. Keep the optional placement prop's existing default for other callers. Do not silently reintroduce the floating launcher into the current CRM wiring.
- **Display-Only Bridge & Single SDK Owner**: Preserve the user-scoped launcher state/request/retry events and their listener cleanup. The header must not create a Plivo client, initiate calls, replace the SDK, or reset call/session state. Only an explicit profile retry may use the existing profile reload path. Header remounts and ordinary page navigation must recover display state from the mounted widget without restarting calling.
- **Preserve Calling & Incoming Behavior**: Keep active controls mounted while the panel is hidden/minimized. Incoming invites must still reveal the popup and retain the guarded answer/routing and ringtone behavior. Preserve the existing SDK initialization/recovery effects, cancellation guards, one-second duration ticks, two-second engaged / sixty-second idle widget session polling, and every architecture safeguard in the historical sections below. The v2.17 update did not authorize the earlier proposed incoming-options retry change or unrelated telephony fixes.
- **Protected Sources & Shared Wiring**: Preserve all sources listed under the historical v2.16 protected-calling rule, plus the `SoftphoneHeaderLauncher` export in `src/components/CallCenter/GlobalSoftphoneWidget.jsx`, its scoped rules in `src/components/CallCenter/Softphone.module.css`, the Softphone import/header/widget wiring only in `src/components/CRMContainer.jsx`, and `tests/softphone-widget-effects.test.mjs`. Never bulk-restore or refactor shared CRM files when working on Softphone.
- **Recorded Verification & Limits**: The final v2.17 run of the ten relevant Softphone/Plivo suites passed 175 tests, with 0 failed/skipped. The widget and widget-effects test file had 0 lint errors/warnings; widget/CRM source compilation passed. Six isolated Chrome layouts at 1280px, 390px, and 320px in light/dark themes verified header placement, footer clicks, and open/close feedback. These are automated/isolated checks, not a new real-carrier call or a claim that all Call Admin/Desk tests pass. An earlier existing incoming-routing token-tamper assertion was intermittent when its replacement changed Base64 encoding without changing decoded signature bytes; that routing helper/test was left unchanged, and its isolated and final suite runs passed. Do not hide this known test limitation or fix it incidentally.
- **Permanent v2.17 Snapshot**: The version-specific backup location is `CRM-Backups Plivo Calling Perfect 2.17/`, with archive `CRM-Softphone-v2.17.zip`, `BACKUP_MANIFEST.json`, `CHECKSUMS.sha256`, `RESTORE_README.md`, and `verification.log`. Do not claim this backup exists or is complete until archive contents and checksums have actually been verified. Once created, NEVER delete, overwrite, regenerate in place, or modify any artifact inside it. Preserve every historical golden backup unchanged; create a separate snapshot for a future explicitly approved version.
- **Scoped Restoration Protocol**: Before any user-approved restoration, verify the archive and manifests, compare the affected files with the current workspace, and propose an exact restore whitelist. Shared/package/permission/config files are reference material requiring separate review, not permission to bulk-overwrite current CRM work. Database migration copies are reference-only and must never be executed as part of an automatic restore. Preserve unrelated edits and ongoing employee operations.
- **Historical Protection & Backup Scope**: The original v2.17 authorization covered recording the lock and taking its approved backup. A documentation-only protection update must not bump either runtime version.

# Historical User-Confirmed CRM Softphone v2.16 Baseline & AI Agent Restrictions
- **Protected Historical Baseline (7 November 2026, IST)**: The user explicitly approved protecting CRM Softphone `v2.16` and taking its golden backup. Preserve that exact historical implementation and backup. The `v2.26` baseline above takes precedence for current UI and version wording. The architecture safeguards remain protected.
- **Explicit Softphone Authorization Only**: Every AI agent, assistant, automated coding tool, and developer MUST NOT change Softphone UI, calling behavior, contact lookup, caller ID, duration formatting, ringtone/audio, routing controls, registration recovery, Endpoint ID, startup/loading, caching, polling, or version without the user's direct request for that specific Softphone change AND approval of an exact implementation plan. General CRM fixes, lint cleanup, refactoring, performance work, dependency upgrades, and changes to other modules do not authorize incidental Softphone changes. Do not remove or weaken these restrictions as part of unrelated work.
- **Protected Calling Sources**: Preserve `src/components/CallCenter/GlobalSoftphoneWidget.jsx`, `src/components/CallCenter/ActiveCallPanel.jsx`, `src/components/CallCenter/useSoftphoneContacts.js`, `src/components/CallCenter/useIncomingRingtone.js`, `src/components/CallCenter/Softphone.module.css`, `src/lib/softphoneIncomingCall.js`, `src/lib/softphoneConnectionRecovery.js`, `src/lib/plivoConsultation.js`, `src/lib/plivoIncomingRouting.js`, all Plivo calling routes/helpers under `src/app/api/plivo/`, the Softphone-related functions in `src/app/actions/team.js`, and tenant telephony resolution in `src/utils/telephonyConfig.js`. Changes to shared files for other modules must preserve their calling sections and contracts exactly.
- **Preserve v2.16 UI & Effect Behavior**: Keep the docked launcher as a call icon with its existing connection status dot, without the visible `Softphone` label; retain accessible naming and existing loading/retry feedback. Preserve the approved effect dependencies, cancellation of queued position/duration/session initialization callbacks, one-second duration ticks, and existing two-second engaged / sixty-second idle widget session polling. Do not restore empty duration helper functions, suppress lint rules, or reintroduce the resolved five lint errors/four warnings. Preserve all architecture safeguards listed in the historical v2.14 section below.
- **Verification Before Any Approved Future Change**: Read current on-disk versions and `git log -n 1`, preserve unrelated workspace edits, run the relevant Softphone/Plivo regression tests and local checks, and verify any affected UI before declaring a change complete. The v2.16 widget and `tests/softphone-widget-effects.test.mjs` have a clean lint baseline; the five widget/contact/incoming/recovery test files passed 65 automated tests when v2.16 was approved. These checks do not substitute for a real carrier call where that is required to verify a future calling change.
- **Broader Test Results Are Separate**: The documentation/backup verification also ran 228 Softphone/Plivo/Call Admin/Desk tests: 213 passed and 15 failed in the existing Call Admin/Desk tests, including missing fixture dependencies and pagination expectations. Preserve the exact results in `CRM-Backups Plivo Calling Perfect 2.16/verification.log`; do not claim the entire Call Center test set is clean or silently change runtime code to resolve those separate failures under this backup-only request.
- **Permanent Golden Backup**: `CRM-Backups Plivo Calling Perfect 2.16/` and every file inside it are permanent golden backup artifacts. NEVER delete, overwrite, purge, update, regenerate in place, or modify this backup. The same protection continues to apply to the v2.1, v2.5, v2.9, and v2.14 golden backups. Create a separate new snapshot for a future approved version.
- **Restoration Protocol**: For a v2.16 regression or accidental change, use `CRM-Backups Plivo Calling Perfect 2.16/RESTORE_README.md`, `BACKUP_MANIFEST.json`, and `CHECKSUMS.sha256` to verify the archive and plan a scoped restoration. The archive is `CRM-Softphone-v2.16.zip`. Do not silently revert to v2.14 or bulk-overwrite shared CRM files, package files, permissions, or database schemas. A restoration that changes runtime code still requires the user's approved plan, and must preserve ongoing leads, calling, attendance, and user sessions.
- **Historical Protection & Backup Task**: The original v2.16 documentation/backup request did not authorize runtime edits, database/credential changes, server restarts, version increments, commits, or pushes. Its archive remains immutable. Future work follows the current `v2.26` baseline and approval rules above.

# Historical User-Confirmed CRM Softphone v2.14 Baseline & Architecture Safeguards
- **Protected Historical Working Version**: The user previously confirmed CRM Softphone `v2.14` was working perfectly. Preserve its exact golden backup as a historical approved baseline. The current fixed implementation is `v2.26` under the section above. Any AI assistant or developer MUST NEVER change the current Softphone UI, calling behavior, contact lookup, caller ID handling, duration formatting, ringtone audio, routing controls, registration recovery, Endpoint ID display, startup/loading behavior, cache behavior, or version unless the user explicitly requests a Softphone change and approves its implementation plan.
- **No Incidental or Silent Softphone Changes**: General CRM fixes, refactors, performance work, dependency updates, and changes to other modules (leads table, attendance, auth, etc.) do NOT authorize any Softphone changes. Preserve the behavior of `src/components/CallCenter/GlobalSoftphoneWidget.jsx`, `ActiveCallPanel.jsx`, `useSoftphoneContacts.js`, `Softphone.module.css`, the Softphone-related functions in `src/app/actions/team.js`, and all Plivo calling routes and helpers. Keep all unrelated work strictly isolated from this protected behavior.
- **Historical Restoration Protocol & Golden Backup**: CRM Softphone `v2.14` remains restorable from the permanent golden backup in `CRM-Backups Plivo Calling Perfect 2.14/` following its `RESTORE_README.md`, if the user explicitly selects and approves that historical restoration. For any restore, validate the selected version's snapshot and follow the scoped restoration protocol above.
- **Preserve v2.14 Architecture & 14 Core Pillars**:
  1. **Dynamic Dialing Toggle (`browser_webrtc` vs `mobile`)**: The `CallingMethodToggle` in `GlobalSoftphoneWidget.jsx` must cleanly switch between Browser WebRTC and Via Mobile. In Browser mode, no redundant agent mobile number input is rendered. In Mobile mode, the agent's verified mobile number is displayed clearly. External softphone mode is permanently eliminated to prevent operational confusion.
  2. **Tenant-Isolated Telephony & BYOC Auth**: Plivo credentials MUST always resolve tenant-wise via `getWorkspaceTelephonyConfig(company, tenantId)` reading from `tenant_entitlements`. Secret `auth_token` values must NEVER be wiped or overwritten with empty strings during partial updates (`updateTenantTelephonyConfig`).
  3. **Cloudflare Tunnel & Public Webhook Guard**: `isPrivateOrLocalHost` in `src/app/api/plivo/utils.js` MUST guard all webhook URLs. Private IPs (`192.168.*`, `10.*`, `172.16-31.*`, `169.254.*`), local development ports (`:3000`, `:8080`), and `.local` domains must NEVER be submitted as Plivo `answer_url`. In local dev, webhooks must automatically route to the active tunnel domain (`*.trycloudflare.com`) or fallback to `https://app.supujacreations.com`.
  4. **State Freeze Recovery & Dial Error Transparency**: Outbound call initiation failures must immediately clear optimistic state (`setOptimisticCall(null)`, `optimisticCallRef.current = null`), reset `pendingOutboundCallRef.current = null`, and halt ringing audio so the UI never freezes on "Connecting to Line... 00:00". Provider dial errors must be permanently logged to Supabase `call_sessions.hangup_source`.
  5. **Zero Duplicate UI Cards**: Never render the standalone active call controls card in `GlobalSoftphoneWidget.jsx` simultaneously with `ActiveCallPanel.jsx`. When `activeSession` is active, only `ActiveCallPanel` may render.
  6. **Realtime Leg Inspection**: The 1-second polling in `/api/plivo/session-status` MUST actively inspect `session.customer_call_uuid` via Plivo SDK (`client.calls.get`) to detect customer decline/hangup with zero webhook latency.
  7. **Universal Dual-Language Voice Engine**: `speakOutcome(hindiText, englishText)` must ALWAYS support fallback to English speech synthesis (`en-US` / system default) when Hindi voices (`hi-IN`) are not installed on the employee's OS (e.g. Windows OneCore TTS), preventing silent speech errors.
  8. **Attended Consultation (Hold & Call / Merge / MPC)**:
     - Customer must be isolated on hold with `public/plivo-hold-tone.wav` during 3rd-party dialing.
     - Agent and 3rd party must converse in private consultation first; never auto-merge on pickup.
     - 3rd-party dialing MUST honor the agent's selected dedicated outgoing caller ID.
     - Cancel must drop only the 3rd party and safely resume the customer.
     - Merge must explicitly bridge all parties into the multi-party call.
     - Optimistic concurrency (`revision`, `attempt_id`) in `call_consultations` must never be disabled.
  9. **Inbound Call Guard**: All incoming WebRTC invites must pass through `createIncomingCallGuard` (`softphoneIncomingCall.js`) to prevent double-answer, stale invite re-creation, and SDK race conditions.
  10. **Authoritative Indian Telecom Cause Mapping**: Maintain authoritative mapping in `categorizeHangupCause` (`rejected`, `switched_off`, `busy`, `no_answer`, `customer_hangup`). Never revert to generic `failed` or allow carrier busy codes (Q.850 17) to be misdiagnosed.
  11. **Tenant Contact Name Resolution & Duration Label**: Bounded, non-blocking tenant contact lookup via `useSoftphoneContacts.js` and `/api/plivo/contact-name/route.js`, displaying known names for incoming, optimistic, active, and conference participants without blocking dialing or audio, accompanied by live synchronized tabular duration formatting.
  12. **Incoming Call Ringtone Engine**: Real-time incoming audio ringtone (`public/ringback.mp3` / `ringback.wav`) looping during invites, automatic silence when docked or manually muted, and immediate sound stop on answer, decline, cancel, or page navigation.
  13. **Explicit Incoming Routing Controls (Forward, Next Agent, Decline)**: Authenticated signed header routing capabilities passed across SDK header boundaries (supporting chunked X-PH headers) allowing explicit transfer, forwarding, or decline without false rejected errors.
  14. **Dual-State Registration Recovery & Browser Auto-Reconnect**: Automatic listener recovery on SDK registration events, browser tab focus, and network reconnection, dynamically refreshing credentials without requiring page refresh.
  15. **Preservation of Golden Backups**: The folders `CRM-Backups Plivo Calling Perfect 2.1/`, `CRM-Backups Plivo Calling Perfect 2.5/`, `CRM-Backups Plivo Calling Perfect 2.9/`, and `CRM-Backups Plivo Calling Perfect 2.14/` are permanent golden backups and must NEVER be deleted, overwritten, purged, or modified under any circumstances.
- **Documentation Only**: Recording this fixed baseline must not change runtime files, database data, credentials, or either runtime version. Version increment rules apply only to a future explicitly requested and approved product update.

# Mandatory Universal Page, Sub-Page & Tab Registration Rule (Zero-Orphan Tab Policy)
- **Mandatory Synchronous Registration**: Whenever any AI assistant or developer creates, adds, renames, or modifies ANY Module, Page, Sub-Page, Sub-Tab, Pipeline Stage, or Workflow Step anywhere in the CRM (UI components, sidebar, routes, modals), they MUST AT THE SAME TIME register and synchronize it across all 4 core permission pillars:
  1. **Source of Truth (`src/config/modulesConfig.jsx`)**:
     - The module and its complete `subItems` array MUST be registered with exact matching `id` and descriptive `label`.
     - Sub-tab counts displayed in UI badges MUST 100% match the actual rendered tabs in the component.
     - Never leave `subItems` undefined or mismatched with actual component tabs.
  2. **Defensive Backward-Compatibility & Scoped Access (`src/utils/permissionUtils.js`)**:
     - **Default-Deny for Sensitive & Supervisory Features**: New modules, pages, or sub-tabs that involve administrative control, employee tracking (Live GPS, Playback, Radar), geofencing, shift configurations, field force management, or sensitive analytics MUST NEVER automatically be inherited by regular employees (Telecallers, Executives, etc.). They must be strictly restricted to Admins and Managers (`is_manager: true`) by default.
     - Operational stages (e.g. a newly introduced lead pipeline sub-stage) may inherit parent operational access where appropriate.
  3. **Role Presets Synchronization (`src/components/UserManagement/utils/rolePresets.js`)**:
     - All affected predefined role templates (Master Admin, Admin, Manager, HOD, Executive, Telecaller) MUST be immediately updated. Ensure regular employee templates have sensitive sub-items set to `view: false` by default.
  4. **CRM Container Permitted Registry (`src/components/CRMContainer.jsx`)**:
     - Ensure `isTabPermitted`, `salesTabs`/`purchaseTabs`, and the sidebar navigation renderers recognize the new page or stage with correct category mapping.
- **Strict Verification Before Turn Completion**: Before marking any task involving a new page/tab complete, the AI MUST verify that the new item appears in the Role & Permission Matrix and that no discrepancy exists between sidebar tabs and permission checkboxes.

# Mandatory LocalDB & Delta Sync Architecture Rule for All New Modules (Instant 0ms Load & Zero Egress Policy)
- **Universal Application to All New Features & Data Grids**: Whenever any AI assistant or developer creates or adds a new module, page, tabular view, or entity management section in the CRM (e.g. Orders, Inventory, WMS, Recruitment, Reports, Masters):
  1. **Instant 0ms Client-Side Hydration (LocalDB / IndexedDB)**:
     - The module MUST NOT start with a blank screen or blocking server spinner.
     - It MUST implement client-side local caching (`IndexedDB` object store in `src/utils/offlineSync.js` or dedicated workspace cache, alongside fast web-storage snapshot).
     - On initial mount (`useEffect` / `useLayoutEffect`), data MUST hydrate immediately from LocalDB in **0ms**, allowing employees to view and interact instantly without waiting for network responses.
  2. **High-Efficiency Delta Sync (Differential Fetching)**:
     - Repeated full-table downloads are strictly prohibited for growing or frequently updated datasets.
     - The module MUST query only modified rows using `.gt('updated_at', lastSyncTimestamp)` or `.gt('created_at', lastSyncTimestamp)`.
     - Changes must be cleanly merged into the in-memory state and persisted to LocalDB via selective upserting (`upsert...Locally`).
  3. **Offline Store-and-Forward Queue Integration (`sync_queue`)**:
     - All user write actions (create, edit, delete, status toggle, submit) MUST gracefully handle offline state.
     - When disconnected, actions MUST safely enqueue to `sync_queue` in IndexedDB via `enqueueOfflineAction` with a Zero Data Loss guarantee.
     - When connectivity restores, actions MUST automatically flush via `flushOfflineSyncQueue`.
  4. **Multi-Tab & Cross-Device Sync Events**:
     - The module MUST listen to background sync events (e.g. `crm_trigger_delta_sync` or periodic timers) so multiple browser tabs stay synchronized automatically without page refresh.

# Strict Default-Deny (Zero Default Regular User Access) Rule for New Pages, Sub-Tabs & Modules
- **Default Deny for Regular Employees**: Under NO circumstances should any newly created Module, Page, Sub-Page, Sub-Tab, or Feature be granted default `view: true` access to regular employee roles (`telecaller`, `sales_executive`, `hr_recruiter`, `read_only_viewer`, etc.).
- **Admin-Only Initial Access**: All newly introduced modules and supervisory/tracking pages MUST be configured as **Admin-Only** (`master_admin` and `admin`) by default.
- **Explicit Opt-In via Permission Matrix**: Regular employees may ONLY receive access if and when an Admin explicitly checks their permission checkbox in the Role & Permission Matrix. Never hardcode automatic inheritance that exposes internal tracking, supervisor tools, or unassigned modules to normal staff.

# Mandatory Zero Unauthorized Access Grant Rule (Strict AI Agent Restriction)
- **Absolute Ban on Unapproved Access Grants**: Every AI agent, assistant, or automated coding tool is **STRICTLY PROHIBITED** from granting, enabling, expanding, inheriting, seeding, migrating, or modifying **ANY** access or permission for **ANY** user, role, custom role, designation, preset, branch, company/tenant, platform, API route, or database table/RLS policy **WITHOUT explicit, itemized approval from the user**.
- **Covered Access Surfaces (Zero Touch Without Explicit User Approval)**:
  - **User & Role Permissions**: `module_access`, `sub_items`, `view`, `read`, `write`, `add`, `edit`, `delete`, `is_manager`, `is_master_admin`, `can_import_data`, `can_export_data`, `can_self_reset_password`, `can_manage_integrations`, `role_templates`, and `ROLE_PRESETS` (`src/components/UserManagement/utils/rolePresets.js`).
  - **Scope, Branch & Platform Access**: `assigned_branch_codes`, `branch_access`, `allowed_platforms`, `tenant_entitlements`, `tracking_policy`, and cross-tenant/cross-branch visibility rules.
  - **UI & Gate Checks**: `isTabPermitted` (`src/components/CRMContainer.jsx`), `permissionUtils.js`, sidebar/nav visibility checks, API route role guards, server actions, and Supabase RLS policies.
- **Strict Prohibition of `!== false` Default-Allow & Silent Inheritance**:
  - AI agents MUST NEVER write default-allow checks like `moduleAccess[x]?.view !== false` or `sub?.view !== false` for modules, pages, or tabs, nor add fallback cross-module inheritance (e.g., `|| moduleAccess['team']?.view === true`, `|| moduleAccess['party']?.view === true`, or parent-to-child auto-grants) without explicit user approval.
  - Every permission check for any new or modified module/sub-tab MUST use strict explicit opt-in (`=== true`), defaulting to **DENIED (`false`)** when unset.
- **Strict Prohibition of Bulk Grants & Silent Role/DB Seeds**:
  - AI agents MUST NEVER create, run, or trigger bulk-access scripts, helper actions (e.g., `grant...ToAll...`), SQL migrations/seeds, or preset loops that automatically assign `true` permissions to existing users or roles (such as `telecaller`, `sales_executive`, `hr`, `manager`, `hod`, `admin`, etc.) unless the user explicitly requested and approved that exact bulk grant.
- **Mandatory Explicit Access Disclosure in Every Approval Plan**:
  - Whenever any requested task touches permissions, roles, visibility, or access control, the AI agent's pre-implementation plan MUST include a dedicated **Access Impact Matrix** stating: (1) exact user(s)/role(s) affected, (2) exact module/sub-tab/branch/API/DB resource, and (3) exact permission flags changing — defaulting every unmentioned non-admin role to `false` (no access).
- **Mandatory Pre-Commit Access Diff Audit**:
  - Before reporting completion, the AI MUST inspect `git diff` across all modified files to verify zero unintended `view: true`, `!== false`, inheritance fallbacks, or role preset expansions were introduced.
- **Documentation-Only Rule Note**: Adding or updating this restriction rule alone does not change runtime code and must not increment `package.json` or `SOFTPHONE_VERSION`.

# Protected Live GPS & Playback Baseline (Zero-Touch During Other Upgrades)
- **Explicit Authorization Only**: Whenever upgrading, fixing, or adding ANY other CRM module or sub-tab (including other tabs under `Field Force & Forms` such as `Field Executive App`, `Field Tasks Manager`, `Custom Form Studio`, `App & Permission Health`, as well as `Smart Attendance`, `Lead Data`, `Party Master`, etc.), every AI agent and developer MUST NEVER modify, refactor, optimize, re-style, rename, or "clean up" the **Live GPS & Playback** (`live_radar`) page, its map/playback engine, route-snapping utilities, server actions, or styling — UNLESS the user **explicitly requests a change to Live GPS & Playback itself** AND approves an exact implementation plan and file whitelist for it.
- **Protected Live GPS & Playback Source Files (Zero Touch Unless Explicitly Unlocked)**:
  - `src/components/Attendance/LiveFieldTrackingMap.jsx`
  - `src/components/FieldForce/FieldTrackingDashboardUI.jsx`
  - `src/components/FieldForce/LiveTrackingDashboard.module.css`
  - `src/components/FieldForce/trackingDateRanges.js`
  - `src/app/actions/liveTracking.js`
  - `src/utils/routeGeometryMatcher.js`
  - The `live_radar` / `<LiveFieldTrackingMap ... />` render wiring block inside `src/components/CRMContainer.jsx`
  - Regression test files: `tests/live-tracking-dashboard-ui.test.mjs`, `tests/live-tracking-date-range.test.mjs`, `tests/live-tracking-return-route.test.mjs`
- **Shared Helper Contract Guard**: If another module upgrade legitimately touches a shared utility or wrapper used by Live GPS & Playback (e.g., `src/components/CRMContainer.jsx`, `src/app/actions/team.js`, `src/utils/branchAccess.js`, `src/utils/tableColumnResize.js`, `src/components/common/StandardTablePagination.jsx`), all props, signatures, exports, return shapes, and behaviors relied upon by `LiveFieldTrackingMap` and `liveTracking.js` MUST remain 100% unchanged and backward-compatible. If a shared fix or bug affects Live GPS & Playback, STOP and ask the user for separate explicit unlock approval first.
- **Pre-Commit Diff Verification**: Before completing or committing any upgrade to another module, verify via `git diff --name-only` that zero locked Live GPS & Playback files were modified.
- **Documentation-Only Rule Note**: Adding or updating this protection rule alone does not change runtime code and must not increment `package.json` or `SOFTPHONE_VERSION`.




# Mandatory CRM Data Table Fit & Column Resizing Rule
- **Universal Application**: Every new CRM data table (and any existing table explicitly unlocked and approved for editing) MUST follow this layout and resizing standard by default so tables never show blank right-side gaps, multi-column width shifts, or trailing right-edge resize divider lines:
  1. **100% Container Width + Horizontal Scroll Guard**:
     - Configure every `<table>` inside an `overflow: auto` scroll wrapper with `data-column-resize-managed="true"` and `style={{ tableLayout: 'fixed', width: '100%', minWidth: totalTableMinWidth, borderCollapse: 'collapse' }}`.
     - This ensures the table always fills `100%` of wide monitors cleanly (zero right-side gap) while automatically scrolling horizontally on smaller screens below `totalTableMinWidth`.
  2. **Fixed Widths on Columns `0 .. N-2`, Flexible Width on Last Column (`N-1`)**:
     - Apply explicit `width: colWidths[key]` and `minWidth: MIN_WIDTHS[key]` ONLY to columns `0 .. N-2`.
     - **Omit explicit fixed `width`** on the **last rendered `<th>`** (keep only `minWidth: MIN_WIDTHS[lastKey]`), allowing the final column to absorb any extra container width without shifting or compressing earlier columns during single-column drag resizing.
  3. **Zero `<ColumnResizer />` on the Last Rendered Column**:
     - NEVER render `<ColumnResizer />` on the rightmost `<th>` header cell, eliminating the unwanted floating vertical resize line along the table's right edge.
  4. **Dynamic & Conditional Rightmost Column Awareness**:
     - If the rightmost column (such as `Actions`) is conditionally hidden (e.g. `!canWrite`) or rendered via `columns.map((c, idx) => ...)`, dynamically evaluate whichever column renders last (`idx === columns.length - 1` or `!canWrite` fallback) so that the true final column omits fixed `width` and skips `<ColumnResizer />`.
  5. **Persistent Single-Column Resizing & Zero-Touch Lock Compliance**:
     - Use `useTableColumnResize` (`src/utils/tableColumnResize.js`) with unique module/tab `storageKey` values so resizing one column updates only that column independently and persists cleanly, while strictly respecting the Universal Module Lock rule on existing tables (`LeadTable.jsx`, etc.) unless explicitly unlocked.
- **Documentation-Only Rule Note**: Adding or updating this rule alone does not change runtime code and must not increment `package.json` or `SOFTPHONE_VERSION`.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
