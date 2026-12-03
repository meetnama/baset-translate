# Function / Symbol → Files Map

Entry points only. Paths relative to `lingotrust-translate/`. Prefer this over repo-wide search.

## Client (`client/src/App.jsx`)

| Symbol | Role |
|---|---|
| `api` | `fetch` helper with credentials |
| `LoginScreen` | Login UI + `/api/login` |
| `ManageUsers` | Admin user CRUD + customer lock |
| `ManageCustomers` | Admin customer list (name, template ID, one pass / three-step) |
| `ManageWordStats` | Admin word-count totals by date + delete period |
| `App` | Auth gate, translate UI, local heartbeat, polling |
| `startTranslate` | POST multipart translate + poll status (`customerId`) |
| `logout` | Clear run + `/api/logout` |
| `addFiles` / `onDrop` / `startNewTranslate` | File list + empty/type checks; reset after done job |
| `checkUploadFiles` | Reject empty / unknown types before send |
| `setSource` / `toggleTarget` / `LangFlag` / `UserAvatar` | Language flags; header photo upload or initials |
| `customerId` | Selected customer (filtered by user lock) |

Styles: `client/src/styles.css`. Bootstrap: `client/src/main.jsx`.

**Where each symbol lives since 3 Dec 2026** (`App.jsx` was one file of 1,989 lines; same code, moved unchanged):

| File under `client/src/` | Symbols |
|---|---|
| `App.jsx` | `App` (state, effects, `startTranslate`, `logout`, `addFiles`, `onDrop`, `startNewTranslate`, `setSource`, `toggleTarget`, header) |
| `components/TranslateView.jsx` | the translate screen that `App` shows (languages, files, progress, downloads); gets its values from `App` as props |
| `components/LoginScreen.jsx`, `ManageUsers.jsx`, `UserEditorDialog.jsx`, `ManageCustomers.jsx`, `ManageWordStats.jsx` | the screens of the same names |
| `components/Lang.jsx`, `UserAvatar.jsx`, `BrandLogo.jsx` | `LangFlag`, `LangName`, `UserAvatar`, `BrandLogo` |
| `hooks/useSmoothProgress.js` | `useSmoothProgress` |
| `lib/api.js`, `lib/runs.js`, `lib/format.js` | `api`; `rememberRun`, `forgetRun`, `recalledRunId`, `POLL_MAX_FAILURES`; `productHeading`, `bytes`, `extOf`, `checkUploadFiles` |
| `lib/passwords.js`, `lib/flags.js`, `lib/users.js` | `validatePasswordClient`, `PASSWORD_HINT`; `flagIso`; `userInitials`, `processLabel`, `userSummaryLine`, `quotaLabel`, `formatStatDate` |

## HTTP / process (`server/src/index.js`)

| Symbol | Role |
|---|---|
| `armWatchdog` | Local-only: exit if heartbeats stop (~150s), never while a run is active (util/localLifecycle.js) |
| `publicApi` set | Paths that skip auth (`/login`, `/logout`, `/me`, `/health`, `/heartbeat`, `/shutdown`) |
| `POST /api/heartbeat` | Keepalive; cancels pending shutdown |
| `POST|GET /api/shutdown` | Local: exit after short grace (refresh-safe); ignored when hosted |
| hosted `AUTH_SECRET` check | Refuse default secret on Render |

## Config (`server/src/config.js`)

| Export area | Role |
|---|---|
| `hosted` | `RENDER` / `HOSTED` |
| `auth.*` | Admin bootstrap, secret, session, `syncAdminPassword`, `secureCookie` |
| `corsOrigin` | Allow-list string; enforced by `util/corsAllowlist.js` (no arbitrary Origin reflect) |
| `appName` | `APP_NAME` or `LingoTrust Translate`. Public on `GET /api/me`. Server rewrites the HTML `<title>`. A different name also sets `data-product="custom"` (basetloc.com navy/cyan theme) so the page does not use the LingoTrust theme |
| `tms.*` | TMS URL/token, 3-step + AI template UIDs, `wf3MtId`, `defaultSetup` |
| `mode` | `live` vs `mock` |
| dirs | `dataDir`, `runsDir`, `publicDir` |

