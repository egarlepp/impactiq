# Reviewer access from a website

Your website can keep one list of reviewers and let each of them open the ImpactIQ demo leader account from there, with
no password or authenticator code. The website is the only place access is given or removed (v1.609.0).

It is hidden by default (v1.610.0): few installs have a website that signs passes. Set `DEMO_REVIEWER_ACCESS=on` in the
server's environment and restart to offer it. Without it the card is not shown and every pass is refused.

## How it works
1. A signed-in reviewer clicks Open on the website. The website's **server** signs a pass and sends the browser to
   `https://<your ImpactIQ>/#demo-pass=<pass>`. The pass sits in the URL fragment, which browsers never send to a server,
   so it stays out of access logs and Referer headers.
2. The sign-in page posts the pass to `POST /auth/reviewer-pass` and drops it from the address bar.
3. ImpactIQ checks the signature with the website's public key and opens the demo leader account under that person's name.

The website never calls ImpactIQ, and ImpactIQ never calls the website.

## The pass
A compact JWT signed with Ed25519, header `{"alg":"EdDSA","typ":"JWT"}`:

| Claim | Meaning |
|---|---|
| `aud` | `impactiq`. A pass for another app is refused |
| `sub` | The reviewer's id on the website, up to 100 characters. Keep it stable: it is how a person is recognized next time |
| `name` | Shown on Demo Data and in Login History |
| `iat`, `exp` | Seconds. `exp` may be at most 120 seconds after `iat`; 60 is enough. Clocks may differ by 30 seconds |
| `jti` | Random, 16 to 100 characters. Each pass works once |
| `access_ends` | Seconds. When the person's access ends; the session never outlives it |

Don't put an email address in the pass; ImpactIQ has no use for it.

## Setting it up
1. Make a key pair:
   `openssl genpkey -algorithm ed25519 -out reviewer-private.pem && openssl pkey -in reviewer-private.pem -pubout`
2. Keep the private key in the website's server-side secret store. It never belongs in a repository or in ImpactIQ,
   which refuses it if pasted.
3. Set `DEMO_REVIEWER_ACCESS=on` in ImpactIQ's environment and restart it.
4. Paste the public key into Admin → Sample Data → Demo Data → Reviewers from your website, and turn it on. Demo Data
   needs a demo leader sign-in.

## Limits
- A session ends after 8 hours, or at `access_ends` if that is sooner. Removing someone on the website stops them coming
  back; a session already open runs to that limit unless you use Sign out on the Demo Data page.
- Turning the switch off, or changing the key, signs out everyone who came in with a pass. So does restarting without
  `DEMO_REVIEWER_ACCESS=on`.
- It doesn't depend on the personal access links switch; each is turned on by itself.
- Reviewers have the access link limits: no password, MFA or API key changes, no AI requests, only their own sessions,
  and shared demo content (Playbooks, system templates, content added while planning a demo) is read only.
- Admin is view only (v1.611.0): settings pages are grayed out, show the demo team only, and leave out connection details.
  Audit Log, Login History, App Health, Backup & Restore, User Management, Role Management, CRM Sync and Demo Data are
  hidden, and the server refuses them.
- Someone already signed in to ImpactIQ in that browser stays signed in as they were.
