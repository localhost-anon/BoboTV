# Security policy

Bobo TV keeps children's viewing inside approved channels, so we treat
security reports as urgent.

## Report a problem

**Do not open a public issue.** Report privately on GitHub:

1. Open the [Security tab](https://github.com/localhost-anon/BoboTV/security).
2. Choose **Report a vulnerability**.

Include the steps to reproduce, what an attacker gains, and the affected
part (web app, `api/`, TV launcher or Android app). Do not test against other
people's families, and do not run load tests against `bobotv.pscloud.dev`.
Use your own deployment for anything heavy.

## What to expect

- A first reply within 7 days.
- A fix or a plan within 30 days for confirmed problems.
- Credit in the advisory, if you want it.

## Supported versions

| Part | Supported |
|---|---|
| Web app and API on `main` (deployed to bobotv.pscloud.dev) | Yes |
| Android app: latest release | Yes |
| Android app: older releases | No, update to the latest |

## In scope

- Getting into, changing or leaving another family's data or devices.
- Getting around the Parents gate, time limits or bedtime from the kids' screens.
- Ways for a child to reach videos outside the approved channels.
- Leaks of server secrets, the YouTube key or the release signing key.
- Abuse that drains the shared YouTube quota or storage.

## Out of scope

- The math gate on the Parents screen. It stops young children, not adults.
- Problems that need a rooted or developer-mode device you already control.
- YouTube's own player and its "Sign in to confirm you're not a bot" check.
