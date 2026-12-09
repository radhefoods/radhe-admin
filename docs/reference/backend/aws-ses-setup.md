# Amazon SES setup for the emails of the shop

This guide sets up the sending of every email of Radhe Foods: sign-up codes and password links, order confirmations with the invoice, messages about dispatch, returns and refunds, quotations, news. It takes about an hour, plus the wait for AWS to open the account for production (usually within a day). Until it is done, the API prints emails to its log (`MAIL_PROVIDER=console`) or sends them through any SMTP account (`MAIL_PROVIDER=smtp`). If the AWS account does not exist yet, start with [aws-account.md](aws-account.md), which walks through the account and every service in order and points back here for details.

Sources, checked on 2026-09-30:

- [Request production access (moving out of the Amazon SES sandbox)](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)
- [Creating and verifying identities in Amazon SES](https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html)
- [Amazon SES pricing](https://aws.amazon.com/ses/pricing/)

> **Tested on 2026-10-10 against the real account:** domain `radhefoods.de` verified in `eu-central-1`, production access granted, and an email sent through the API to a Gmail address was accepted by SES. The two `AccessDeniedException`s met on the way are the reason for the three resource lines of the policy in Step 4. Step 7 tells you whether the setup works.

---

## How the pieces fit

```text
API ──queue──► notifications collection ──dispatcher──► SES (eu-central-1) ──► the customer
                                                          │
                       bounces and complaints ◄───────────┘ (configuration set, later)
```

| Piece | Purpose |
|---|---|
| Verified domain | Proves to mailbox providers that the emails come from Radhe Foods. Without it, emails land in spam or are refused |
| DKIM, custom MAIL FROM, DMARC | The three DNS entries that make the proof complete |
| IAM user | The identity of the API. May send email, nothing else |
| Production access | New SES accounts are in a "sandbox": 200 emails a day, only to addresses you verified. One request opens it |

The API talks to SES through the SES v2 API (`@aws-sdk/client-sesv2`), not through SMTP, so no SMTP credentials are needed.

---

## Step 1: Choose the sending address

Decide the address the emails come from. It must be on a domain you control, and it should be one that customers can reply to, because every email says "just reply to this email".

| Setting | Recommended value |
|---|---|
| `MAIL_FROM` | `Radhe Foods <hello@radhefoods.de>` (or `bestellung@`, `service@`) |
| `MAIL_REPLY_TO` | Leave empty when `MAIL_FROM` is a mailbox that is read. Otherwise the mailbox that is read |

Do not send from `no-reply@`. Customers reply to the emails, and an address that bounces looks like spam to mailbox providers.

The mailbox itself (receiving mail) is not part of SES. Hostinger's plan includes mailboxes: create `hello@radhefoods.de` there, or use Google Workspace. SES only sends.

---

## Step 2: Verify the domain

In the AWS console, switch the region to **Europe (Frankfurt) `eu-central-1`** (top right), open **Amazon SES**, then **Identities** > **Create identity**.

| Setting | Value |
|---|---|
| Identity type | Domain |
| Domain | `radhefoods.de` (the domain of the sending address, not a subdomain) |
| Assign a default configuration set | Off for now (see "Later improvements") |
| Use a custom MAIL FROM domain | **On**. MAIL FROM domain: `mail.radhefoods.de`. Behaviour on MX failure: Use default MAIL FROM domain |
| DKIM | Easy DKIM, RSA_2048_BIT |
| Publish DNS records to Route53 | Off (the DNS is at Hostinger or wherever the domain is registered) |

After **Create identity**, SES shows the DNS records to add. Add them where the DNS of `radhefoods.de` is managed (Hostinger hPanel > Domains > DNS / Name servers, if the domain is there):

| Type | Name | Value | Purpose |
|---|---|---|---|
| CNAME | `<token1>._domainkey.radhefoods.de` | `<token1>.dkim.amazonses.com` | DKIM (1 of 3) |
| CNAME | `<token2>._domainkey.radhefoods.de` | `<token2>.dkim.amazonses.com` | DKIM (2 of 3) |
| CNAME | `<token3>._domainkey.radhefoods.de` | `<token3>.dkim.amazonses.com` | DKIM (3 of 3) |
| MX | `mail.radhefoods.de` | `10 feedback-smtp.eu-central-1.amazonses.com` | Custom MAIL FROM: where bounces go |
| TXT | `mail.radhefoods.de` | `v=spf1 include:amazonses.com ~all` | SPF for the MAIL FROM domain |

Copy the exact values from the SES console; the tokens are unique to your account. Verification takes minutes to a few hours; the identity shows **Verified** and **DKIM: Successful** in the console.

Then add DMARC, which tells mailbox providers what to do with mail that fails the checks and where to report:

| Type | Name | Value |
|---|---|---|
| TXT | `_dmarc.radhefoods.de` | `v=DMARC1; p=none; rua=mailto:dmarc@radhefoods.de` |

`p=none` only reports. Once the reports show that all mail passes (after a few weeks), change to `p=quarantine`. If the domain already has a DMARC record (for Google Workspace, for example), keep it; one record per domain.

If the domain also sends mail from elsewhere (a mailbox at Hostinger or Google), that mail has its own SPF record on `radhefoods.de` itself; the SES record above is on the subdomain `mail.radhefoods.de` and does not interfere.

---

## Step 3: Request production access

While the account is in the sandbox, SES sends only to addresses you verified and at most 200 emails a day. In the SES console: **Account dashboard** > the banner "Your Amazon SES account is in the sandbox" > **View Get set up page** > **Request production access**.

| Field | Value |
|---|---|
| Mail type | **Transactional** (order confirmations, invoices and messages about the delivery are the majority; news is the exception) |
| Website URL | The address of the shop, for example `https://radhefoods.de` |
| Use case description (if asked) | "Online shop for Indian groceries in Germany. Emails to registered customers about their own orders: confirmation with the invoice, dispatch, delivery, returns, refunds. Occasional news about products to customers who opted in, with an unsubscribe link in every email. Bounces and complaints are handled; recipients can unsubscribe with one click." |
| Additional contacts | Your email address |
| Preferred contact language | English |
| Acknowledgement | Check the box |

AWS answers within 24 hours in most cases. Verify the domain (Step 2) before asking: AWS says this gets requests approved faster.

Until production access is granted, you can test with your own address: **Identities** > **Create identity** > **Email address**, then click the link in the email AWS sends.

---

## Step 4: Create the identity of the API

In the AWS console, open **IAM** > **Users** > **Create user**.

| Setting | Value |
|---|---|
| User name | `radhe-api-mailer` |
| Provide user access to the AWS Management Console | Off |

Permissions: **Attach policies directly** > **Create policy** > JSON:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SendMailAsRadheFoods",
      "Effect": "Allow",
      "Action": ["ses:SendEmail", "ses:SendRawEmail"],
      "Resource": [
        "arn:aws:ses:eu-central-1:111122223333:identity/radhefoods.de",
        "arn:aws:ses:eu-central-1:111122223333:identity/*@radhefoods.de",
        "arn:aws:ses:eu-central-1:111122223333:configuration-set/*"
      ]
    }
  ]
}
```

Replace `111122223333` with your AWS account id (top right in the console). The user may send email from `radhefoods.de` and do nothing else: no reading of identities, no changes to the account. The second resource line matters when a sending address (for example `info@radhefoods.de`) is also verified as an email identity of its own: SES then checks the send against that email identity, not the domain. The third line matters when the identity has a default configuration set (the SES "Get set up" wizard creates `my-first-configuration-set` and assigns it): IAM then checks the configuration set's ARN as well. Without these lines the API gets `AccessDeniedException ... on resource ...:identity/info@radhefoods.de` or `...:configuration-set/my-first-configuration-set`.

Name the policy `RadheApiSendEmail`, attach it to the user, and create the user. Then open the user > **Security credentials** > **Create access key** > **Application running outside AWS**. Copy the access key id and the secret key now; the secret is shown once.

If you already created the IAM user for the image storage ([aws-s3.md](aws-s3.md)), you can attach this policy to that user instead and leave `SES_ACCESS_KEY_ID` empty: the API then uses `AWS_ACCESS_KEY_ID`. Two users are cleaner; one is fine for a one-person business.

---

## Step 5: Configure the API

In `.env` on the server (or in the environment variables of the Hostinger web app):

```text
MAIL_PROVIDER=ses
MAIL_FROM=Radhe Foods <hello@radhefoods.de>
MAIL_REPLY_TO=
SES_REGION=eu-central-1
SES_ACCESS_KEY_ID=AKIA...
SES_SECRET_ACCESS_KEY=...
SES_CONFIGURATION_SET=
SES_EVENTS_TOPIC_ARN=
```

The last two stay empty until the delivery reports are set up ([below](#delivery-reports)).

Restart the API. The log says nothing special; the first email tells.

---

## Step 6: Set the logo

Every email shows a logo: the one of the company settings (`PUT /v1/admin/settings/company`, field `logoUrl`) when it is set and can be read, and the logo built into the API otherwise. Use an absolute `https://` address of a PNG or JPEG of about 600 pixels width on a transparent or white background, for example the logo of the website. The API reads the picture itself and puts it **inside** every email, on a white plate: no mail program has to fetch it, so it shows where pictures from the web are blocked ([notifications](../features/notifications.md#pictures-in-an-email)).

