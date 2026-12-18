# ShopApp deployment guide (Ubuntu + Docker + Cloudflare)

This guide takes you from a fresh clone to a public demo, step by step.

```
Visitor ─https─> https://<project>.pages.dev            Cloudflare Pages: static frontend (dist/)
Visitor ─https─> https://api.<your-domain> ─> Cloudflare edge ─> tunnel ─> [your Ubuntu computer]
                                                                            cloudflared container
                                                                              │ http://api:5000   (internal Docker network)
                                                                            api container (ASP.NET Core, Production)
                                                                              │ db:5432          (internal Docker network)
                                                                            db container (PostgreSQL 17, volume shopapp-prod_pg_data)
```

- PostgreSQL has **no host port**. The API is published on `127.0.0.1:8080` only, for checks on this computer; it is not reachable from your network or the internet. The only public path is the outbound tunnel. No router ports need to be opened.
- The production stack uses the compose project `shopapp-prod`. Its containers, network and volume are separate from the development `docker-compose.yml`. Your dev database is never touched.
- The demo is online only while this computer is on, awake and connected. Disable automatic suspend during the presentation.

All commands run from the repository root (the folder containing `compose.production.yml`) unless stated otherwise.

---

## 1. Prerequisites

```bash
docker --version                 # Docker Engine 24+  (install: https://docs.docker.com/engine/install/ubuntu/)
docker compose version           # Compose v2 plugin
sudo systemctl enable --now docker   # start Docker now and on every boot (containers use restart: unless-stopped)
docker run --rm hello-world      # if this needs sudo, either use sudo or: sudo usermod -aG docker $USER  (then log out/in)
openssl version                  # used to generate secrets
git --version
```

Note: members of the `docker` group effectively have root access and can read container environment variables, including secrets. Keep this computer's user accounts to yourself.

You also need:
- a Cloudflare account, and
- a domain whose DNS is managed by Cloudflare. The tunnel needs it for a hostname like `api.example.com`; Pages itself works on `*.pages.dev` without one.

## 2. Create `.env.production` (secrets)

```bash
deploy/scripts/init-env.sh
```

The script asks for:

| Prompt | Example | Becomes |
|---|---|---|
| Frontend origin | `https://shopapp.pages.dev` | `CORS_ORIGIN_0` |
| Public API hostname | `api.example.com` | `ALLOWED_HOSTS=api.example.com;localhost` |
| First admin e-mail | `you@example.com` | `ADMIN_SEED_EMAIL` |
| First admin password (hidden) | ≥ 8 chars, upper + lower + digit; allowed specials `! @ % ^ * _ + = . , : -`. Include one special character too, because the web register/admin forms require it. | `ADMIN_SEED_PASSWORD` |
| Tunnel token (hidden, may be left empty for now) | from step 5 | `CLOUDFLARE_TUNNEL_TOKEN` |

It generates a random `POSTGRES_PASSWORD` (`openssl rand -hex 24`) and `JWT_SECRET_KEY` (`openssl rand -hex 48`). It writes the file with mode `600`, never prints a secret and refuses to overwrite an existing file. You don't need to know the database password or JWT key; they never leave this file.

If you don't know the Pages URL yet, enter your planned one (`https://<project-name>.pages.dev`) and correct it later (step 7).

To add the tunnel token later: `nano .env.production`, fill in `CLOUDFLARE_TUNNEL_TOKEN=...`, save.

**Never** commit, paste or screenshot this file. `.env.*` is git-ignored and docker-ignored. Never reuse values that were ever in Git (for example the old dev password `postgres456`).

### All production variables

| Variable | Required | Meaning |
|---|---|---|
| `POSTGRES_USER` | yes | Database user (`shopapp`) |
| `POSTGRES_PASSWORD` | yes | Database password: hex/alphanumeric only |
| `POSTGRES_DB` | no | Database name, default `ShopAppDb` |
| `JWT_SECRET_KEY` | yes | Token signing key, ≥ 32 chars. Changing it logs everyone out. |
| `CORS_ORIGIN_0` | yes | Exact frontend origin, no trailing slash |
| `CORS_ORIGIN_1` | no | Optional second origin (custom frontend domain) |
| `ALLOWED_HOSTS` | recommended | `api.<domain>;localhost`. Keep `localhost`: the health check uses it. |
| `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD` | first start only | Creates the first Admin, then remove them (step 6) |
| `CLOUDFLARE_TUNNEL_TOKEN` | for the tunnel | Connector token from Cloudflare |
| `API_HOST_PORT` | no | Loopback port for local checks, default `8080` |
| `APP_SUBNET` | no | Docker subnet whose proxies are trusted, default `172.31.250.0/24` |
| `IMAGE_TAG` | no | API image tag, used for rollback |

Frontend (set in Cloudflare Pages, not in this file): `SHOPAPP_API_BASE_URL`.

## 3. Start the database and API

