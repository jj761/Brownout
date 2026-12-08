# Deploying Brownout

Brownout runs as one container: a Node process that serves the API and the built web app
from the same origin, plus a PostgreSQL database. This guide deploys the container to
[Fly.io](https://fly.io) and the database to [Neon](https://neon.tech). The image runs
anywhere that can run a Dockerfile; [Other hosts](#other-hosts) lists what any platform needs.

## What the container does

On start, `node dist/start.js`:

1. applies pending database migrations;
2. upserts the five built-in challenges (their hidden seeds come from `CHALLENGE_SEED_SECRET`);
3. starts the server on `PORT` (or `API_PORT`, default 3001): the API under `/api`, the web
   app for every other path, and the challenge verification worker.

Both start-up steps are idempotent, so every restart and every deploy runs them. `GET
/api/health` answers `{"ok":true}` once the server is up and the database answers. The
image runs as the unprivileged `node` user and stops cleanly on `SIGTERM`.

### Configuration

| Variable                | Required  | Description                                                                                                                                                      |
| ----------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`          | yes       | PostgreSQL connection string. Must be a direct (session) connection: the server keeps a `LISTEN` connection open, which a transaction-mode pooler breaks.        |
| `APP_ORIGIN`            | yes       | The public URL, such as `https://brownout.fly.dev`, without a trailing slash. Used for the OAuth redirect and to reject cross-site requests.                     |
| `CHALLENGE_SEED_SECRET` | yes       | At least 16 characters. Derives each challenge's hidden seeds. Keep it fixed: changing it changes the hidden seeds, so earlier results are no longer comparable. |
| `GITHUB_CLIENT_ID`      | for login | From the production GitHub OAuth app. Without both GitHub values the site works, but logging in answers `503`.                                                   |
| `GITHUB_CLIENT_SECRET`  | for login | As above.                                                                                                                                                        |
| `NODE_ENV`              | set       | `production` (the image sets it). Enables secure cookies, HSTS and `trust proxy`, and removes the development login.                                             |
| `PORT`                  | no        | The port to listen on. Most platforms set it.                                                                                                                    |
| `SIM_POOL_SIZE`         | no        | Simulation worker threads for challenge verification (default 2). Each may use up to 768 MB, so use 1 on a 1 GB machine.                                         |
| `SIM_WALL_TIMEOUT_MS`   | no        | Wall-clock limit for one verification run (default 120000).                                                                                                      |

`DEV_LOGIN` has no effect in production: the route is not registered.

## 1. Create the database (Neon)

1. Sign up at [neon.tech](https://neon.tech) and create a project. Pick the region closest
   to where the app will run (for the default `fly.toml`, a US East region).
2. On the project dashboard, open **Connect**, turn **Connection pooling** off, and copy the
   connection string. It looks like
   `postgresql://user:password@ep-name-123456.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require`.
   The host must not contain `-pooler`.

The tables are created by the app on its first start. Nothing else needs to be run against
the database.

Neon suspends an idle database and resumes it on the next connection. While the app runs, its
job worker polls the database every few seconds and keeps it awake; with the Fly.io settings
below the app itself stops when nobody uses it, and the database can then suspend too.

## 2. Create the GitHub OAuth app

Create a separate OAuth app for production; the callback URL must match the public origin
exactly.

1. Decide the app name on Fly.io first (step 3), which gives the URL
   `https://<app-name>.fly.dev`.
2. On GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**:
   - **Application name:** Brownout
   - **Homepage URL:** `https://<app-name>.fly.dev`
   - **Authorization callback URL:** `https://<app-name>.fly.dev/api/auth/github/callback`
3. Register it, copy the **Client ID**, then **Generate a new client secret** and copy it.

The app requests the `read:user` scope and stores only the GitHub id, username and avatar URL.

## 3. Deploy to Fly.io

Install `flyctl` ([instructions](https://fly.io/docs/flyctl/install/)) and log in. Fly.io
needs a payment method on the account.

```powershell
fly auth login
```

Create the app with a globally unique name:

```powershell
fly apps create <app-name>
```

Edit [`fly.toml`](../fly.toml): set `app` to that name, and `primary_region` if you want a
region other than Ashburn, Virginia (`fly platform regions` lists them). Then set the
secrets. Generate the challenge secret once and store it somewhere safe:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

```powershell
fly secrets set --stage DATABASE_URL="<neon connection string>" APP_ORIGIN="https://<app-name>.fly.dev" CHALLENGE_SEED_SECRET="<generated value>" GITHUB_CLIENT_ID="<client id>" GITHUB_CLIENT_SECRET="<client secret>"
```

Deploy from the repository root. The image is built on Fly.io's builders, so Docker is not
needed locally:

```powershell
fly deploy
```

The deploy waits for the `/api/health` check to pass. `fly logs` shows the start-up lines:

```
[start] migrations applied, 5 challenges up to date
[api] listening on http://localhost:8080 (production)
[api] serving the web app from /app/apps/web/dist
```

The machine size in `fly.toml` (shared CPU, 1 GB) is the smallest that runs challenge
verification comfortably. It stops when idle and starts on the next request, which takes a
few seconds; set `min_machines_running = 1` to keep one always running.

## 4. Check the deployment

Run the smoke tests against the public URL (anonymous play and the landing demo):

```powershell
$env:BASE_URL = "https://<app-name>.fly.dev"; pnpm e2e --grep "@smoke"; Remove-Item Env:BASE_URL
```

Then check by hand what the tests cannot do without the development login:

- [ ] **Log in with GitHub** from the header; your avatar and name appear.
- [ ] In `/play`, **Save** a demo; it appears under **My designs**.
- [ ] **Share** a run and open the link in a private window: it replays with the same results.
- [ ] Open a challenge, **Submit** a design; the submission page goes from queued to a
      verdict, and a passing design appears on the leaderboard.

## Operations

| Task                     | Command                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Deploy a new version     | `fly deploy` (migrations run on start)                                                                                   |
| Logs                     | `fly logs`                                                                                                               |
| Status and health checks | `fly status`, `fly checks list`                                                                                          |
| Roll back                | `fly releases --image` lists past images; `fly deploy --image <image>` redeploys one                                     |
| Change a secret          | `fly secrets set NAME=value` (restarts the machine)                                                                      |
| Custom domain            | `fly certs add <domain>`, point DNS as it instructs, then update `APP_ORIGIN` and the OAuth app's URLs to the new domain |

The migrations so far only create tables, so rolling back the app does not require rolling
back the database. Several machines can run at once: verification jobs are shared through pg-boss and
every machine forwards live submission updates to its own clients. The general and login rate
limits are counted per machine.

## Other hosts

Any platform that builds a Dockerfile (Render, Railway, a VM with Docker) works the same way:
build the image from the repository root, set the variables from the table above, expose the
port in `PORT`, use `/api/health` as the health check, and give it at least 1 GB of memory.
On a single machine with Docker:

```powershell
docker build -t brownout .
docker run -d --name brownout -p 80:8080 -e PORT=8080 -e DATABASE_URL="..." -e APP_ORIGIN="https://your.domain" -e CHALLENGE_SEED_SECRET="..." -e GITHUB_CLIENT_ID="..." -e GITHUB_CLIENT_SECRET="..." brownout
```

Put HTTPS in front of it (a reverse proxy such as Caddy): in production the session cookie is
`Secure`, so logins only work over HTTPS. The app trusts one proxy in front of it for the
client IP.

## Troubleshooting

| Symptom                                                                 | Cause and fix                                                                                                         |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| The machine exits at start with an error about `CHALLENGE_SEED_SECRET`  | The secret is missing or shorter than 16 characters.                                                                  |
| Start-up fails to connect, or submissions stay queued                   | `DATABASE_URL` points to a pooled host (`-pooler`), or the database is unreachable. Use the direct connection string. |
| A connection error mentions channel binding                             | Remove `&channel_binding=require` from `DATABASE_URL`; `sslmode=require` still encrypts the connection.               |
| **Log in** answers `503 GITHUB_NOT_CONFIGURED`                          | `GITHUB_CLIENT_ID` or `GITHUB_CLIENT_SECRET` is not set.                                                              |
| GitHub shows "The redirect_uri is not associated with this application" | The OAuth app's callback URL does not match `APP_ORIGIN` + `/api/auth/github/callback`.                               |
| Saving or submitting fails with `403 ORIGIN_REJECTED`                   | `APP_ORIGIN` differs from the address in the browser (scheme, host, port, trailing slash).                            |
| Logged in, but the next page is logged out                              | The site is served over plain HTTP; production cookies need HTTPS.                                                    |
| Verification ends with an error after about two minutes                 | The machine is too slow or busy for the run. Raise `SIM_WALL_TIMEOUT_MS`, or use a larger machine.                    |
