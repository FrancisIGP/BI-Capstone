# GDPeso account-backend integration — safe staging guide

This change is a **preparation patch**, NOT an automatic production deployment. It preserves /api/economy at port 18183 and leaves the existing production CI/CD workflow unchanged.

## Apply on feature/auth-admin-bi, not main
1. Make a backup branch: `git branch backup-auth-before-prod-patch`.
2. From your repository root, check and apply the patch:
   `git apply --check /path/to/gdpeso-auth-integration.patch`
   `git apply /path/to/gdpeso-auth-integration.patch`
3. Verify `python -m py_compile deployment/data/accounts.py` (use `.venv/bin/python`), `npm run build`, `git diff --check`.
4. **Do not merge PR #1 or deploy solely because these checks pass.**

## Behavior changes
- Local DB remains `.local-username-accounts.sqlite3`, local origins stay localhost:5173, and HTTP cookies remain usable in local development.
- Production mode (`GDPESO_ENV=production`) REQUIRES explicit `GDPESO_ACCOUNTS_DB` and `GDPESO_ALLOWED_ORIGINS` (HTTPS only) and sets Secure cookies.
- Bodyless DELETE with a valid Origin is no longer incorrectly rejected for lacking Content-Type JSON.
- Production dataset edits are blocked until a mechanism exists to propagate changes to both the deployed site snapshots and/or MySQL as appropriate.
- Admin password initialization requires >=12 characters in production. Never use admin:admin on a public deployment.

## Production deployment blueprint (for operator review, NOT automated)
- Install Python Flask, argon2-cffi and gunicorn into a private venv at `/opt/gdpeso-accounts/venv`, pin package versions before production, and put `deployment/data/accounts.py` at `/opt/gdpeso-accounts/accounts.py` as read-only code.
- Create a restricted non-login system user `gdpeso-accounts`. A dedicated persistent state directory `/var/lib/gdpeso-accounts` (0700) must be writable by that user. Retain secured database backups and test restoration. Existing economic service is unchanged.
- Use the proposed `deployment/data/gdpeso-accounts.service` to run Gunicorn on 127.0.0.1:18184, under systemd as that user; do not run Flask's development server publicly.
- Initialize admin as the service user only AFTER configuring the DB path. Choose a strong UNIQUE password using the interactive `--init-admin` prompt; do not pass a plaintext password in shell history or unit files. Never copy local demo databases to production.
- Review `/var/lib/gdpeso-accounts/datasets`: copy the relevant public/data/*.json snapshots there as read-only inputs if dataset inspection is desired. Dataset updates are deliberately disabled in production. `/api/economy` continues to come from MySQL on port 18183, and the React site remains static.
- Deploy and verify the account service FIRST, then review and install the proposed Nginx snippet, test `sudo nginx -t`, and reload. Enable only after unit smoke tests.
- Guard login/registration/feedback with rate limiting, set user/secret backup and restore policies, test CSRF/origin checks from the real domain, enforce HTTPS, and review access/privacy policy before exposing public account creation. SQLite is a single-host limited initial adapter, not an approved long-term shared account store.
- Ensure the frontend's production `/api` requests and cookie behavior work on the real site. Test read-only MySQL economic dashboard separately. The current GitHub workflow deploys only the static site; this patch does not install or update the account service automatically.

## Suggested smoke tests before merge
- With the account service running locally on EC2: `curl -i http://127.0.0.1:18184/api/auth/me` should return JSON with null user and 200.
- After Nginx and DNS/HTTPS are ready: `curl -i https://www.gdpeso.xyz/api/auth/me` should return a JSON response, **not index.html**.
- `curl -i https://www.gdpeso.xyz/api/economy` should continue returning valid economic JSON.
- Browser login should receive a Secure, HttpOnly session cookie; logout must clear it. Test registration, save, delete, admin access, and session expiry.
- The account admin dataset edit route should be rejected in production until the data publication flow is implemented.

## Important limitation
Merely committing the systemd unit and Nginx snippet does NOT install them on EC2. The production deploy pipeline packages `dist` only. A separate privileged operator-managed service rollout and security review are necessary.
