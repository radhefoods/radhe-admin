# Trustpilot setup: the figures and the review invitations

This guide switches on the Trustpilot integration. The API is ready for it; until this is done the integration is off, the shop shows nothing of Trustpilot and nobody is invited. What the integration does and which rules it follows is in [features/trustpilot.md](../features/trustpilot.md).

Sources, read on 2026-11-25:

- [API module overview](https://developers.trustpilot.com/api-module-overview/)
- [Authentication: client credentials](https://developers.trustpilot.com/grant-type-client-credentials/)
- [Invitation API](https://developers.trustpilot.com/invitation-api/)
- [Business Units API (public)](https://developers.trustpilot.com/business-units-api-(public)/)
- [Rate limiting](https://developers.trustpilot.com/rate-limiting/)

> **Not yet tested against Trustpilot.** No credentials of the account were available when this was built. The code was tested against a stand-in in the test suite: every request has the shape Trustpilot documents. Step 5 tells you whether the account works, and step 6 sends one real invitation to yourself before any customer gets one.

---

## What the API calls at Trustpilot

| Part | Call | Signs in with |
| --- | --- | --- |
| Figures in the shop | `GET api.trustpilot.com/v1/business-units/{id}`, `…/web-links`, `…/reviews` | The API key (header `apikey`) |
| Finding the business unit | `GET api.trustpilot.com/v1/business-units/find?name=<domain>` | The API key |
| Access token | `POST api.trustpilot.com/v1/oauth/oauth-business-users-for-applications/accesstoken` with `grant_type=client_credentials` | Key and secret |
| Invitation templates | `GET invitations-api.trustpilot.com/v1/private/business-units/{id}/templates` | The access token |
| One invitation | `POST invitations-api.trustpilot.com/v1/private/business-units/{id}/email-invitations` | The access token and the header `x-business-user-id` |

Trustpilot recommends staying below 833 calls in 5 minutes and 10,000 in an hour. The API makes up to four calls every `display.cacheMinutes` for the figures and one per invitation, at most 100 invitations in five minutes.

---

## Step 1: The plan

Using Trustpilot's APIs is an add-on to a business plan (the "API module"); the developer pages say it is not part of the free plan. Whether this account has it, and for which APIs, is decided by the contract with Trustpilot: ask the account manager, or go on to step 5, which asks Trustpilot and reports what the account may use. Without the add-on the integration stays off; nothing else in the shop depends on it.

## Step 2: An API application

In Trustpilot Business, open **Integrations** > **Developers** > **API** and create an application (name: `Radhe Foods Shop`). It shows an **API key** and an **API secret**. These are `TRUSTPILOT_API_KEY` and `TRUSTPILOT_API_SECRET`. Keep the secret like a password; if it leaks, create a new one there.

## Step 3: The business unit and the business user

- **`TRUSTPILOT_BUSINESS_UNIT_ID`**: the id of the profile of the shop's domain. Once the key is on the server (step 4), "Find our business unit" in the admin panel (`POST /v1/admin/trustpilot/lookup` with the domain) answers it.
- **`TRUSTPILOT_BUSINESS_USER_ID`**: the id of a user of the Trustpilot Business account with the role **Admin** or **Manager**. Invitations are created in that user's name. The id is on the profile page of that user in Trustpilot Business.

## Step 4: The variables on the server

Set the four variables where the API runs ([deployment](../architecture/deployment.md#33-environment-variables)) and restart. Rules, checked at start:

- The secret, the business unit and the business user each need the key.
- The key alone, with the business unit, is enough for the figures; invitations need all four.
- All four empty: the integration is off.

Never put the values into the admin panel, a document or a chat. The API answers which of them are set, never a value.

## Step 5: Test the connection

In the admin panel, **Trustpilot** > **Test connection** (`POST /v1/admin/trustpilot/check`). It answers three parts:

| Part | Passed | Failed, usually because |
| --- | --- | --- |
| `publicData` | The key works and the business unit exists | A wrong key or business unit id |
| `authentication` | Key and secret give an access token | A wrong secret; or the plan does not include API access |
| `invitations` | The account may use the Invitation API and has a template for service reviews | The plan does not include invitations; no business user id; no template |

The message next to a failed part is what Trustpilot answered. With `publicData` passed, `enabled` can be switched on and the shop shows the figures. Invitations can be switched on only after `invitations` passed.

## Step 6: One invitation to yourself

Still with invitations switched off: **Trustpilot** > **Test invitation** (`POST /v1/admin/trustpilot/invitations/test`) with an address of your own, once in English and once in German. Trustpilot sends a real invitation. Look at the sender name, the reply address, the language and the template, and follow the link to see where it leads. Choose other templates in the settings if the defaults do not fit, and test again.

## Step 7: Before invitations are switched on

- **Legal check, a decision of the owner.** An email that asks for a review can count as advertising under German law, and Trustpilot receives the name, the email address and the order number of each customer who is invited. Clear with the shop's legal adviser whether customers must be told at checkout or must agree, and name Trustpilot in the privacy policy ([legal pages](../features/legal-pages.md)). The API has no setting for this: it invites every customer whose order was delivered.
- **Invite everybody alike.** Trustpilot's guidelines for businesses forbid inviting only customers who are likely to be pleased and forbid rewards for reviews. The API follows both: its rules look at the order alone, and it gives no coins for a Trustpilot review. Do not withdraw invitations because a customer complained.
- Set the delay (`invitations.delayDays`) so that the parcel has arrived and been opened.

Then switch `invitations.enabled` on. From then on every order that becomes `delivered` gets its invitation; orders delivered before are not invited.

## Step 8: Watching it

| Where | What |
| --- | --- |
| **Trustpilot** > **Invitations** in the panel | Every invitation with its status; `failed` ones with what Trustpilot answered, and "Send again" |
| `GET /v1/admin/trustpilot/status` | The last test, when the figures were last read, the last error |
| The log of the server | Lines with `Trustpilot`: every invitation handed over (the address masked), every failure, every reading that failed |
| Trustpilot Business, the history of invitations | What Trustpilot did with each invitation after it accepted it |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| The API does not start: `TRUSTPILOT_API_KEY is required when … is set` | The secret, the business unit or the business user is set without the key | Set the key, or empty all four |
| `503 TRUSTPILOT_NOT_CONFIGURED` | The variables of `details.missing` are not set where the API runs, or the process was not restarted | Step 4 |
| `409 TRUSTPILOT_SETTINGS_INVALID` when switching invitations on | No test of the connection passed its `invitations` part | Step 5 |
| `502 TRUSTPILOT_ERROR` | Trustpilot refused the call or did not answer. The message is what Trustpilot said; `details.status` is its HTTP status: 401 points to the key or the secret (step 2), 403 to the plan or to the role of the business user (steps 1 and 3), 429 to too many calls, `null` to no answer | By the status |
| Invitations stay `scheduled` | They are not due yet (`sendAt`); or invitations are switched off; or the jobs do not run | The settings; the cron job of [deployment](../architecture/deployment.md#4-scheduled-jobs) |
| Invitations turn `failed` at once | Trustpilot refused the request: `lastError` says why (an unknown template id, an address Trustpilot does not accept) | Correct the settings, then "Send again" |
| The shop shows no figures | `available: false`: the integration is off, or Trustpilot was never read. `GET …/status` shows `figures.error` | "Refresh" in the panel |
| The figures are old | They are read every `display.cacheMinutes`; the last reading failed | `figures.error`; "Refresh" |

## Checklist

- [ ] The plan includes API access (the API module)
- [ ] An API application; key and secret on the server
- [ ] Business unit id and business user id (Admin or Manager) on the server; the API restarted
- [ ] "Test connection": all three parts passed
- [ ] A test invitation arrived in English and in German
- [ ] The legal check is done; Trustpilot is named in the privacy policy
- [ ] `enabled` on; the shop shows the figures
- [ ] `invitations.enabled` on; the first real invitation shows as `sent`