## Auth (`server/src/auth.js`)

| Symbol | Role |
|---|---|
| `bootstrapUsers` / `ensureAdminFromEnv` / `loadFromDisk` / `persist` | `data/users.json` lifecycle |
| `hashPassword` / `verifyPassword` | scrypt |
| `authenticate` | Login check |
| `validatePasswordStrength` | New/changed passwords: ≥12, upper+lower, number, special, not common, not the username, not a repeated pattern. Stored with scrypt |
| `signToken` / `verifyToken` | HMAC session cookie |
| `setSessionCookie` / `clearSessionCookie` / `readSession` | Cookie `lt_session` |
| `requireAuth` / `requireAdmin` | Middleware |
| `listUsers` / `createUser` / `setUserPassword` / `setUserRole` / `setUserCustomers` / `setUserWordQuota` / `deleteUser` / `setUserAvatar` / `clearUserAvatar` / `readUserAvatar` | Admin CRUD; signed-in photo stored under `data/avatars` (PNG, JPEG, WEBP, GIF, 2 MB) |
| `importUsersSnapshot` | Replace all users from local snapshot (keeps hashes) |
| `getQuotaStatus` / `userQuotaAllowsTranslate` / `reserveRunQuota` / `commitQuotaHold` | Word limit includes in-flight holds; one running job per limited user; comma-joined text counts as separate words; the higher of that count and the service count is charged before MT |
| `getAllowedCustomerIds` / `userCanUseCustomer` / `stripCustomerFromUsers` | Lock a user to one or more customers |
| `authEnabled` / `isAdmin` | Gates |

Routes: `server/src/routes/auth.js` → `/me`, `/login` (progressive delay + burst cap + lock via `util/loginRateLimit.js`, lock saved in `data/login-rate-limit.json`), `/logout`, `/users` CRUD.  
Hosted sync: `server/src/routes/adminSync.js` → `POST /api/admin/import-local-data`. Script: `scripts/sync-local-data-to-render.js`.

## Translate routes (`server/src/routes/translate.js`)

| Symbol / route | Role |
|---|---|
| multer `storage` / `uuidSlice` / `cleanupUploads` | Unique upload names; unlink on fail |
| `decodeMultipartFilename` (`util/filenames.js`) | Fix UTF-8 upload names (Arabic/CJK/etc.) after multer Latin-1 |
| `scanUploadForPromptInjection` / `estimateUploadWords` / `sanitizeUploadBuffer` (`util/promptSafety.js`) | Extract Office/PDF/RTF text the same way (Office: text runs only via `officeZipText`, read from the central directory; Base64 counts only when it decodes to readable prose); RTF is saved as plain text before the job; strip hidden fields, comments, and custom XML; reject injection text; block downloads that add a new link or grow like a dumped instruction sheet; strip scripts from HTML downloads |
| `GET /meta` | Languages + extensions + `customers` (filtered by user lock) |
| `POST /translate` | Start run (`customerId`); reject unknown language codes before a job is created; reject old `.ppt` / `.doc` / `.xls` before a job; reject empty/odd files; quota + injection gates |
| `GET /translate/:id` | Poll public run |
| `GET .../files/:fileId/download` | Single / `downloadId` WF download |
| `GET .../download-all` | Zip from `downloads[]` |

## Pipeline (`server/src/services/pipeline.js`)

