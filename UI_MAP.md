# UI → Files Map

Use this before opening code. Paths are relative to `lingotrust-translate/`.
Styles for all UI live in `client/src/styles.css`. Entry: `client/src/main.jsx` → `App.jsx`.
Since 3 Dec 2026 `App.jsx` is split: where the table says `App.jsx` (`Name`), the component `Name` is now in `client/src/components/Name.jsx`
(the translate screen itself: `components/TranslateView.jsx`); helpers are in `client/src/lib/` and `client/src/hooks/`. See FUNC_MAP.md.

| UI element / screen | Primary file(s) | Related API / server |
|---|---|---|
| Loading splash (skeleton) | `client/src/App.jsx` (`App`, `authReady`); styles `.loading-screen` | `GET /api/me` → `server/src/routes/auth.js` |
| Login screen (split aside + form, Sign in) | `client/src/App.jsx` (`LoginScreen`, `productHeading`); styles `.login-shell`. Default brand keeps the wordmark and heading “Translate” | `POST /api/login`; `GET /api/me` `appName` → `routes/auth.js`, `auth.js`; rate limit `util/loginRateLimit.js` (progressive delay + 20/min IP burst + 10 fails / 15 min lock) |
| Login error banner | `App.jsx` (`LoginScreen` error) | login route |
| Top header / brand (logo + product name) | `App.jsx` (`BrandLogo`, header `.top`, `productHeading`); `client/public/lingotrust-logo.png`, `client/public/lingotrust-logo-dark.png`; styles `.logo` `.brand`. Default name keeps the purple LingoTrust theme, wordmark, and heading “Translate”. Another `appName` uses `data-product="custom"` (basetloc.com: `#050d18`, `#01bffb`, Geist, Space Grotesk) and that name instead of the wordmark | `GET /api/me` `appName` (`APP_NAME`, default LingoTrust Translate) |
| Browser icon / document title | `client/index.html` (default title); hosted HTML title rewritten in `server/src/index.js`; tab title set in `App.jsx` | `GET /api/me` `appName` |
| Login aside brand logo | `App.jsx` (`LoginScreen`, `BrandLogo` `onBrand`). Solid purple panel (`prefers-reduced-transparency`) uses `lingotrust-logo-dark.png`, rendered white so both words stay visible. Light panel and header keep `lingotrust-logo.png` | — |
| Auth bar (username · admin · photo or initials) | `App.jsx` (`.auth-bar`, `UserAvatar`) | `/api/me`, `POST/DELETE /api/me/avatar` → `routes/auth.js` `setUserAvatar` |
| **Manage** / **Back to translate** | `App.jsx` (`showAdmin`, admin button) | — |
| **Sign out** | `App.jsx` (`logout`) | `POST /api/logout` → `auth.js` `clearSessionCookie` |
| Manage users panel (list + **Add user** / **Edit** dialog: role, process, word quota) | `App.jsx` (`ManageUsers`, `UserEditorDialog`) | `/api/users*` → `routes/auth.js`, `auth.js` CRUD; password ≥12 + upper/lower + number + special + common-list + not username + not repeated |
| **Word quota** card (non-admin users with a limit) | `App.jsx` (translate view); styles `.quota-card` | `/api/me`, `/api/meta` `wordQuota`; blocked at `POST /api/translate` |
| **Customers** admin list (add/edit/remove, template ID, one pass vs three-step) | `App.jsx` (`ManageCustomers`); styles `.customer-admin-form` `.lock-checks` | `/api/customers*` → `routes/customers.js`, `services/customers.js` |
| Admin import local data (users/customers/word-stats) | `routes/adminSync.js` `POST /api/admin/import-local-data` | `auth.importUsersSnapshot`, `customers.importCustomersSnapshot`, `wordStats.importWordStatsSnapshot` |
| Error / meta error banner (translate view) | `App.jsx` | `/api/meta`, translate status |
| **Template Type** picker (was Customer) | `App.jsx` (`customerId`); styles `.setup-option` | `GET /api/meta` `customers` → `server/src/services/customers.js` |
| No process assigned (empty customer list) | `App.jsx` (`noCustomer`) | Translate disabled until admin assigns a process |
| **Languages** card (From select + flag) | `App.jsx` (`sourceLang`, `setSource`, `LangFlag`) | `GET /api/meta` → `routes/translate.js` |
| **To** multi-select (trigger, search, checkboxes, flags) | `App.jsx` (`targetLangs`, multi-select, `LangFlag`) | same `/api/meta` languages |
| **Files** card / dropzone / browse | `App.jsx` (`.drop`, `addFiles`, `onDrop`) | upload via `POST /api/translate` |
| Format chips preview | `App.jsx` (`previewFormats`) | `meta.fileExtensions` from TMS |
| File list rows + remove (✕) | `App.jsx` (`files` state) | — |
| **Translate** button | `App.jsx` (`startTranslate`) | `POST /api/translate` → `pipeline.js`; dimmed while translating or after job done until **New translate** |
| **Progress** card / bar / status pills | `App.jsx` (`run` poll); failed files show real `f.error` from pipeline | `GET /api/translate/:id` |
| Per-file / per-WF **Download** links | `App.jsx` (download `<a>`) | `GET /api/translate/:id/files/:fileId/download` |
| **Download all** | `App.jsx` | `GET /api/translate/:id/download-all` (zip) |
| **New translate** (Progress, after done/fail) | `App.jsx` (`startNewTranslate`) | Clears Progress + files; re-enables Translate |
| Footer note | `App.jsx` | — |
| Tab open / close (local) | `App.jsx` (heartbeat + `pagehide`) | `POST /api/heartbeat`, `/api/shutdown` → `server/src/index.js` |

## Notes

- There is **one** React component file for product UI: `client/src/App.jsx`. Almost every button lives there.
- Built static UI served from `server/public/` (rebuild client after UI changes).
- Vendor / TMS brand names must not appear in UI copy.
