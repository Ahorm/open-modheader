# ModHeader

**Privacy-first HTTP Header Editor for Chrome (Manifest V3).**

ModHeader lets developers, QA and security engineers create local rules that **set, append, or remove HTTP request and response headers** on sites they select — with profiles, per-site scoping, tab-only rules, and local JSON import/export.

> **Privacy statement:** ModHeader processes rule configuration locally on your device. It does not collect, transmit, sell, or share browsing history, visited URLs, HTTP headers, rule values, or authentication tokens. Site access is requested only when you create a rule for a site. No backend, no analytics, no remote code. See [PRIVACY.md](PRIVACY.md).

## Features

- Request & response header rules: `Set`, `Append` (Chrome allowlist enforced), `Remove`
- Scoping: current site, domain + subdomains, exact URL prefix, custom DNR `urlFilter`, regex, all granted sites
- Filters: HTTP methods, resource types, first/third-party, initiator domains, exclusions
- Profiles with priorities, colors, and one-click enable/disable
- Lifetimes: persistent, until browser closes, current tab only
- Optional host permissions requested per-site on user gesture — no `<all_urls>` at install
- Global pause, badge with active rule count, conflict detection, rule test tool
- Sensitive header handling: masked values, session storage, excluded from export by default
- JSON import/export with schema validation and sanitization
- Light/dark themes, English/Russian UI, keyboard accessible (WCAG AA targets)

## Prerequisites

- Node.js ≥ 20
- npm ≥ 10
- Google Chrome ≥ 120

## Getting started

```bash
npm install
npm run build        # typecheck + production build into dist/
npm run dev          # watch build (development mode)
npm run test         # unit tests (Vitest)
npm run test:e2e     # extension E2E tests (requires Playwright; see tests/e2e)
npm run lint         # ESLint
npm run typecheck    # tsc --noEmit
npm run package      # tests + build + Chrome Web Store zip in release/
```

The E2E suite launches Playwright's Chrome for Testing with the unpacked extension and a local
echo server. Run `npx playwright install chromium` once after installing dependencies. Set
`PLAYWRIGHT_CHROME_PATH` to exercise a Chrome build that permits command-line extension loading.

### Load unpacked

1. Run `npm run build`.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and choose the `dist/` folder.

## Architecture

```text
Popup React UI ─────────────┐
                            │ runtime messages (typed, validated)
Options React UI ───────────┼────────────────────┐
                            ▼                    ▼
                    Service Worker       chrome.storage local/session
                            │            (source of truth)
                            ▼
                    Rule Compiler
             ┌──────────────┴──────────────┐
             ▼                             ▼
   DNR Dynamic Rules              DNR Session Rules
   (persistent rules)             (session/tab rules)
```

- `src/core` — data model, constants, typed message protocol, error model
- `src/rules` — validation, DNR compiler, pure matcher, conflict detector, priorities, DNR ID registry, presets
- `src/permissions` — origin builder + permission service (optional host permissions)
- `src/storage` — repository over `chrome.storage`, sequential migrations
- `src/import-export` — zod schema, sanitizing importer, secret-safe exporter
- `src/background` — service worker: message router, lifecycle, atomic DNR reconciliation, badge
- `src/popup`, `src/options` — React UIs; `src/i18n` — en/ru dictionaries

The logical model in `chrome.storage.local` is the **source of truth**; DNR rules are derived state and reconciled atomically (`updateDynamicRules` / `updateSessionRules` with full remove+add per transaction).

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Store profiles, rules and settings locally |
| `activeTab` | Read the active tab URL when you open the popup |
| `declarativeNetRequestWithHostAccess` | Apply header rules on sites you granted access to |
| `optional_host_permissions` (`http(s)://*/*`) | Requested per-site, only on user gesture, when a rule needs it |

No `webRequest`, no content scripts, no remote code.

## Import / export format

`modheader-export.json`:

```json
{
  "format": "modheader",
  "formatVersion": 1,
  "exportedAt": "2026-07-18T12:00:00.000Z",
  "appVersion": "0.1.0",
  "containsSecrets": false,
  "profiles": [ { "name": "Staging QA", "rules": [ /* … */ ] } ]
}
```

- Sensitive values are **excluded by default**; opting in flags the file with `containsSecrets: true`.
- Imports are parsed with plain `JSON.parse`, schema-validated, sanitized (CR/LF, control chars, prototype-pollution keys rejected), and all internal IDs are regenerated.
- Limits: 2 MB file, 1000 profiles, 4000 rules.

## Security reporting

Please report security issues privately to: `security@example.com` (placeholder — replace before release).

## Chrome Web Store release steps

1. `npm run test && npm run build`
2. Verify `dist/manifest.json` requests only the permissions listed above.
3. Manual audit: production build performs no external network requests, console prints no header values.
4. Zip the `dist/` directory and upload via the Chrome Web Store developer dashboard.
5. Fill the privacy disclosures (no data collected) consistent with [PRIVACY.md](PRIVACY.md).
6. Before public release, re-verify the name/trademark availability of “ModHeader” and the current Chrome DNR limits and policies.

## License

Proprietary software. Copyright (c) 2026 ModHeaderGroup. All rights reserved.
See [LICENSE](LICENSE).