| Symbol | Role |
|---|---|
| `createRun` | Queue run, kick `processRun`; reserves estimated words before start (`reserveRunQuota`) |
| `getRun` / `getRunInternal` / `publicRun` | Status for API |
| `processRun` / `processFile` | Customer template; one-pass = 1 download; Full workflow = 3-step; quota charges the larger of the source and the finished translation (Chinese and Japanese per character); download leak scan |
| `publicDownloads` | Hide extra step files for one-pass jobs |
| `projectDateTimeName` | Unique TMS project names |
| `pruneOldRuns` | Drop finished runs after 6h |
| `isEmptyUploadBuffer` | Reject empty/BOM-only |
| `setProgress` | Aggregate file statuses |

## Customers (`server/src/services/customers.js`)

| Symbol | Role |
|---|---|
| `listCustomers` / `createCustomer` / `updateCustomer` / `deleteCustomer` | Persist `data/customers.json` |
| `publicForUser` | Names for `/meta` (no vendor names); honors user lock |
| `resolveSetup` | Customer id → template + one-pass vs three-step |

Seeds: `premium-ai` (“Premium AI”, one-pass) + `full-workflow` (“Full workflow”, 3-step template `FZg60dEA9Yj4nyvp1ka1K4`).

Routes: `server/src/routes/customers.js` → `/customers` CRUD (admin).

## Word stats (`server/src/services/wordStats.js`)

| Symbol | Role |
|---|---|
| `recordWordStat` | Persist one job’s analysis totals (includes `username`) |
| `getUserWordUsage` | Sum words used by one user |
| `listSummary` | Group by date + grand totals |
| `deleteByDateRange` | Remove records in inclusive date range |

Routes: `server/src/routes/wordStats.js` → `GET/DELETE /word-stats` (admin).

Pipeline: after a successful download, poll project analysis via `runProjectWordAnalysis({ projectUid })` (fallback: `getJob` detail `wordsCount` — list omits it) → `recordWordStat`. Failed files are not counted. Does **not** create a second analysis.

## Translation setups (`server/src/services/setups.js`)

Thin re-export of `customers.js` (`resolveSetup`, `publicSetups`).

## TMS

| Symbol | File |
|---|---|
| `createTmsClient` | `server/src/tms/index.js` |
| `LiveTmsClient` | `server/src/tms/client.js` |
| `MockTmsClient` | `server/src/tms/mock.js` |
| `TMS_FILE_EXTENSIONS` / `FALLBACK_LANGUAGES` | `server/src/tms/formats.js` |

### `LiveTmsClient` methods (same interface on mock)

`ping`, `listLanguages`, `listFileExtensions`, `listMachineTranslateSettings`, `getDefaultMtUid`, `createProject`, `setProjectMtSettings`, `createJob`, `getAsync`, `waitAsync` (default wait `TMS_ASYNC_TIMEOUT_MS` / 30 min; surfaces real async errors), `listProjectJobs` (pages of 50), `getProject`, `setProjectMtEngine`, `preTranslate`, `setJobsStatus`, `downloadTarget`, `listProjectAnalyses`, `getAnalysis`, `getJob`, `listJobSegments` (reject a long sentence that came back empty or as a copied code word), `runProjectWordAnalysis` (analysis if present; else job-detail `wordsCount` without a long empty wait), `parseAnalysisSummary` (+ private `_ensureAuthHeader`, `_headers`, `_request`).

| `publicErrorText` / `upstreamErrorMessage` | `server/src/util/publicError.js` — user-facing errors keep the real reason, without vendor names |

## Deploy / ops (docs, not runtime)

| Concern | File(s) |
|---|---|
| Render blueprint | `render.yaml` |
| Deploy notes | `docs/DEPLOY-RENDER.md` |
| Namecheap cPanel deployment | `docs/DEPLOY-CPANEL.md` |
| TMS API notes | `docs/TMS_API_REFERENCE.md` |
| Docker | `Dockerfile`, `docker-compose.yml` |
| Env template | `.env.example` |
| Session memory | `MEMORY.md` |
| Parent start scripts | `../Start the app/` |
| Parent Word guides | `../User guides/` |

`cat-analysis/` was removed from this workspace (unrelated to LingoTrust Translate).
