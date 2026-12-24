# Security headers and content security policy

What the panel sends with every page, and the other measures in the code that keep an admin's session safe.

## Headers on every path (`next.config.ts`)

| Header                        | Value                                                          | Purpose                                         |
| ----------------------------- | -------------------------------------------------------------- | ----------------------------------------------- |
| `X-Content-Type-Options`      | `nosniff`                                                      | No guessing of content types.                   |
| `Referrer-Policy`             | `same-origin`                                                  | Addresses of the panel are not sent to other sites. |
| `X-Frame-Options`             | `DENY`                                                         | The panel cannot be framed.                     |
| `X-Robots-Tag`                | `noindex, nofollow, noarchive`                                 | A private tool; `src/app/robots.ts` says the same. |
| `Strict-Transport-Security`   | `max-age=31536000`                                             | https only (ignored on plain http in development). |
| `Permissions-Policy`          | `camera=(), microphone=(), geolocation=(), browsing-topics=()` | The panel uses none of them.                    |
| `Cross-Origin-Opener-Policy`  | `same-origin`                                                  | No shared window with other origins.            |

`X-Powered-By` is switched off.

## Content security policy (`src/proxy.ts`, `src/lib/security/csp.ts`)

Built per request with a fresh nonce; the root layout passes the nonce to the one inline script (the theme) and Next.js to its own.

| Directive          | Value                                              | Why                                                                 |
| ------------------ | -------------------------------------------------- | ------------------------------------------------------------------- |
| `default-src`      | `'self'`                                           |                                                                     |
| `script-src`       | `'self' 'nonce-…' 'strict-dynamic'` (plus `'unsafe-eval'` in development only) | Only the panel's own scripts run.             |
| `style-src`        | `'self' 'unsafe-inline'`                           | Menus and dialogs (Radix) position themselves with style attributes. The rich text editor (Tiptap) adds its own small stylesheet and aligns a paragraph with a style attribute. |
| `img-src`          | `'self' data: blob: https:` and the API's origin   | Pictures come from the API's CDN; `blob:` is the preview before an upload. |
| `font-src`         | `'self'`                                           | The font is bundled.                                                |
| `connect-src`      | `'self'` and the API's origin (plus `ws:` in development) | The browser talks to the panel and the API, nothing else.    |
| `frame-src`        | `'self' blob:`                                     | The preview of an announcement (a sandboxed frame without scripts) and PDFs. |
| `object-src`       | `'none'`                                           |                                                                     |
| `base-uri`, `form-action` | `'self'`                                    |                                                                     |
| `frame-ancestors`  | `'none'`                                           |                                                                     |

The proxy skips static files, the brand files, icons and prefetches (see its `matcher`). The API's origin comes from `NEXT_PUBLIC_API_URL`; if the panel is built without it, the browser may only talk to the panel itself.

## Other measures in the code

| Measure                          | Where                                 | What it prevents                                                       |
| -------------------------------- | ------------------------------------- | ---------------------------------------------------------------------- |
| API paths are checked            | `assertApiPath` in `src/lib/api/http.ts` | An id from the address (`../customers`, `%2e`, `?`) steering a call to another endpoint with the admin's session. |
| PDFs are always treated as PDF   | `pdfBlob` in `src/lib/api/http.ts`    | A file shown in a frame of the panel's own origin being read as a page. |
| Announcement preview is sandboxed | `src/features/announcements`         | Markup written by an admin running as script.                          |
| No tokens in the browser         | [authentication](authentication.md)   | A script reading a session.                                            |
| Cache cleared on a change of admin | `AuthProvider.completeSignIn`       | One admin seeing what the one before had loaded.                       |
| Sheets guard formulas            | [catalogue import and export](../features/catalogue-import-export.md) | A cell that starts a formula in a spreadsheet program. |
| No third-party requests          | The policy above; `src/app/fonts.ts`  | Data of the shop leaving to another host.                              |

## What is the backend's job

Rate limits, lockouts, password rules, cookie attributes, CORS, the check of every permission, and the validation of every input are the API's. The panel validates forms to help the admin, not to protect the shop.
