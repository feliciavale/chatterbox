# Chatter Box (DevOps project)

[![CI](https://github.com/feliciavale/chatterbox/actions/workflows/ci.yml/badge.svg)](https://github.com/feliciavale/chatterbox/actions/workflows/ci.yml)

A small real-time chat app built to show DevOps practice: containers, horizontal scaling,
CI/CD, IaC, Kubernetes and observability. Every tool used is free and open source.

## Screenshots

![A box's #general channel with messages from three members, the box list on the left and an unread badge on another channel](docs/screenshots/chat-light.png)

| | |
|---|---|
| ![The same channel in dark mode](docs/screenshots/chat-dark.png) | ![Box settings, Invite tab: searching for a person by display name to send them an invite](docs/screenshots/invite-people.png) |
| Dark mode | Inviting someone by display name |
| ![An invite card in a private chat with Join box and Decline buttons](docs/screenshots/invite-card.png) | ![Box settings, Members tab with role controls](docs/screenshots/box-settings.png) |
| The invite card the other person sees | Members and roles |
| ![Sign-in page with a Continue with Google button](docs/screenshots/sign-in.png) | <img src="docs/screenshots/mobile.png" alt="The chat on a phone-sized screen" width="260"> |
| Sign-in (Google accounts only) | Phone layout |

The screenshots use demo accounts. To take new ones, run the app and replace the files in
`docs/screenshots/`.

## Stack

| Part | Tool |
|---|---|
| Frontend | Vue 3 + Vite |
| Backend | Node.js + Express + Socket.IO |
| Database | PostgreSQL 16 (accounts, boxes, channels, invites, private chats, messages) |
| Cache / pub-sub | Redis 7 (cross-instance broadcast, online status, rate limits) |
| Load balancer | Nginx |
| Sign-in | Google Identity Services (Google accounts only) |
| Containers | Docker + Docker Compose |
| Orchestration | Kubernetes (Docker Desktop), Helm, Traefik (Gateway API), Argo CD |
| Infrastructure as code | OpenTofu |
| Monitoring | Prometheus, Grafana, Loki, Alloy |
| Load testing | k6 |

## Features

- **Boxes:** groups anyone can create. Each box has channels (topics), starting with `#general`.
- **Invites:** owners and admins can share an invite link, or invite people directly by display
  name. A direct invite arrives as a card in a private chat, and the person joins only by pressing
  Join box. Links can expire after 1 or 7 days or allow 1, 10 or 50 uses; making a new link stops
  the old one.
- **Roles:** owner (everything, including roles and deleting the box), admins (details, channels,
  invite links, removing members) and members. The owner can hand ownership to someone else.
- **Private chats:** one-to-one, with anyone, found by display name.
- **Messages:** links are clickable. Links to Chatter Box (such as invite links) open inside the
  app, and other links open in a new tab. Message text is never treated as HTML. Times use one
  24-hour format (`14:05`) in every browser, in the reader's own time zone.
- **Unread counts** per channel, per box and for private chats. Muting a box hides its counts.
- **Settings:** per box (name and description, channels, invite link, members and roles, mute,
  leave or delete) and for the whole app (display name, light or dark mode, text size).

## Run it

You need a Google Client ID first: sign-in is Google only (steps below).

```bash
cp .env.example .env          # then paste your GOOGLE_CLIENT_ID into .env
docker compose up --build --remove-orphans
```

Open http://localhost:8080 in **two different browsers** (or one normal + one private window)
and sign in with a different Google account in each.

When `nginx/nginx.conf` changes, also run `docker compose restart nginx`: Nginx reads its
config only when it starts.

### Turn on Google sign-in (free)

1. Open https://console.cloud.google.com and create a project (no billing account needed).
2. Open **Google Auth Platform**. If asked, click **Get started** and fill in the app name
   (Chatter Box), your support email and audience **External**.
3. Go to **Clients**, click **Create client** and choose application type **Web application**.
4. Under **Authorized JavaScript origins**, add both `http://localhost:8080` and `http://localhost`
   (Google requires both for local testing). No redirect URI is needed.
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) into `.env` as `GOOGLE_CLIENT_ID=...`.
6. Restart: `docker compose up -d`. The Google button appears on the sign-in page.

While the app's audience is in **Testing** status, only the Google accounts you add as test users
(under **Audience**) can sign in. Add every account you want to test with.

## How sign-in and access are protected

- The Google button sends a signed ID token, which the server checks with Google's public keys.
- Sessions are random tokens in an `HttpOnly` cookie; only their SHA-256 hash is stored.
- Requests from other websites are rejected, and every chat connection must carry a valid session.
- Every action checks membership and role in the database on the server, including each message
  sent. Removing someone from a box cuts off their live connection to it straight away.
- Invite codes are 64 random bits. Rate limits (shared through Redis) cap sign-ins, box creation,
  joining, searches and messages.

## Prove the scaling works

Compose starts **2 chat-api replicas**. The bottom of the sidebar shows "Server: <container id>".
When the two browsers show different container ids, they're on different replicas,
and messages, unread counts and online status still reach both, because Redis bridges the instances.

Useful commands:

```bash
docker compose ps                         # see both chat-api replicas
docker compose logs -f chat-api           # JSON logs from both replicas
docker compose up -d --scale chat-api=3   # scale to 3, then restart nginx:
docker compose restart nginx
docker compose stop <one chat-api container>   # clients auto-reconnect to the other
```

## Run it on Kubernetes

The Helm chart in `deploy/helm/chatterbox` runs the same app on a Kubernetes cluster, using the
images the pipeline publishes. These steps use Docker Desktop's built-in Kubernetes.

| Object | Purpose |
|---|---|
| API Deployment | 2 to 5 copies, added automatically when average CPU passes 70% (HorizontalPodAutoscaler). Rolling updates start a new copy before stopping an old one, and a PodDisruptionBudget keeps at least one running during maintenance |
| Frontend Deployment | The built Vue app served by nginx |
| PostgreSQL StatefulSet | The database, with its own persistent disk |
| Redis Deployment | Online status, rate limits and messages between API copies |
| Gateway + HTTPRoute | Kubernetes Gateway API routing: `/api` and `/socket.io` to the API, everything else to the frontend. Handled by Traefik |
| ConfigMap and Secret | Settings, and the database password and Google Client ID. The Secret is created by OpenTofu (or by hand with kubectl), so it never goes into Git |

Every container runs as a non-root user with a read-only filesystem, no Linux capabilities
and the default seccomp profile. The API has separate readiness (`/healthz`, checks the
database and Redis) and liveness (`/livez`, the process only) probes, so a database outage
takes copies out of rotation instead of restarting them all.

### Set up the cluster (once)

1. In Docker Desktop, open **Kubernetes**, select **Create cluster**, choose **kind** and create it.
   Check with `kubectl get nodes`.
2. Install Helm (Windows: `winget install Helm.Helm`, then open a new terminal).
3. Install the Gateway API, Traefik and metrics-server (needed for autoscaling). Traefik chart
   43.3.0 runs Traefik v3.8, which needs the Gateway API v1.7.0 definitions, so the two versions go together:

```bash
kubectl apply --server-side -f https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.7.0/standard-install.yaml

helm repo add traefik https://traefik.github.io/charts
helm repo add metrics-server https://kubernetes-sigs.github.io/metrics-server/
helm repo update
helm install traefik traefik/traefik --version 43.3.0 -n traefik --create-namespace -f deploy/traefik-values.yaml
helm install metrics-server metrics-server/metrics-server -n kube-system --set "args={--kubelet-insecure-tls}"
```

### Install Chatter Box

Create the namespace and the Secret, then install the chart (PowerShell, from the project folder):

```powershell
$clientId = ((Get-Content .env | Where-Object { $_ -match '^GOOGLE_CLIENT_ID=' }) -split '=', 2)[1].Trim()
$dbPassword = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ })
kubectl create namespace chatterbox
kubectl -n chatterbox create secret generic chatterbox-secrets --from-literal=POSTGRES_PASSWORD=$dbPassword --from-literal=GOOGLE_CLIENT_ID=$clientId

helm install chatterbox deploy/helm/chatterbox -n chatterbox
kubectl get pods -n chatterbox -w
```

Open http://localhost. Useful commands:

```bash
kubectl get pods,svc,hpa -n chatterbox            # what is running
kubectl logs -n chatterbox deploy/chatterbox-api  # API logs
helm upgrade chatterbox deploy/helm/chatterbox -n chatterbox   # apply chart changes
helm uninstall chatterbox -n chatterbox           # remove the app (the database disk stays)
```

### Ship an update (manual Helm installs)

With Argo CD (next section) updates are automatic. Without it, the chart uses the `latest` image
tag, which does not change when the pipeline publishes a new image, so `helm upgrade` alone does
not restart anything. After a push, wait for the pipeline to finish, then replace the pods:

```bash
kubectl rollout restart deployment/chatterbox-frontend -n chatterbox   # or chatterbox-api
kubectl rollout status deployment/chatterbox-frontend -n chatterbox
```

Restarting before the pipeline finishes just reloads the old image.

## Deploy with Argo CD (GitOps)

Git is the single source of truth for what runs. Nobody runs `helm install` or `kubectl rollout`:

1. A push to `main` runs the pipeline: lint, tests, the Kubernetes deploy test, then images built,
   scanned and published with the commit as their tag (for example `sha-08e0fff`).
2. The pipeline's last job sets both image tags in `deploy/helm/chatterbox/values-local.yaml` to
   that commit and pushes the change as a `[skip ci]` commit.
3. Argo CD, running in the cluster, checks the repository about every minute, sees that the cluster
   no longer matches Git, and rolls out the new images one pod at a time.

| File | Purpose |
|---|---|
| `deploy/argocd/argocd-values.yaml` | Argo CD settings for a laptop: no Dex or notifications, Git checked about every minute |
| `deploy/argocd/chatterbox-app.yaml` | The Argo CD Application: deploy `deploy/helm/chatterbox` from `main` into the `chatterbox` namespace, with automatic sync, pruning and self-healing |
| `deploy/helm/chatterbox/values-local.yaml` | The image versions for this cluster. Written by the pipeline, not by hand |

Self-healing means a change made directly in the cluster (for example `kubectl scale` or
`kubectl edit`) is undone to match Git. To roll back a release, revert its commit. The database
password and Google Client ID stay in the Kubernetes Secret created with kubectl, outside Git.

Because the pipeline pushes to `main`, run `git pull` before pushing your own next change.

### Set up Argo CD (once)

After the first pipeline run that ends with a "Deploy sha-..." commit:

```bash
helm repo add argo https://argoproj.github.io/argo-helm
helm repo update
helm install argocd argo/argo-cd --version 10.20.12 -n argocd --create-namespace -f deploy/argocd/argocd-values.yaml

# If the app was installed with helm before: remove only Helm's record of it (the app keeps running)
kubectl delete secret -n chatterbox -l owner=helm,name=chatterbox

kubectl apply -f deploy/argocd/chatterbox-app.yaml
kubectl get application -n argocd     # SYNC STATUS Synced, HEALTH STATUS Healthy
```

Open the dashboard with `kubectl port-forward svc/argocd-server -n argocd 8081:80` and go to
http://localhost:8081. The user is `admin`. The first password is in the Secret
`argocd-initial-admin-secret` (PowerShell):

```powershell
$pw = kubectl -n argocd get secret argocd-initial-admin-secret -o jsonpath="{.data.password}"
[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($pw))
```

After signing in, change the password under **User Info**, then **Update Password**. Sign in again with the
new password, then delete the first password so it no longer sits in the cluster:

```powershell
kubectl delete secret argocd-initial-admin-secret -n argocd
```

Stop the port-forward with Ctrl+C when you are done. Argo CD keeps running and syncing without it.

## Infrastructure as code (OpenTofu)

Everything around the app is described in `infra/local/` and installed with
[OpenTofu](https://opentofu.org), the open-source fork of Terraform. Argo CD then deploys the app
itself from Git, so the work is split three ways:

| Layer | Tool | Manages |
|---|---|---|
| Platform | OpenTofu (`infra/local/`) | Gateway API, Traefik, metrics-server, Argo CD, Prometheus and Grafana, Loki, Alloy, the `chatterbox` namespace and Secret, the Argo CD Application |
| App | Argo CD | Chatter Box, from the Helm chart and `values-local.yaml` |
| Build | GitHub Actions | Tests, images, scans, and the commit that tells Argo CD about a new version |

| File | What it describes |
|---|---|
| `networking.tf` | Gateway API definitions, Traefik, metrics-server |
| `monitoring.tf` | kube-prometheus-stack, Loki, Alloy (settings in `deploy/monitoring/`) |
| `argocd.tf` | Argo CD, the app's namespace and Secret, and the Application (from `deploy/argocd/chatterbox-app.yaml`) |

Chart versions are pinned in these files, and the settings are the same values files the manual
steps above use, so both ways give the same cluster. The pipeline checks the formatting and
validates the configuration on every push.

Two choices worth knowing:

- **The Secret is created once and never rewritten.** PostgreSQL keeps the password it was first set
  up with, so OpenTofu ignores later changes to the Secret. On a new cluster it makes a random
  database password and reads the Google Client ID from `.env`.
- **The state file stays on this computer.** `terraform.tfstate` records what OpenTofu manages,
  including the Secret's values, so `infra/local/.gitignore` keeps it out of Git.

### Build the cluster with OpenTofu

On a new Docker Desktop cluster (see [Set up the cluster](#set-up-the-cluster-once), step 1), with
`GOOGLE_CLIENT_ID` in `.env`:

```powershell
winget install --exact --id=OpenTofu.Tofu   # once, then open a new terminal
cd infra/local
tofu init
tofu plan       # shows what will be created
tofu apply      # creates it, about 10 minutes the first time
```

Then follow the README from [Deploy with Argo CD](#deploy-with-argo-cd-gitops): Argo CD is already
set up and starts deploying Chatter Box on its own. Later changes work the same way: edit a file,
run `tofu plan` to see the difference, then `tofu apply`.

To apply exactly what was reviewed, save the plan and apply that file. In PowerShell, put quotes
around the option, because PowerShell splits `-out=name.tfplan` at the dot:

```powershell
tofu plan "-out=change.tfplan"
tofu apply "change.tfplan"
```

### How the existing cluster was brought under OpenTofu

The cluster was first built by hand with the commands above. Instead of reinstalling, the existing
installs were imported with `import` blocks (a one-time `imports.tf`, deleted afterwards):

1. `tofu plan` showed 8 imports. The 6 Helm releases also showed an update, because an import does not
   record OpenTofu's own settings (the chart repository, the values file, wait and timeout).
2. `tofu apply` imported everything and ran one `helm upgrade` per release with the same chart version
   and the same values. Comparing each release's history before and after showed no difference in
   the Kubernetes objects, so nothing restarted. The Argo CD Application was adopted, not recreated.
3. `tofu plan` then reported **No changes**, and `imports.tf` was deleted.

One step failed on the first try: the Gateway API command, because Windows' `cmd` kept the quotes
around the kubeconfig path. The path now goes to `kubectl` in the `KUBECONFIG` environment
variable, which needs no quoting on Windows or Linux, and a second `tofu apply` finished the rest.

## Monitoring (Prometheus, Grafana, Loki)

The monitoring stack runs in its own `monitoring` namespace:

| Part | What it does |
|---|---|
| Prometheus | Reads `/metrics` from every API copy every 15 seconds, plus pod CPU and memory and the autoscaler's state |
| Grafana | Shows the data. The **Chatter Box** dashboard comes with the Helm chart |
| Loki | Keeps the logs of the `chatterbox` and `traefik` pods for 3 days |
| Alloy | Reads those pod logs through the Kubernetes API and sends them to Loki |

What the API reports at `/metrics`:

| Metric | Meaning |
|---|---|
| `chat_connected_sockets` | Live chat connections on that copy |
| `chat_messages_total` | Messages sent, by `kind` (`channel` or `dm`) |
| `http_request_duration_seconds` | Time taken by each API request, by `method`, `route` and `status`. The route is the pattern (`/api/boxes/:id`), never the real path, and requests refused before a route is chosen count as `unmatched` |
| `process_*`, `nodejs_*` | Node.js memory, CPU and event loop |

The **Chatter Box** dashboard shows: API copies wanted and running, CPU per copy against the
autoscaler's 70% line, live connections per copy, messages per second, requests by status,
response time (median, p95, p99), memory per copy, error log lines and the API logs.

### Install the monitoring stack (once)

Install it **before** pushing a change that sets `monitoring.enabled: true` in
`values-local.yaml`. The chart then adds a ServiceMonitor, a type that only exists once the
Prometheus Operator is installed.

```powershell
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo add grafana-community https://grafana-community.github.io/helm-charts
helm repo add grafana https://grafana.github.io/helm-charts
helm repo update

helm install kps prometheus-community/kube-prometheus-stack --version 96.9.3 -n monitoring --create-namespace -f deploy/monitoring/kube-prometheus-stack-values.yaml --wait --timeout 10m
helm install loki grafana-community/loki --version 22.6.0 -n monitoring -f deploy/monitoring/loki-values.yaml --wait --timeout 10m
helm install alloy grafana/alloy --version 1.17.0 -n monitoring -f deploy/monitoring/alloy-values.yaml --wait --timeout 5m

kubectl get pods -n monitoring    # every pod Running
```

Then Argo CD adds the ServiceMonitor and the dashboard with the next sync.

Together these use about 1 to 1.5 GB of memory. Prometheus keeps no volume, so its data starts fresh
when its pod restarts. Loki keeps its logs on a 2 GB volume.

Docker Desktop's virtual machine needs enough memory for all of this. With 4 GB, installing the
stack made even Kubernetes' own parts fail their health checks; with 8 GB the whole cluster uses
about 3.3 GB. The limit is set in `%UserProfile%\.wslconfig`:

```ini
[wsl2]
memory=8GB
processors=4
```

Then quit Docker Desktop, run `wsl --shutdown`, and start Docker Desktop again.

### Open Grafana

```powershell
kubectl port-forward svc/kps-grafana -n monitoring 3000:80
```

Go to http://localhost:3000. The user is `admin`. The password was generated on install:

```powershell
$pw = kubectl -n monitoring get secret kps-grafana -o jsonpath="{.data.admin-password}"
[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($pw))
```

Open **Dashboards**, then **Chatter Box**. To search all logs, open **Explore**, choose **Loki** and
try `{namespace="chatterbox", container="api", level="error"}`.

## Load test (k6)

`loadtest/chat.js` simulates many people with the app open. Each virtual user:

- keeps a live chat connection (Socket.IO over WebSocket) open for a minute, then reconnects
- loads its boxes every 2 seconds
- with `CHANNEL_ID` set, also sends a message into that channel every 5 seconds

By default it ramps up to 300 users over 1 minute, stays there for 4 minutes, then ramps down.
On a laptop that is usually enough to push the API above the autoscaler's 70% CPU line, so you
can watch it add copies. If it stays below, raise `PEAK`, or add messages as in step 4.

### Run it

1. Install k6 (once), then open a new PowerShell window:
   ```powershell
   winget install k6 --source winget
   ```
2. Copy your sign-in. Open http://localhost and sign in, press F12, then go to **Application**,
   **Cookies**, `http://localhost`, and copy the value of `cb_session`. It is your sign-in:
   don't share it or commit it. Signing out ends it.
3. Optional, to include messages: make a box just for the test (the messages stay in it). Open its
   channel: the address ends in `/b/<box>/<channel>`. The last number is the channel id.
4. Run it from the repository folder. Without messages:
   ```powershell
   k6 run -e SESSION="<cb_session value>" loadtest/chat.js
   ```
   With messages, use fewer users. Each message goes to everyone in the channel, so 300 users
   sending would mean about 30,000 deliveries a second:
   ```powershell
   k6 run -e SESSION="<cb_session value>" -e CHANNEL_ID=<channel id> -e PEAK=150 loadtest/chat.js
   ```
   `PEAK`, `RAMP` and `HOLD` change the size and length, for example `-e HOLD=2m`.
5. Watch the API copies being added, in the Grafana dashboard or with:
   ```powershell
   kubectl get hpa -n chatterbox -w
   ```

The test passes when fewer than 1% of page loads fail, 95% of them answer within 500 ms and 95%
of chat connections are ready within 2 seconds. After it ends, the autoscaler waits 5 minutes
before removing the extra copies.

### Results on the local cluster

A run on 23 December 2026 with the default settings (300 users, no messages), on Docker Desktop
with 8 GB of memory and 4 CPUs:

| Check | Result | Pass condition |
|---|---|---|
| Failed page loads | 0 of 47,866 | under 1% |
| Page loads, 95% answered within | 50 ms | 500 ms |
| Chat connections, 95% ready within | 91 ms | 2 s |
| Failed chat connections | 0 of 1,650 | under 10 |

About 123 requests a second reached the API while 300 users were connected. About a minute in,
CPU went above 70% of what the API copies reserve, and the autoscaler went from 2 copies to 4,
then to 5 (the most allowed) 30 seconds later. Once the test ended, CPU fell to 6%, and after its
5-minute wait the autoscaler went back down one copy at a time: 4, 3, then 2.

![The Chatter Box dashboard during the load test: API copies step from 2 to 4 and 5, then back down to 2, while CPU per copy peaks above the 70% line and live connections spread over the new copies](docs/screenshots/grafana-load-test.png)

![Lower half of the dashboard: about 145 requests per second at the peak, all answered with status 200, a median response time of about 5 ms with p95 under 50 ms, and memory per copy staying under 64 MiB](docs/screenshots/grafana-api.png)

## CI pipeline (GitHub Actions)

`.github/workflows/ci.yml` runs on every push and pull request:

| Job | What it checks |
|---|---|
| Lint | ESLint on both apps (no warnings allowed), plus a production build of the frontend |
| API tests | Starts **two** copies of the API against real PostgreSQL and Redis, then checks sign-in, permissions, invites, private chats and that a live message sent through one copy reaches a user on the other |
| Compose | `docker-compose.yml` is valid |
| OpenTofu | `infra/local/` is formatted (`tofu fmt`) and valid (`tofu validate`), with the providers checked against the lock file |
| Deploy test | Creates a throwaway Kubernetes cluster (kind), installs Traefik and the Helm chart with the images built in the same run, and checks the frontend, the API and the live chat endpoint answer through the Gateway |
| Images | Builds both Docker images and scans them with Trivy. The build fails on HIGH or CRITICAL issues that have a fix. All findings appear under the repo's **Security** tab |
| Release | On `main` only, after the images are published: sets the image tags in `values-local.yaml` to the commit and pushes that change, which Argo CD deploys |

Images are only published after every other job passes, including the deploy test. On pushes to `main` they are published to
GitHub Container Registry as `ghcr.io/feliciavale/chatterbox-chat-api` and
`ghcr.io/feliciavale/chatterbox-frontend`, tagged `latest` and with the commit (`sha-...`).
Dependabot (`.github/dependabot.yml`) opens weekly pull requests for minor and patch updates
to packages, base images and actions, and each one goes through the same pipeline. Major
versions (and new Node.js major versions) are upgraded by hand, because they need code changes.
Merge these pull requests one at a time and let each run on `main` finish first: a new push to
`main` cancels the run still going there. Each merge then ends with its own release, which Argo CD
rolls out. Alpine 3.25 for the frontend image and Vue 3.5.48 were updated this way.

Hardening in the images:

- Both run as a non-root user and have health checks.
- Both update every Alpine package at build time, so a rebuild picks up new security fixes
  without waiting for an upstream image to be republished.
- The frontend serves files with nginx from Alpine's own package repository.
- The API image has npm, yarn and corepack removed after installing.

### Run the checks locally

Lint works anywhere Node.js is installed:

```bash
cd apps/chat-api && npm ci && npm run lint
cd ../frontend && npm ci && npm run lint
```

The API tests (`npm test` in `apps/chat-api`) need PostgreSQL and Redis reachable on
`localhost` (or set `DATABASE_URL` and `REDIS_URL`). Docker Compose keeps those two private
to its own network, so the tests normally run in the pipeline.

## Security

To report a security problem, see [SECURITY.md](SECURITY.md). Please use the repository's
private vulnerability reporting (the **Report a vulnerability** button on the **Security** tab)
or email, not a public issue.

What the repository checks automatically:

| Check | What it catches |
|---|---|
| Trivy (in the CI pipeline) | Known vulnerabilities in both Docker images. Results appear under **Security**, then **Code scanning** |
| Dependabot alerts | Known vulnerabilities in npm packages |
| Dependabot updates | Outdated packages, base images and actions (weekly pull requests) |
| Secret scanning | Passwords, keys and tokens committed by mistake |

How the app itself protects accounts and data is described in
[How sign-in and access are protected](#how-sign-in-and-access-are-protected).

## Design notes

- **WebSocket-only transport:** the client skips HTTP long-polling, so the load balancer
  doesn't need sticky sessions.
- **Config from env vars only**, so the same image runs in Compose, Kubernetes or anywhere.
- **Database schema** is created and upgraded by chat-api on startup (`src/db.js`). A Postgres
  advisory lock stops two replicas from migrating at the same time.
- **`/healthz`** checks Postgres and Redis; used by Docker healthchecks (and Kubernetes probes later).
- **`/metrics`** exposes Prometheus metrics: `chat_connected_sockets`, `chat_messages_total`
  plus Node defaults. Internal only, not routed through nginx.
- **Graceful shutdown** on SIGTERM: updates online status for this instance's users, closes sockets
  (clients reconnect to another replica) and closes DB/Redis connections.

## Design

Style: brutalist. Square corners, 3px black borders, hard offset shadows that press flat when
clicked, and panels that sit on a visible grid instead of floating.

| Name | Hex | Used for |
|---|---|---|
| Oat | `#F0E6DA` | Dominant: every page, panel and input |
| Butter | `#FFEDAB` | Focus, hover, your own messages, labels |
| Cherry | `#75070C` | Headings, brand name, main buttons, errors |
| Olive | `#4F6815` | Active box and channel, online markers, secondary text |
| Black | `#000000` | Borders, shadows, body text |

Typeface: Archivo (variable width and weight), self-hosted through `@fontsource-variable/archivo`.
Headings and channel names use its extra-wide black style; messages use the normal width for easy reading.

Site name and operator details live in `apps/frontend/src/config.js`.

Logo: the dizzy box mascot (`apps/frontend/src/assets/logo.png`) with the name beside it.
It is also shown in empty channels and empty screens. The favicons in `public/` are made from the same image;
regenerate them if the logo changes.

Appearance (Light, Dark, Match my device) and text size (Small, Default, Large, Larger) are set in **Settings**. Colours are theme tokens in `src/style.css`; the dark theme uses a black ground with Oat lines, Butter headings and Olive for your own messages. All sizes are in `rem`, so text size scales everything. Both are saved in the browser.

## Status and checklist

This is a portfolio project. It runs locally, with Docker Compose or on a local Kubernetes
cluster, and is not published as a public website.

- [x] Favicon (`favicon.ico`, `favicon-32.png`, `apple-touch-icon.png`, `icon-192.png`, `site.webmanifest`)
- [x] No "made with AI" tag anywhere in the app
- [x] Privacy policy page at `/privacy`
- [x] Terms and conditions page at `/terms`
- [x] Operator name and contact email filled in (`apps/frontend/src/config.js`)

If it is ever published, these would also be needed: a domain with HTTPS, `APP_URL` set to the
real address and `COOKIE_SECURE=true`, the real address added to **Authorized JavaScript origins**
in Google Cloud with the app published under **Audience**, a legal review of the privacy and
terms pages, and a licence for the mascot illustration.

## Roadmap

- [x] Phase 1: App + Docker Compose with 2 replicas
- [x] Phase 2: GitHub Actions: lint, API tests, build, Trivy scan, push to GHCR, Dependabot
- [x] Phase 3: Kubernetes (Docker Desktop, kind) + Helm chart + Gateway API (Traefik) + HPA, with a deploy test in CI
- [x] Phase 4: GitOps with Argo CD: the pipeline commits the new image tags, Argo CD syncs the cluster with self-healing
- [x] Phase 5: Monitoring with Prometheus, Grafana, Loki and Alloy, plus a k6 WebSocket load test that makes the autoscaler add API copies
- [x] Phase 6: Infrastructure as code with OpenTofu: the cluster's platform (Traefik, Argo CD, monitoring) imported and managed from `infra/local/`
