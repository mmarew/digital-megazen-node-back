# MegaZen production deployment (1000s of users)

This guide covers a safe production setup for many users.

## 1. Database (MySQL)

- Use a real MySQL 8 server, not MAMP. Do not run `npm run db:reset` on live data.
- Set `DB_CONNECTION_LIMIT` (connections per Node process, default 20).
- Keep total connections below MySQL `max_connections`:
  `workers * DB_CONNECTION_LIMIT + 11 < max_connections`.
- Default MySQL `max_connections` is 151. For 6 workers x 20 = 120 + 11 = 131, it fits.
- To check the live limit:
  `SHOW VARIABLES LIKE 'max_connections';`
- To raise it, edit MySQL config (`my.cnf`):
  `max_connections = 300`, then restart MySQL.
- Set `DB_MAX_CONNECTIONS` in `.env` to the real MySQL limit. PM2 uses it to pick the worker count.
- Run backups on a schedule and copy them off the server:
  `npm run backup` (uses `BACKUP_DIR`, default `./backups`).
  Test a restore at least once.

## 2. Environment (`.env`)

- `NODE_ENV=production`
- Strong `tokenKey`.
- `USE_TEST_OTP=false`, `USE_TEST_PASSWORD=false`.
- Real SantimPay values, including `SANTIMPAY_WEBHOOK_PUBLIC_KEY` and public HTTPS webhook/redirect URLs.
- Real `SENT_API_KEY` and `SENT_PROJECT_ID`.
- `ALLOWED_CLIENTS=https://your-frontend-domain` (no localhost).
- `UPLOAD_DIR=/srv/megazen/shared/uploads` (shared disk, see below).
- `BACKUP_DIR=/srv/megazen/shared/backups`.
- Tune limits if needed:
  - `RATE_LIMIT_MAX=5000` (per IP per 15 minutes)
  - `USER_RATE_LIMIT_MAX=300` (per logged-in user per 15 minutes)
- The server refuses to start if production safety checks fail.

## 3. Node processes (PM2 cluster)

```bash
npm install -g pm2
npm run start:cluster        # starts the worker count chosen by ecosystem.config.js
pm2 save
pm2 startup                  # follow the printed command to start on boot
npm run logs:cluster
npm run reload:cluster       # zero-downtime reload after code changes
```

- PM2 cluster mode runs several Node workers on port 2020.
- Worker count = CPU cores, limited by the DB connection math and max 8. Override with `INSTANCES=4`.
- Each worker runs the hourly subscription expiry job, but a MySQL `GET_LOCK` makes sure only one worker runs it at a time.
- Schema setup also uses a DB lock, so workers can start together safely.

## 4. Shared uploads

Every worker and every server must see the same files.

- Set `UPLOAD_DIR` to a mounted shared disk (for example NFS, EFS, or a cloud disk).
- Do not use local `./uploads` when you run more than one server.
- Nginx serves `/uploads` directly from this folder (see `Deploy/nginx.conf.example`), so Node does not spend time on file downloads.
- Back up the uploads folder with the database.

## 5. Nginx + HTTPS

Copy `Deploy/nginx.conf.example`, replace the domain and paths, then reload Nginx.

- Terminates HTTPS (use Certbot or your certificate).
- Sends `/uploads/` to the shared upload folder.
- Proxies all other paths to `127.0.0.1:2020`.
- Allows uploads up to 11 MB (the app limit is 10 MB per file).
- `trust proxy` is already set to 1 in the app, so real client IPs and rate limits work behind Nginx.

Only open ports 80 and 443. Keep port 2020 on localhost.

## 6. Load test

Start the server, then run:

```bash
# /health with a real token (valid tokens skip the per-IP limit)
LOADTEST_CONCURRENCY=100 LOADTEST_DURATION=20 \
  LOADTEST_TOKENS="your-jwt" npm run loadtest

# Protected route with several user tokens
LOADTEST_PATH=/Subscription/me LOADTEST_TOKENS="jwt1,jwt2" npm run loadtest
```

- The script prints requests per second, status counts, network errors, and latency p50/p95/p99/max.
- It exits with code 1 if any request fails or returns status >= 400.
- Requests without a valid token hit `RATE_LIMIT_MAX` and return 429. Pass `LOADTEST_TOKENS` with real JWTs.
- Protected routes also have `USER_RATE_LIMIT_MAX` (default 300 per user per 15 minutes). For a load test, pass many user tokens or raise `USER_RATE_LIMIT_MAX` for the test only, then set it back.
- Test real endpoints with real tokens, not only `/health`.
- Watch MySQL CPU and connection count while the test runs. `SHOW STATUS LIKE 'Threads_connected';`
- If p95 latency is high, add workers or raise `DB_CONNECTION_LIMIT` (within `max_connections`), then test again.

## 7. Monitoring

- Request logs print every slow request (over 1 second) and every error response with `pid`, `requestId`, `path`, `status`, and `durationMs`.
- Set `LOG_REQUESTS=true` to log all requests.
- Use `pm2 install pm2-logrotate` to rotate logs.
- Add an external uptime check on `GET /health`.
- Add alerts for 5xx errors, failed SantimPay webhooks, and high response times.
- Check `GET /health` returns `{"status":"ok"}` after each deploy.