---

## Step 7: Check the setup

1. Create an account in the shop with your own email address (the sign-up code comes by email). If the code arrives, SES works.
2. Look at the headers of that email (in Gmail: "Show original"). `SPF: PASS`, `DKIM: PASS` and `DMARC: PASS` must all be there.
3. Place an order and look at the confirmation on a phone and on a computer, in English and in German (the language of the account).
4. In the admin panel, `GET /v1/admin/notifications` shows every email as `sent` with the message id SES gave it. `sent` means that SES took the email; what became of it afterwards is a [delivery report](#delivery-reports). A `failed` record shows the answer of SES in `lastError`:

| Answer of SES | Meaning |
|---|---|
| `Email address is not verified` | The account is still in the sandbox and the recipient is not verified (Step 3), or `MAIL_FROM` is not on the verified domain |
| `UnrecognizedClientException` / `InvalidClientTokenId` | The access key is wrong |
| `AccessDeniedException` | The IAM policy does not allow `ses:SendEmail` for this identity, or the account id in the policy is wrong |
| `Daily message quota exceeded` | The sending quota is used up (sandbox: 200 a day). Ask for a higher quota in the SES console |
| `Throttling` | Too fast. The API waits and tries again by itself |

5. Bounces need no test: SES keeps a suppression list of addresses that bounced hard and does not try them again. **An email to an address on that list is accepted by SES and never delivered**: when a customer says an email did not come although the list of notifications says `sent`, look in the SES console under **Configuration** > **Suppression list** for the address, and remove it there when the address is good.
6. Any email of the shop can be sent to an address of your own from the admin panel while the temporary [email testing](../features/email-testing.md) exists.

---

## What the API does with an email

| Step | Behaviour |
|---|---|
| Queue | Every email is a record in the `notifications` collection first. Nothing is sent inside a request |
| Send | The dispatcher renders the email from the record and sends it through SES. SES answers with a message id, which is stored |
| Delivery | Where the delivery reports are set up, SES tells the API what became of each email (delivered, bounced, marked as spam), and the record shows it as `delivery` |
| Retry | A refusal that can pass (throttling, a hiccup of the service) is tried again after 1, 5, 30 minutes, 2 and 12 hours. A refusal that will not pass (a wrong key, an unverified address) is recorded as failed at once, with the reason |
| Attachments | Invoice PDFs are drawn when the email is sent, so a retry attaches the same document |
| Reply-To | `MAIL_REPLY_TO` when set; otherwise replies go to `MAIL_FROM` |
| Unsubscribe | News carries the `List-Unsubscribe` header and a link that works without a login. Emails about own orders carry neither: they are not marketing |

---

## Delivery reports

Without this step the API knows that SES **took** an email, and nothing more. With it, SES reports for every email whether the mail server of the recipient took it, refused it (a bounce) or the reader marked it as spam, and the admin panel shows that next to the message ([notifications](../features/notifications.md#delivery-what-became-of-an-email)). It is optional; the emails are sent without it.

```
SES ──(events of the configuration set)──► SNS topic ──(HTTPS)──► POST https://<API>/v1/webhooks/ses
```

1. **An SNS topic.** In the console of Amazon SNS, in the region of SES (Frankfurt): **Topics** > **Create topic** > type **Standard**, name `radhe-ses-events`. Copy its ARN (`arn:aws:sns:eu-central-1:<account id>:radhe-ses-events`).
2. **Let SES publish to it.** In the topic: **Edit** > **Access policy**, and add this statement to the list of statements (with the ARN of the topic and the id of the account):

   ```json
   {
     "Effect": "Allow",
     "Principal": { "Service": "ses.amazonaws.com" },
     "Action": "SNS:Publish",
     "Resource": "arn:aws:sns:eu-central-1:<account id>:radhe-ses-events",
     "Condition": { "StringEquals": { "AWS:SourceAccount": "<account id>" } }
   }
   ```

3. **A configuration set.** In SES: **Configuration sets** > **Create set**, name `radhe-foods`. In the set: **Event destinations** > **Add destination**. Event types: **Deliveries**, **Hard bounces**, **Complaints**, **Rejects**, **Delivery delays** and **Rendering failures** (sends, opens and clicks are not needed; the API ignores them). Destination: **Amazon SNS**, the topic of step 1.
4. **Tell the API**, and restart it:

   ```text
   SES_CONFIGURATION_SET=radhe-foods
   SES_EVENTS_TOPIC_ARN=arn:aws:sns:eu-central-1:<account id>:radhe-ses-events
   ```

   From now on every email is sent with the configuration set, and `POST /v1/webhooks/ses` takes messages of this one topic.
5. **Subscribe the API to the topic.** In the topic: **Create subscription** > protocol **HTTPS**, endpoint `https://<address of the API>/v1/webhooks/ses`, **raw message delivery off**. SNS asks the address to confirm; the API confirms by itself (its log says "Subscription to … confirmed"), and the subscription shows **Confirmed** after a moment. Do this after step 4: before it the address answers `404`.
6. **Check.** Send a test email from the admin panel, or place an order. Within a minute `GET /v1/admin/notifications/{id}` shows `delivery: { status: "delivered", … }`. SES has addresses for the other cases: an email to `bounce@simulator.amazonses.com` comes back as `bounced`, one to `complaint@simulator.amazonses.com` as `complained`.

The API believes a message only when it names the topic of `SES_EVENTS_TOPIC_ARN`, is signed by Amazon SNS and is not older than an hour. The receiver is tested against messages built and signed in the tests (`test/ses-events.e2e-spec.ts`), not against Amazon itself: step 6 is the check against the real service. Deploying the release that brings this needs `npm run db:indexes` once, for the index the reports find their email by.

---

## Costs

| Item | Price (eu-central-1, 2026) |
|---|---|
| Sending | 0.16 US dollars per 1,000 emails on the Essentials plan, which has no monthly fee and is the plan every new account starts on since 21 July 2026. The old SES free tier (3,000 emails a month in the first year) no longer exists for new accounts; the general credit of a new AWS account applies instead |
| Attachments | Data of outgoing email is charged per GB (0.12 US dollars); an invoice PDF is about 50 KB |
| Dedicated IP address | Not needed. SES shares addresses with a good reputation |

A shop with 500 orders a month sends about 3,000 to 4,000 emails a month (the sign-up code, confirmation with the invoice, dispatch, delivery, now and then a return or a refund): under 1 US dollar.

---

## Later improvements

| Improvement | When |
|---|---|
| **Not writing to addresses that bounced** | Before the first news goes out to many customers. The [delivery reports](#delivery-reports) show a bounce next to its message; nothing in the API stops the next email to that address yet. Until then, SES's own suppression list stops repeat bounces |
| `p=quarantine` in DMARC | After a few weeks of clean DMARC reports |
| A second region | Not needed. SES in Frankfurt serves the whole world |
