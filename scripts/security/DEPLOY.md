# Security review and Bun deployment

Review date: 2026-12-04. This is a source/configuration review, not a penetration test or confirmation that production is secure. No VPS access was used.

## Rotate exposed credentials before deployment

The original commit `a0e0ea4` contains `.env`; commit `37f786d` deleted it but did not remove history. The historical JWT secret and Google Maps API key match the local environment reviewed. A historical MongoDB URI is also present, but differs from the local current URI. Treat every credential from that historical file as exposed, even if the repository is private. Never paste its contents into chat or logs.

- Replace JWT_SECRET on ALL API and WebSocket processes with the SAME new cryptographically random secret (at least 32 random bytes). Restart those processes together. Existing app/admin sessions will need to sign in again. Do not rotate just one worker.
- Create and restrict a replacement server Google Maps key to the VPS public IP and required Places/Geocoding APIs. Update the backend, then revoke the exposed key in Google Cloud. If the old key was also used by mobile apps, issue separate Android package/signing-certificate-restricted keys, update those apps, and coordinate revocation.
- Revoke or reset the historical Atlas database credential if it has not already been revoked. Use a database-scoped account and allow only the VPS IP in Atlas Network Access (not 0.0.0.0/0).
- Consider coordinated Git history cleanup after rotation. This change deliberately does not force-push/rewrite shared history; deleting history alone never invalidates exposed credentials.

## Changes checked locally

Dependencies upgraded and pinned, npm and Bun lockfiles synchronized; npm audit reports zero known vulnerabilities at review time. JWT verification requires HS256, an expiry and recognized role. Places calls require authentication and share a per-user budget. Login has an account budget in addition to its IP budget. Redis counters are atomic; outages use bounded in-process limits (cluster workers each have a fallback budget). Security headers prevent framing and MIME sniffing; API responses are no-store. WebSockets bind to loopback by default, cap payloads/queued messages/rates and slow-client buffers. Existing wallet, authorization and routing regressions pass.

Maintainer advisories: https://github.com/vercel/next.js/security/advisories

## VPS settings (verify before restarting)

In the server .env, retain existing private values and configure:

```dotenv
CORS_ORIGIN=https://movsikel.com
TRUST_PROXY=true
REDIS_URL=redis://127.0.0.1:6379
WS_HOST=127.0.0.1
WS_PORT=4001
```

Nginx must terminate valid HTTPS and proxy the API to a PRIVATE listener. In the existing proxy locations set `proxy_set_header X-Real-IP $remote_addr;` and `proxy_set_header X-Forwarded-For $remote_addr;`. If Cloudflare is in front, configure nginx real_ip with only Cloudflare's trusted ranges first; otherwise the limit sees Cloudflare IPs. Never trust arbitrary incoming forwarded headers. Configure `client_max_body_size 64k;` for API requests and preserve the existing WebSocket Upgrade/Connection proxy headers and route. Do not log WebSocket query strings containing tokens (`$uri` omits query arguments).

Bind Next to 127.0.0.1 (e.g. `bun run start -- -H 127.0.0.1`) in the existing PM2 definition. WebSocket localhost binding requires nginx proxying; do not expose port 4001 directly. Keep Redis bound to loopback with protected-mode yes. Block public 3000, 4001, 6379 and 27017; allow only intended SSH and HTTP/HTTPS ports. Inspect `sudo ss -ltnp`, `sudo ufw status verbose`, and `sudo nginx -t`. Avoid changing SSH/firewall rules blindly on a remote session. Enable HSTS on the verified HTTPS nginx host once HTTPS configuration is confirmed.

## Deploy

Use a maintained Bun version. If `bun run` launches Node-backed executables, use a supported Node LTS (22 or 24); the updated nanoid package does not support Node 23. Local tests/build passed on the available environment; do not assume this verifies VPS runtime versions.

```sh
cd /var/www/movsikelbackend2
git status --short
git pull --ff-only origin main
bun install --frozen-lockfile
# Rotate exposed secrets and apply/verify settings above FIRST.
NODE_ENV=production bun scripts/security/preflight.mjs
# Continue ONLY if preflight succeeds:
bun run build
pm2 list
# Restart the EXISTING backend entry, not a new duplicate:
pm2 restart backend --update-env
# Also restart your existing WebSocket process if it runs separately.
curl --fail https://movsikel.com/api/health
pm2 logs backend --lines 50 --nostream
```

Preflight prints variable names/problems, never secret values. Pull/build failure or a failing preflight means stop and fix before restart. Keep the previous commit/build for rollback; do not restore exposed credentials during rollback. Test sign-in, fare estimate, driver acceptance, live tracking and wallet completion after deployment. Health alone only proves the HTTP process responds.

## Remaining limits

Production firewall, nginx, Redis, Atlas access lists, Google key restrictions, account passwords and session exposure have not been inspected. Registration currently activates drivers without identity/phone verification; OTP and driver approval remain a separate product/security change. Rate limits do not replace those checks. Map legality for local tricycles still needs field validation. See ../routing/README.md for graph rebuild/coverage notes.