```bash
docker compose -f compose.production.yml --env-file .env.production up -d --build
docker compose -f compose.production.yml --env-file .env.production ps     # wait until api shows "(healthy)", ~30 s
curl -s http://localhost:8080/health                                       # {"status":"Healthy"}
docker compose -f compose.production.yml --env-file .env.production logs api | grep -iE "migration|administrator"
```

**Migrations:** the API applies all EF Core migrations automatically on startup. On the first start the log shows `Failed executing DbCommand ... __EFMigrationsHistory` once. That is normal: EF checks for the history table before creating it. You should also see `Initial administrator account created from AdminSeed configuration.` A real problem looks like `Database migration failed`.

## 4. Load the demo data

```bash
deploy/scripts/seed-demo.sh            # prints: categories=4 products=7 variants=24
```

- It targets only the `shopapp-prod` database (it always uses `compose.production.yml` + `.env.production`).
- It refuses to run before migrations have created the schema.
- It is idempotent (fixed IDs + `ON CONFLICT DO NOTHING`), so running it twice changes nothing.
- All records are fictional (brands "Demo Atletik", "Örnek Spor", "Kurgu Koşu"). Images are the product photos bundled with the frontend (`/src/assets/images/products/...`), so they are served by Pages.

## 5. Cloudflare Tunnel

In the Cloudflare dashboard (nothing is created by this repository):

1. **Zero Trust → Networks → Tunnels → Create a tunnel** → type **Cloudflared** → name `shopapp`.
2. On the "Install connector" screen choose **Docker**, then copy only the token (the long value after `--token`). Do not run the shown command. Put the token in `.env.production` as `CLOUDFLARE_TUNNEL_TOKEN`.
3. **Public Hostname → Add a public hostname**:

   | Field | Value |
   |---|---|
   | Subdomain | `api` |
   | Domain | `<your-domain>` |
   | Path | *(empty)* |
   | Service type | `HTTP` |
   | Service URL | `api:5000` |

   `api` is the Docker Compose service name, and 5000 is the port the API listens on inside its container. Cloudflare creates the DNS record automatically.
4. **SSL/TLS → Edge Certificates → Always Use HTTPS: On.** This is required: it redirects `http://api.<domain>` to HTTPS at the edge.
5. Start the connector:

   ```bash
   docker compose -f compose.production.yml --env-file .env.production --profile tunnel up -d
   docker compose -f compose.production.yml --env-file .env.production logs cloudflared | grep -i "registered tunnel connection"
   curl -s https://api.<your-domain>/health                                   # {"status":"Healthy"}
   ```

   The tunnel should show **Healthy** in the dashboard.

How HTTPS works here: TLS ends at Cloudflare. cloudflared forwards plain HTTP over the private Docker network and adds `X-Forwarded-Proto: https` / `X-Forwarded-For`. The API trusts those headers only from `APP_SUBNET`, so it treats requests as HTTPS, sends HSTS and logs the real client IP. Requests from anywhere else cannot spoof them.

## 6. Remove the admin bootstrap credentials

After you have logged in once as the admin:

```bash
sed -i 's/^ADMIN_SEED_EMAIL=.*/ADMIN_SEED_EMAIL=/; s/^ADMIN_SEED_PASSWORD=.*/ADMIN_SEED_PASSWORD=/' .env.production
docker compose -f compose.production.yml --env-file .env.production --profile tunnel up -d    # recreates the api container without them
docker compose -f compose.production.yml --env-file .env.production exec api printenv AdminSeed__Password   # prints an empty line
```

The admin account stays in the database. The seeder only ever creates an admin when **no** Admin exists and the e-mail is unregistered; it never changes an existing account. Registration from the website always creates normal customers.

## 7. Cloudflare Pages (frontend)

Dashboard → **Workers & Pages → Create → Pages → Connect to Git** → select the repository (after you have pushed it).

| Setting | Value |
|---|---|
| Production branch | `main` |
| Framework preset | `None` |
| Root directory (advanced) | `src/Frontend/ShopApp.Web` |
| Build command | `npm run build:pages` |
| Build output directory | `dist` |
| Environment variable (Production) | `SHOPAPP_API_BASE_URL` = `https://api.<your-domain>` |
| Environment variable (optional) | `NODE_VERSION` = `22` |

What the build does (`scripts/build-pages.mjs`):
- It creates a clean `dist/` containing only `index.html`, a generated `config.js` and the JS/CSS/image files under `src/`. No `package.json`, scripts, Markdown, backend code or env files.
- It fails if `SHOPAPP_API_BASE_URL` is missing or not `https://`.

**SPA routing:** there is no `404.html`, so Pages serves `index.html` for unknown paths and refreshing `/urunler/<id>` works. Don't add a `404.html` or a `/* /index.html 200` `_redirects` rule (Pages rejects that rule as a loop).

After the first deploy, note the real URL (`https://<project>.pages.dev`). If it differs from `CORS_ORIGIN_0`, fix `.env.production` and run `docker compose ... --profile tunnel up -d`.
Preview deployments (`https://<hash>.<project>.pages.dev`) are different origins and will be blocked by CORS. That's expected; demo from the production URL.

