## What this changes


## Why


## How it was tested


## Checklist
- [ ] Server and client type checks pass
- [ ] `npm test` passes
- [ ] New user-facing strings are in all seven locales (`python3 scripts/check-i18n-parity.py`)
- [ ] `python3 scripts/check-banned-terms.py` passes
- [ ] Works in light and dark mode (UI changes)
- [ ] One release file `src/shared/changelog/<version>.ts` and `docs/history/<version>.md`, version from `npm run changelog:next` (CLAUDE.md §20b)
- [ ] No secrets, tokens or customer data in code, tests or screenshots
