# Running the 10x Blocker learning server

The server is one small Node process with no dependencies. `compose.yaml` runs it behind Caddy, which handles HTTPS. This setup was tested in Docker 29 with `node:22-alpine` and Caddy 2.11, including the failure cases listed under [What has been tested](#what-has-been-tested).

**If the server is down, nobody's 10x Blocker stops working.** Devices detect, nudge and learn on their own. They only lose that day's contribution to the shared learning. They retry with a growing, randomised wait (5 minutes, then 10, 20 … up to 6 hours), so an outage does not end in a stampede.

## What you need

- A small Linux VPS. 1 vCPU and 512 MB–1 GB of RAM is plenty. In the test below, the full HTTPS stack served about 2,000 requests a second on 2 CPUs, and each device makes about 5 requests a day.
- A domain or subdomain, e.g. `driftguard.yourdomain.com`, with an A record (and AAAA for IPv6) pointing at the VPS. If you have no domain, a free subdomain from a dynamic-DNS service such as DuckDNS works too.
- Ports 80 and 443 open. Caddy needs port 80 once to get the certificate.

## Set it up (about 15 minutes)

1. **Install Docker** (Ubuntu or Debian):
   ```sh
   curl -fsSL https://get.docker.com | sh
   ```
   The daemon starts at boot.
2. **Get the source onto the server**, for example by copying `driftguard-v1.1.1-source.zip` and running `unzip`.
3. **Configure it:**
   ```sh
   cd dg
   cp .env.example .env
   nano .env        # set DG_DOMAIN, and ADMIN_TOKEN from: openssl rand -hex 32
   ```
4. **Start it:**
   ```sh
   docker compose up -d --build
   docker compose ps
   ```
   `driftguard` should show `(healthy)` and `caddy` should be up.
5. **Check it from your own computer:**
   ```sh
   curl https://driftguard.yourdomain.com/health
   ```
   You should get `{"ok":true,...}`.
6. **Point the extension at it:** put `https://driftguard.yourdomain.com` in `extension/config.js` as `DEFAULT_SERVER`, then zip the extension (see `STORE.md`).
7. **Lock down the machine:**
   ```sh
   ufw allow 22,80,443/tcp && ufw allow 443/udp && ufw enable
   ```
   Also turn on automatic security updates (`unattended-upgrades` on Ubuntu).

## Keeping it running

- **Restarts.** A crash, a `kill -9` or a reboot brings the containers back by themselves (`restart: unless-stopped`). On `docker compose stop` or `down`, the server saves and exits cleanly. Nothing a request sends can crash it.
- **Monitoring.** Point any free uptime monitor at `https://<your domain>/health`, checking every 5 minutes and alerting you by email. `/health` answers 503 if the server has been unable to save its state for 5 minutes (e.g. a full disk).

  Docker's own health check only marks the container unhealthy in `docker compose ps`. Plain Docker does not restart an unhealthy container, which is why the external monitor matters.
- **Logs:**
  ```sh
  docker compose logs --tail 50 driftguard
  ```
  Logs are capped at 3 × 10 MB per container. They contain round results and errors, never IP addresses. Caddy's access log is off, so client addresses are not written anywhere.
- **The pages.** `https://<your domain>/` is the public page: live numbers, how it learns, and the privacy policy (also at `/privacy`, the link for the store's privacy form). `/bye` is the goodbye page the browser opens when someone removes the extension (copies that learn with this server only).
- **Reading feedback.** What people type into the popup's "Share your suggestions or complaints" box is kept on the server, newest first. Open `https://<your domain>/admin` and paste your `ADMIN_TOKEN`: the inbox shows the messages (with a search box), why people removed it (counts per reason and what they wrote), and the learning log. Or, from a terminal:
  ```sh
  curl -H "Authorization: Bearer $ADMIN_TOKEN" "https://<your domain>/v1/admin/feedback?format=text"
  ```
  Leave out `?format=text` for JSON. The newest 5,000 messages are kept, and they are in the backups like everything else.
- **Backups.** The server keeps the last 14 days of `backups/state-YYYY-MM-DD.json` inside the `dgdata` volume. If `state.json` is ever unreadable at start, it is set aside and the newest good backup is loaded. To also keep a copy off the machine, run this from cron once a week:
  ```sh
  docker run --rm -v dg_dgdata:/data -v "$PWD":/out alpine tar czf /out/driftguard-$(date +%F).tgz -C /data .
  ```
  The volume is named after the folder `compose.yaml` is in (`dg_` here); `docker volume ls` shows it.
- **Updating:** copy the new source over the old one, then:
  ```sh
  docker compose up -d --build
  ```
  The state stays in the volume. Run `docker compose pull caddy && docker compose up -d` now and then for Caddy updates.
- **Going back to an earlier state:**
  ```sh
  docker compose stop driftguard
  docker run --rm -v dg_dgdata:/data alpine cp /data/backups/state-2026-11-05.json /data/state.json
  docker compose start driftguard
  ```
- **Starting over:**
  ```sh
  docker compose down
  docker volume rm dg_dgdata
  docker compose up -d
  ```
  Deleting only `state.json` is not enough, because the server restores the newest backup when the state file is missing.

## Settings (`.env`)

| Setting | Default | What it does |
|---|---|---|
| `DG_DOMAIN` | (required) | The server's public name; Caddy gets its certificate. |
| `ADMIN_TOKEN` | empty, which turns admin off | Enables `POST /v1/admin/close` (close a round now) and `GET /v1/admin/feedback` (read feedback). It must be at least 24 characters. Failed attempts are limited per address. |
| `REPORTS_PER_DAY` | 10 | Reports accepted per network address per day. IPv6 is counted per /64. Raise it if many users share one address (universities, offices, carrier-grade NAT); lower it if you see abuse. |
| `PER_ROUND_PER_ADDRESS` | 2 | No single address gets more than this many reports into one round, so one person cannot fill a round on their own. |
| `CONTACT_EMAIL` | empty | An email address shown as a contact in the public page's privacy policy. Empty: it points only to the extension's feedback box. |
| `STORE_URL` | empty | The extension's store page (https). The goodbye page then offers "Add 10x Blocker again". |

The other knobs (round size, timeouts, connection limits) are listed at the top of `server/server.js`.

## What has been tested

Each of these was tested in Docker (`compose.yaml` with `DG_DOMAIN=localhost`) and in `test/unit/server-robust.test.js`:
- **A malformed request** (`GET //[`) gets a 400 and the server keeps running. Before 1.1's hardening, this one request crashed it.
- **Oversized bodies** get a 413 at Caddy and at the server.
- **A connection that never finishes its headers** is closed after 10 seconds.
- **Forged `X-Forwarded-For` entries** (on the left) are ignored, so rotating them does not get around the limits.
- **A website posting reports** through its visitors' browsers gets refused: the server only answers an extension's origin.
- **`kill -9` of the server process:** the container restarted by itself with every saved report intact. The server saves within 2 seconds of each report, so at most the last 2 seconds can be lost. In the unit test, `kill -9` at random moments under load never left an unreadable state file.
- **`docker compose stop`** saved the last reports and exited with code 0 in under a second.
- **Restarting the Docker daemon** (as in a reboot) brought both containers back by themselves.
- **A corrupt `state.json`** was set aside, and the state was restored from the daily backup.
- **Load:** about 2,000 bundle requests a second over HTTPS on 2 CPUs, 0 failures, 72 ms at the 99th percentile. Memory was 20 MB for the server and 31 MB for Caddy.

## Limits

- **One server, one machine.** If the VPS dies, the backups in the volume die with it. Keep the weekly copy off the machine.
- **Rate limits per address are the only defence against one person sending many fake reports.** The trimmed mean, the per-round cap and the canary pages limit the damage. If the network grows and attracts abuse, the next step is a proof-of-work stamp on reports.