To try the build locally: `cd src/Frontend/ShopApp.Web && SHOPAPP_API_BASE_URL=https://api.example.com npm run build:pages && npx -y serve@14.2.8 -s dist -l 3000`

## 8. Verify everything

```bash
# API checks against the public URL (creates one throwaway customer + order):
API_URL=https://api.<your-domain> ORIGIN=https://<project>.pages.dev ADMIN_EMAIL=<admin e-mail> deploy/scripts/smoke.sh   # asks for the admin password
```

Then in a browser on `https://<project>.pages.dev`:
1. Browse products and open one.
2. Refresh the page.
3. Register and log in.
4. Pick a size and colour and add the product to the basket.
5. Add an address under Profile.
6. Check out, then open Siparişlerim.
7. Log in as admin and open `/admin/siparisler`.

## 9. Everyday operations

| Task | Command (prefix: `docker compose -f compose.production.yml --env-file .env.production`) |
|---|---|
| Status | `... --profile tunnel ps` |
| Logs | `... logs -f --tail=100 api` (or `db`, `cloudflared`) |
| Take the public API offline only | `... stop cloudflared` |
| Stop everything (keeps data) | `... --profile tunnel stop` |
| Start again | `... --profile tunnel start` |
| Restart after a reboot | automatic (`restart: unless-stopped` + `systemctl enable docker`), unless you stopped it manually |
| Remove containers (keeps data) | `... --profile tunnel down` |
| Deploy new code | `git pull` (you), then `docker tag shopapp-api:latest shopapp-api:prev && ... --profile tunnel up -d --build` |

⚠️ Never run `down -v` or `docker volume rm shopapp-prod_pg_data`: that **deletes the database**.

## 10. Backup and restore

```bash
mkdir -p backups && chmod 700 backups        # backups/ and *.dump are git-ignored
docker compose -f compose.production.yml --env-file .env.production exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > backups/shopapp-$(date +%F-%H%M).dump
```

Restore (replaces the current data):

```bash
docker compose -f compose.production.yml --env-file .env.production stop api cloudflared
docker compose -f compose.production.yml --env-file .env.production exec -T db \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < backups/<file>.dump
docker compose -f compose.production.yml --env-file .env.production --profile tunnel start
```

Backups contain password hashes and customer data, so keep them private.

## 11. Rollback

- **API code:** `IMAGE_TAG=prev docker compose -f compose.production.yml --env-file .env.production --profile tunnel up -d --no-build api`
- **Database:** migrations are forward-only (some `Down` methods throw on purpose). If a release changed the schema, restore the backup taken before it, then start the previous image.
- **Frontend:** Pages → your project → Deployments → previous deployment → **Rollback to this deployment**.

## 12. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `api` stays `unhealthy` | `logs api`. Usually a missing variable (startup error names it), DB not ready, or `ALLOWED_HOSTS` missing `localhost`. |
| `required variable ... is missing` | `.env.production` incomplete, or you forgot `--env-file .env.production`. |
| Browser: "CORS" error in console | `CORS_ORIGIN_0` ≠ the exact Pages origin (scheme + host, no slash). Fix it and run `up -d`. |
| Browser calls `http://localhost:5048` | Pages variable `SHOPAPP_API_BASE_URL` missing at build time; set it and redeploy. |
| `400 Bad Request` on every API call | `ALLOWED_HOSTS` doesn't include the hostname you're using. |
| Tunnel 502 / 1033 | `cloudflared` not running or the service URL isn't `http://api:5000`; check `logs cloudflared`. |
| Log line "Failed to determine the https port for redirect" | Harmless: plain-HTTP local/health requests aren't redirected; HTTPS is enforced at Cloudflare. |
| Admin not created | Seeder skipped: an Admin already exists, the e-mail is already registered, or the password breaks the policy (see `logs api`). |
| Port 8080 already in use | Set `API_HOST_PORT=18080` in `.env.production`. |

## 13. Tests

```bash
dotnet test ShopApp.sln                        # backend unit tests
node --test tests/*.test.js                    # frontend unit tests
# Browser E2E against a running local stack (from deploy/e2e):
cd deploy/e2e && npm ci && npx playwright install chromium      # or set E2E_CHANNEL=chrome to use installed Chrome
E2E_API_URL=http://localhost:8080 E2E_ADMIN_EMAIL=<admin e-mail> E2E_ADMIN_PASSWORD='<password>' npx playwright test
```

For E2E, `CORS_ORIGIN_0` must be `http://localhost:3000` (use a separate test env file). The E2E and smoke tests create throwaway customers and orders.

## Security notes

- `appsettings.json` (the only settings file in the image) holds no credentials. Dev values live in `appsettings.Development.json`, which is excluded from the image.
- Values in Git history to treat as exposed: the dev DB password `postgres456` and a JWT `SecretKey` in `src/Services/Servisler/StokServis/appsettings.json`. Production never uses them.
- Swagger is off in Production. KargoServis, KategoriServis and StokServis are not deployed; the admin order view simply shows no shipment info.
- JWTs are kept in `sessionStorage`; only the configured frontend origin passes CORS.
