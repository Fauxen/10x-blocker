# 10x Blocker: handoff for any AI

**State as of 25 Dec 2026.** Extension 1.3.0 is live on the Chrome Web Store; Extension 1.5.2 (`manifest.json` / `package.json` 1.5.2) is packaged locally (`10x-blocker-chrome-v1.5.2.zip`) with all post-13 Nov upgrades, the 1 Dec 2026 architectural audit fixes, v1.5.1 MV3 service-worker fixes, and v1.5.2 dual-use tab isolation fixes, ready to upload. Learning server 1.2.0 is live (`driftguard-server.zip` rebuilt locally on 1 Dec 2026 with schema 4, 7-day partial-round window, report-proportional decay, and a 30-showing variant-breeding floor, ready to upload). Everything below was checked against the code, the live server or a test run unless it says otherwise.

You are picking up a project that one person has built with an AI over many sessions. This file gets you to where the last session was: what the product is, what the person wants, what is done, what is decided, and how to work here without breaking things.

**Read in this order:**
1. This file (the overview and the current state).
2. `CLAUDE.md`, next to this file. It is the rulebook and the decision log: every standing rule, every decision with its reason, the payments research, and the product rules that must not regress. It is kept current and is more detailed than this file.
3. `dg/README.md` for behaviour and evidence, `dg/DEPLOY.md` for the server, `dg/STORE.md` for the store listing text.
4. The code. When sources disagree, the code wins, then `CLAUDE.md`, then this file, then the README.

---

## 1. What it is, in one paragraph

10x Blocker (formerly DriftGuard; code and file names still say `dg` and `driftguard`, and that is fine) is a Chrome and Edge extension (Manifest V3) that notices when a page has turned into an endless feed and you are scrolling on autopilot, and nudges you out. It judges the **shape of the page and your behaviour**, not a list of sites, so it works on sites nobody listed. It never interrupts a chat or someone typing. The nudges escalate, and every way to buy more time costs time. It learns on each device from every tap and nudge result, and, if the person agrees, a little across everyone through a small learning server that never sees what anyone browses. It also blurs adult pictures and forces SafeSearch. It is free, has no accounts and no ads, and is made by three students. A "Support ♥" link (Gumroad card checkout, or a Raast bank QR for Pakistan) and a "Tell a friend" page are how it is meant to sustain and spread itself.

---

## 2. The person and how to work with them

- **Who:** an AI student in Lahore, Pakistan, one of the three students behind it. Not a sysadmin. Give exact commands, one step at a time. Windows 11, PowerShell 5.1.
- **How to talk:** direct and short, no fluff, plain words, no internal names in what you tell them (say "the closed-site screen", not `fx.noAccess`). They write casually; answer plainly.
- **Verify before claiming.** Their words: "check urself for BS". Say what you ran and what you did not. Never say something works because it should.
- **Use Claude Opus 5.5 (Medium) (`claude-opus-5-5-medium`) proactively, in 1-turn pre-packaged briefs.** It is the stronger model here: use it on your own initiative to judge product/UX decisions, review diffs, and hunt for edge cases without waiting to be told how — **but pre-package the relevant diffs and context in the brief** so Opus answers in 1–2 turns instead of making 20 `read_file` tool calls (which re-bills the growing context on every call).
- **Don't burn their time on tests.** "STOP RUNNING UNNECESSARY FULL PROJECT CHECKS": run `node --test test/unit/core.test.js` (0.5 s) for logic changes, and at most the single `--only "<section>"` in `audit.js` that a UI change directly touched. Never run `run.js`, `visual.js`, or multi-section/full `audit.js` unless explicitly asked or right before shipping.
- **Refinement, not rebuilds.** They want a product that ships now and learns by itself, not a research project.

**Hard rules (never break these):**
- No credentials in code, docs or chat. Never ask for the server's admin token or SSH passphrase; they type those themselves.
- Their own browsing data (tester exports, and past session transcripts that quote it) is sensitive. Never quote individual hostnames from it or save them anywhere. Aggregate numbers only.
- Their name, email and bank details stay private. The real IBAN exists in exactly one place, the QR picture `dg/extension/pay/raast-qr.svg`. Never write it anywhere else, and never save the bank's original QR screenshot into the project.
- Ask before anything outward-facing: uploading to the server, pushing to GitHub, publishing, creating accounts. They said "upload" or "push" for one action; that doesn't carry over to the next.
- Never invent citations. Link only pages you actually read.
- Before recommending an outside service, check what forums say as well as its docs (section 11 has how).

**What they have pushed back on, so you don't repeat it:**
- Calling payments "donations", in copy, in searches or in questions to other AIs. It is support or a payment.
- Leading with legal or regulatory caveats. "A few dollars probably won't get the CIA on my ass." If a rule truly blocks something, say so in one line.
- Bank details to copy. "Who the hell copies my IBAN or account number?" An IBAN copy button was built and removed. Scanning a QR is fine.
- Too lenient. "How lenient are we gonna get?" Every new way out must cost time. No "Off until tomorrow", no calendar check-ins.
- Too hardcore. On the lock: "ColdTurkey is already quite hardcore. We don't need to seal up all its weaknesses." Match Cold Turkey's strength, not beyond it.
- Sending people straight to another website. "Support" opens a page inside the extension first.
- Learning that takes too long. "It does anything after 100 reports? That's too long. Imagine 5 people using it for 5 days." The answer, honestly: see section 5.

---

## 3. The vision

In their words:
- "the best habits learning blocker ever, with minimal testing", using "human psychology" and nudging, "to keep learning over some central server", "with minimal privacy" intrusion, "to make the internet a less ... distracting place".
- "i am sick and tired of finding ways to distract myself, or dealing with blockers that i have to turn off for legitimate use cases, or have literally better UI for bypassing rather than blocking."
- "a living breathing organism", against "the corporists". "The way to beat corporations is for it to be self-learning."
- "it needs to actually help people, especially those depressed ones that really like to turn off all blocks. and it needs to be effortless. any unnecessary setups, and you'll have people quitting it (like having to deal with wrong blocks, or no blocks, or blocked while chatting)."
- "any simple mechanism to keep giving infinite time is embarassing." "people shouldn't be losing momentum on their work by constant cheap workarounds that can stack up with time lost throughout the day."

**The five principles every change is judged by:**
1. **Effortless.** No setup, no accounts, one tap. Nothing adds a step before it helps.
2. **Complying is easier than bypassing.** The healthy button ("Back to …", "Close this tab") is the biggest and never waits. Every way to buy time costs time and comes out of one daily allowance.
3. **Never in the way of real use.** Chats, typing and work tools are never nudged.
4. **Private by construction.** The guarantees hold even if the server is hostile. Every report is scrambled on the device first, and has no account, device id, web addresses or browsing history. The daily report can't be opted out (the user's decision, 11 Nov 2026).
5. **Kind to someone on a bad day.** No guilt, no shaming copy, and a small way out always exists (two quick pauses a day). Being annoyed should end in it easing off, not in it being removed.

**A quick test before you build anything:** Does it add a step before it helps? Does it create a cheap way to get more time? Could it fire during a chat or while typing? Does anything about the person leave the browser? Would it feel like nagging or guilt to someone having a bad day? If any answer is yes, rethink it.

---

## 4. Where we stand (25 Dec 2026)

| Part | State |
|---|---|
| **Extension 1.3.0 (live) → 1.5.2 (packaged)** | v1.3.0 (`10x-blocker-chrome-v1.3.0.zip`, built 13 Nov 2026) is live on the Chrome Web Store (`dhhccdcaifajnnaicnkcaodndeeliiko`). `10x-blocker-chrome-v1.5.2.zip` packages all post-13 Nov features refined to the 1.2.0 self-learning standard (reviewed in 1 turn by Claude Opus 5.5) plus the v1.5.1 MV3 service-worker fixes and v1.5.2 dual-use tab isolation fixes: **4 AM local day rollover & overnight continuity** (`DAY_START_HOUR = 4`, DST-safe `shiftKey`, clock-backward guard, one-time 1 AM upgrade migration, and rolling 12-hour closure/pause escalation across 4 AM); **one shared currency** (`"Keep going"` + daily free time — parallel work passes, false-alarm bypass lists, NSFW reveal side counters, and the 13-site URL regex table removed; domain aliases `twitter.com ↔ x.com` and `threads.com ↔ threads.net` canonicalized); **self-learning picture shield & YouTube playlist continuity** (dropped `og:restrictions:age="18+"`, host-anchored CAPTCHA/payment/OAuth iframe exemptions, `.nsfw` media-only targeting + 1.5s hold spending `"Keep going"`, `EDU_NEG` query disambiguation, and 2-day local `"That's wrong"` learning for soft `rating="adult"` tags without ever lifting `RTA-5042`, adult hosts, `blurList`, or adult searches); **work sites & dual-use tab isolation without loopholes** (`workSites` max 5, cooling-off to add, blocked/streaming/adult sites refused, site-agnostic `feedRootUrl` for `/` and `/shorts\|/reels\|/foryou\|/explore\|/home\|/popular\|/all`, curated YouTube `list=PL...` continuity, per-tab 60s window & `lastDrift` isolation so closing Shorts/feeds and returning to a lecture or thread in another tab on the same site never triggers a false relapse while reopening feeds still relapses, and open L1 nudges never overwriting `"Back to …"`); **clean on-page & extension UI** (Top-Layer `popover="manual"` bottom-right dock + fullscreen/PiP exit, 60s continuous unmuted L1 video tune-out, 3-choice arrival bar, no duplicate `"Got it"` on `intent` nudges, `"No more 'Keep going' this hour, back at HH:MM"` replacing disabled buttons/boxes, tucked `"Pictures blurred"` pill, sticky Save bar in Settings, single Start button in Setup, non-destructive Windows Lock `Unlock` + `1 day` option, and Popup header `Lock` + `Settings` buttons). |
| **Learning server** | Live at `https://fauxen852.duckdns.org` (Oracle Cloud free tier, Docker and Caddy, image 1.2.0 uploaded 11 Nov 2026). `driftguard-server.zip` rebuilt on 1 Dec 2026 with report schema 4, `maxRoundHours: 168` (7 days so 1–2 daily testers pool into meaningful rounds instead of closing 1-report rounds every 24h), report-proportional decay (`decay^(reports / minReports)`), and `minParentShowings: 30` so catalog evolution never breeds variants on noise. UptimeRobot watches `/health`. |
| **Payments** | Gumroad product "Support 10x Blocker" is live, at `rizwanster651.gumroad.com/l/support`: pay what you want from $3, with a two-page guide PDF delivered to buyers. Inside the extension: the Support page with "International" (Gumroad) and "From PK" (Raast QR from the user's Meezan account, plus card as a fallback, and `"I’ve sent it": get the guide (PDF)`). Nobody has scanned the QR with a real phone yet, and whether Pakistani cards go through on Gumroad is untested. |
| **Tell a friend** | Built. `SHARE_URL` points to `https://chromewebstore.google.com/detail/dhhccdcaifajnnaicnkcaodndeeliiko` (Edge store installs still share the Edge Add-ons URL via `DG.Share.link`); clean right-hand button at the bottom of Settings and left footer link in the popup. |
| **Lock it on** | Built (Windows, opt-in: `1 day (try it)`, `1 week`, `1 month`, plus non-destructive `Unlock` that keeps 10x Blocker & data). Quick padlock button in the Popup header (`Lock` / green `Locked`). The user ran the trial registry files in both Chrome and Edge on 10 Nov 2026: "worked flawlessly". Now that the Chrome Web Store listing is live, full lock can be tested on a store copy. |
| **Code** | Private GitHub repo `Fauxen/10x-blocker`, branch `main`. |
| **Tests** | Run 25 Dec 2026 on v1.5.2: full unit suite `78/78` (core `59/59`, server `11/11`, server-robust `8/8`), full JS syntax check across `dg/extension/` and `dg/server/`, and `background.js` dual-use end-to-end harness (`5/5`). Last full Chromium Playwright run (1 Dec 2026, v1.5.0 — no UI changes in v1.5.2): `run.js` `46/46`, `audit.js --no-web` `409/409` (`0` failed), `visual.js` nasty-data contact sheets (`0` offscreen/overflow issues), and 200-user 30-day simulator (`80.3%` personal detection, `1.76 → 1.23` false nudges/day). |

**Next, in order:**
1. **Upload `driftguard-server.zip` to the Oracle server** (extension and server ship together so the live server accepts schema 4 reports and uses the 7-day round window, proportional decay, and 30-showing variant floor).
2. **Upload `10x-blocker-chrome-v1.5.2.zip`** to the Chrome Web Store Developer Dashboard (plus updated `screen-1-nudge.png` & `screen-2-popup.png` in `dg/brand/cws/`, clearing the `duckdns` Official URL, and the one-line `Single purpose` update in `dg/STORE.md`). Turn on **Account → Notification preferences** in CWS so review emails arrive.
3. **Watch once real people use it:** reports arriving on `/v1/stats`, the per-address rate limit (carrier NAT is common in Pakistan; raise `REPORTS_PER_DAY` if people share an address), and the first Gumroad payout ($100 minimum).
4. **Later ideas, not started:** proof-of-work stamps on reports (against fake reports), moving the on-page UI into an extension frame (stronger isolation from the page), a Firefox port, and a domain they own instead of DuckDNS (about $10 a year).

**Open questions that are the user's to decide, not yours:**
- Pakistani tax on support payments, and whether taking payments makes them a "trader" in Chrome's EU declaration. Both are unsettled; `CLAUDE.md` has what is known.

---

## 5. How it works

### The loop
1. **Measure.** Every 5 seconds each visible tab reports the page's shape: items in view, the share of pictures or video, the share of text, items seen per second, plus activity counts. `content.js` measures exactly as the v0.4.3 tester build did, so the model and the old recordings stay valid. Don't change those definitions.
2. **Score.** The background scores it: the shared starting model, plus the person's own layer, plus the site's leaning, plus what they said the visit was for.
3. **Meter.** One meter fills while the page looks like a feed and the person is active. It drains at half speed during purposeful use and holds while idle. Chats and typing never fill it.
4. **Nudge.** At the limit (5 minutes by default), the response map (`policy.js`) turns the situation into constraints, the chooser (`bandit.js`) picks a nudge, and `content.js` shows it.
5. **Outcome.** What the person does next is classified into one of 10 responses (left, settled, left later, made it a break, came straight back, moved to another feed, kept going, tuned it out, pushed back, said it was wrong). Each gives a reward that updates the chooser and the learner.
6. **Report.** At most once a day, if sharing is on, a scrambled report goes to the server.
7. **Learn and publish.** The server pools reports into rounds, carefully steps the shared model, site leanings and nudge catalog, and devices fetch the result every 6 hours.

### Where the learning happens (the honest answer)
The user asked: "are you even confident the extension will learn automatically… or will I be using you to decipher everything?"

- **Each copy learns on its own device, automatically, from day one.** It learns from every answer and nudge result: its own correction to the detector, how much each site leans towards being a feed, time of day, video category, and which nudge works in which situation. Nobody has to read anything for this to happen.
- **The shared server model is a slow, cautious extra,** mainly for new users. Every report is scrambled on purpose (noise twice the size of the largest real update), so the server only moves the shared model when many reports together show a clear signal.
- **Simulation (invented people, a world where the starting model is wrong in places):**
  - 5 people for 30 days: their own copies detected feeds correctly 89% of the time, against 60% for the shared starting model alone, and the chosen nudges worked 61% of the time, against 47% when picked at random.
  - 5 or 25 people for a month never moved the shared model. 100 people for 30 days moved it 3 to 4 times. Halving the noise let 25 people move it once.
- **The first server check was lowered from 100 to 20 updates** on 10 Nov 2026. It made no difference at 1,000 people, with or without 5% attackers, and 30 days of pure noise still gave 0 steps. The noise is the real limit, and it is a privacy choice (see "Open questions").
- Simulation is not proof: the people in it are invented.

### Real-data evidence
One tester, the user, over 11 days (16 to 28 Oct 2026) on the v0.4.3 build. The detector scores AUC 0.87 on the 829 windows the person labelled through later answers and it was not fitted on. The 0.90 figure includes the calibration windows, so 0.87 is the fair number. Refitted models did worse (0.79), so the original detector ships.

### Key numbers (read from the code on 11 Nov 2026)
- **Detector** (`model.js`, `SEED`): features `itemsInView, mediaShare, textShare, itemsSeen`. Mean [2.8646, 0.2972, 0.1903, 0.7159], spread [2.4506, 0.3585, 0.1690, 0.7026], weights [1.4800, 1.8533, −0.2981, 0.6130], intercept 0.9578. A score of 0.5 or more means feed-like. 9 canary pages guard against bad updates.
- **Sites** (`sites.js`): a public list of 149 sites, day-one leanings for 178 (`DAY_ONE`), 43 known feeds (`FEEDY`), plus patterns for course sites, university domains and documentation.
- **Personal learner caps** (`learner.js`): w 3, b 3, site 2, site after one tap 5, hour 1, video category 1.5.
- **Nudge chooser** (`bandit.js`): 5 genes (kind, tone, delay, main button, after-effect), 405 combinations. The map's starting belief is worth 4 nudges, the network's is capped at 8, and 15% of picks are random (only those are reported).
- **Privacy** (`privacy.js`): report schema 4. Model update clipped to length 1 with noise SD 0.5 (ε 24.38 at δ 1e-5), plus plain counts of nudges and false alarms that name no site; the site is randomised (ε ≈ 1.79); each event bit is flipped with probability 0.25 (ε ≈ 1.10). No update is sent below 5 answers. The noise is drawn once per day's report, and retries are byte-identical, so repeating a report doesn't average the noise away.
- **Server** (`server/core.js`, `DEFAULTS`): a round closes at 10 reports or after 7 days (168 hours). Partial rounds scale decay proportionally (`decay^(reports / minReports)`), and catalog evolution requires at least 30 parent showings (`minParentShowings: 30`) before breeding children so low traffic cannot drift on noise. A model step is first considered at 20 updates, and needs the batch to beat pure noise (chi-square 25.74, p = 0.0001). Batches without signal double, up to 6,400, then are dropped. 20% trimmed mean, step length at most 0.4, refused if any canary fails. The catalog evolves every 3 rounds and keeps 10 to 20 variants. Site leanings need about 30 estimated visits, are capped at 0.8, and old evidence fades 3% per full round. Rate limit: 10 reports per address per day, 2 per round.

### The rules people feel (full list in `CLAUDE.md`, "Product rules that must not regress")
- **Defaults:** limit 5 minutes. Daily feed budget 30 minutes. "Keep going" gives 5 minutes, 2 per hour. Countdowns 10, 20, 40 and 60 seconds. Cooling-off 10 minutes. Two quick pauses a day, up to 15 minutes.
- **The ladder:** level 1 is a corner card. Level 2 dims the page, pauses scrolling and video, and puts a countdown on "Keep going". Level 3 needs the typed sentence "I choose to keep scrolling".
- **Tuning out** (ignoring a nudge, then scrolling on) spends a "Keep going". The next nudge is a different kind, with no free dismiss.
- **Rests:** a site you keep returning to, or keep tuning out on, closes for 10, 20, then 30 minutes (growing across a rolling 12-hour window, including across 4 AM). It never reopens by itself.
- **One daily allowance of free time:** every minute handed out outside the rules (keep going, breaks, pauses, the quiet after "That's wrong", showing blurred pictures or revealing marked NSFW items, opening a closed site early) comes out of the daily allowance. Once it's used up, the ways out shrink until 4 AM (local day rollover).
- **Loosening waits, tightening is instant.** In the heat of the moment, a loosening waits at least an hour.
- **Easing off:** pushing back twice in a day makes nudges gentler until 4 AM (at most 2 days a week). Closures still happen.
- **Private windows** are covered from memory only. Nothing there is learned from or reported, and they don't start a fresh ladder.

---

## 6. Map of the code (`dg/`)

```
extension/                 MV3, no build step. Load this folder unpacked to try it.
  background.js            service worker: state, scoring, the meter, nudges, rests, private windows,
                           site-access check, the rare "Is it helping?" ask, reports and bundle fetch
  content.js               measures pages (v0.4.3 definitions, do not change) and draws all on-page UI;
                           its nudge CSS is at the end
  keyguard.js, shield.js   run at page start: keyguard keeps keys typed into 10x Blocker's own boxes away from
                           the page; shield is the picture shield and forced SafeSearch
  popup / options / onboarding / transparency / map / support / feedback / noaccess / share  (.html + .js)
  tip.js                   decides which payment options are really set up
  config.js                DEFAULT_SERVER, TIP_URL, TIP_PK_URL, TIP_PK_QR, TIP_PK_NAME, SHARE_URL
  pay/                     the Raast QR picture and the guide PDF (must equal brand/gumroad's copy)
  styles.css               the dark violet theme
  src/core/                pure logic, shared by the extension, server, simulator and tests:
    model     detector, canaries, reasons     learner   the personal layer
    meter     the meter, ladder, rests         policy    the response map (contexts, responses, rules)
    bandit    the nudge chooser                nudges    nudge genes, starter catalog, copy
    commit    settings with cooling-off        privacy   report building and scrambling
    sites     site list and leanings           migrate   imports the v0.4 tester data
    util      helpers                          lockfile  the Windows lock .reg files
    share     the Tell-a-friend links
server/                    zero-dependency Node: server.js (HTTP, saving, limits), core.js (rounds, steps,
                           priors, catalog), net.js (client address), pages.js (public pages), brand.js
sim/                       replay.js (real recordings through real code), simulate.js (invented people)
test/unit/                 node --test;  test/e2e/  run.js, audit.js, lock.js, visual.js (Playwright)
tools/                     server-zip.ps1, raast-qr.js, lock-trial-files.js, map-export.js, logo.js,
                           check_detector.py
brand/                     logo; brand/gumroad/ covers, thumbnail, guide.html and the guide PDF, render.js
map/                       the response map as an Obsidian vault and a web page
compose.yaml Dockerfile deploy/Caddyfile .env.example    the server deployment
README.md DEPLOY.md STORE.md
```

At the project root: `CLAUDE.md` (rulebook), this file, `AGENTS.md` (points other AI tools here), and `driftguard-server.zip`, which is the upload for the server and is not in git.

---

## 7. Running, testing, deploying

**Node isn't always on PATH.** In PowerShell, run this first:
```powershell
$env:Path = "$env:ProgramFiles\nodejs;$env:ProgramFiles\Git\cmd;$env:ProgramFiles\GitHub CLI;$env:Path"
```

**Tests, run from `dg/`:**
```powershell
npm test                     # 66/67 on Windows; "docker stop saves the state" always fails here (a Windows quirk)
docker run --rm -v "${PWD}:/app:ro" -w /app node:22-alpine node --test test/unit/server.test.js        # 10/10
docker run --rm --ipc=host -v "${PWD}:/app:ro" -w /app mcr.microsoft.com/playwright:v1.65.0-noble node test/e2e/run.js   # 46 checks
docker run --rm --ipc=host -e AUDIT_OUT=/out -v "${PWD}:/app:ro" -v "<out dir>:/out" -w /app mcr.microsoft.com/playwright:v1.65.0-noble node test/e2e/audit.js --no-web   # 403 checks
```
- **Run only what you changed:** add `--only "support ask,support link"` to the audit (section names as its summary prints them). "popup" needs "settings" before it: `--only "settings,popup"`.
- The lock in real Chromium: `node test/e2e/lock.js` in the same Playwright image (4 checks).
- After editing any JS, run `node --check <file>`. A `//` comment once swallowed call arguments.
- Extensions under Playwright need `launchPersistentContext` with `channel: 'chromium'`.
- `npm run visual` photographs every screen with nasty data (long titles, emoji, Urdu, tiny windows, 200% zoom). Every screen must survive that.

**Server upload** (the user approves each time):
1. Build the zip from `dg/`: `powershell -ExecutionPolicy Bypass -File tools\server-zip.ps1` (22 entries).
2. Copy it and restart. The commands are in `CLAUDE.md`, under "Server (live)". **The SSH key has a passphrase,** so an AI's own shell can't log in. Run the commands in the user's own terminal and have them type the passphrase twice, straight away: the server drops a login that waits about 2 minutes. If that happens, the restart just rebuilds the old zip: every build step says `CACHED` and the container says "Running", not "Recreated".
3. Check: the public page contains `#16151b`, `/health` shows a fresh uptime, and `/v1/stats` still shows the old report count.
- `.env` on the server holds the domain and the admin token. Never ask for the token.

**Git:** commits use the GitHub no-reply address, never the user's own. Write commit messages to a file and use `git commit -F <file>`: PowerShell 5.1 here-strings don't pipe into git. Push only when the user asks. **If the repo is ever made public, take `CLAUDE.md` and this file out first, history included.** They hold the server's address, SSH user and private notes.

---

## 8. Decisions already made (don't reopen unless the user asks)

- **Name and look:** 10x Blocker, a steel gear with "10x" in the hub, then BLOCKER. One dark violet theme: near-black cards (`#16151b` on `#0d0c12`), and violet only for things that mean something. The server's pages use the same colours.
- **No AI picture classifier, but no porn from the start:** rating tags, adult site names, posts marked NSFW, the person's own list, forced SafeSearch on Google, Bing and DuckDuckGo, and blurred results for plainly adult searches. Yahoo and Yandex aren't covered.
- **Closed sites never reopen by themselves.**
- **"Delete all data" stays instant** (a privacy right), but keeps what was committed to.
- **The two quick pauses a day stay instant.** A small way out keeps the drastic ones (disabling, removing) unattractive.
- **The server address stays out of the build** until the user says ship.
- **Payments:** Gumroad for cards, and a Raast QR for Pakistan. No PayPal (not available to Pakistani sellers), no local merchant gateway (needs a tax registration and business papers, which the user won't do), no Wise or Payoneer (strangers can't pay by card), no copyable bank details. Every option and its evidence is in `CLAUDE.md`, "Payments".
- **Where support appears:** the popup footer, one line on the "All set" screen once, the bottom of Settings, and the rare "Is it helping?" card after a real win. That card shows after 3 days of use and 10 times leaving a feed, at least 30 days apart, at most 3 times ever, and stops for good once the person says they have supported. **Never** on a nudge, a closed site, the goodbye page or in a private window. No paid perks, ever: time you can buy would be another way round the rules.
- **Lock it on:** at Cold Turkey's level and no further. A changed system clock beats it, by design.
- **Not doing:** "Off until tomorrow", calendar check-ins, reminders, counters, guilt.

---

## 9. Honest limits (keep saying these)

- It's friction, not enforcement. Anyone can remove an extension, and pages can tell it's there.
- Desktop Chrome and Edge only. No phones, no native apps, no PDFs.
- The real-data evidence is one person over 11 days. The simulations use invented people.
- The shared model needs many people before it moves (section 5). Each person's own copy is what improves quickly.
- Not exercised by the tests: a real private window, the 30-day timings in real time, the "Give access back" button's native Chrome prompt, a real phone scanning the QR, and the store install of the lock.
- Clock changes, and already-open tabs needing a reload after an update, are known gaps.

---

## 10. Known stale docs (fix when you're next in there)

- The README's "What is new in 1.1" section holds several 1.2 features (site access, Lock it on, the "That's wrong" window). They belong under 1.2.
- The README says `map/10x Blocker map/`, but `tools/map-export.js` still writes `map/DriftGuard map/`.
- DEPLOY.md names `driftguard-v1.1.1-source.zip`.

---

## 11. Lessons learned about the tools

- **Reddit can't be read from here,** by search, fetch or the built-in browser, and the user doesn't want it routed around (no archives, no logging in for them). What works: Google's forums view (`&udm=18`) in a browser to find threads, and Google's AI Mode or the user's Gemini account (a Temporary chat) for what a thread said, treated as leads and not fact. Hacker News, Lemmy, dev.to, GitHub and Discourse forums can be read directly. The user can paste a thread. Never solve a CAPTCHA. Say which kind of source each claim came from. A Claude Code skill holds the full routine (`~/.claude/skills/forum-search/SKILL.md`, outside this folder).
- **Primary sources beat forums.** Gumroad's own code is public (`antiwork/gumroad`) and showed real Pakistani payout numbers.
- The Chrome Web Store doesn't load in an automated browser pane. Gumroad's help pages need a real browser (they render with script).
- Anything that needs a browser or Linux runs in Docker containers (the commands in section 7), so the laptop needs only Node, Git and Docker.

---

## 12. Where else to look

**In this folder:** `CLAUDE.md`, `dg/README.md` ("Privacy: exactly what can leave the browser", "Why these nudges", "Does it work?", "Sources"), `dg/DEPLOY.md`, `dg/STORE.md`, `dg/brand/gumroad/` (the store page images and the guide), `dg/map/` (the response map), and `dg/sim/results.png`.

**Outside this folder, on the user's laptop only** (a cloud AI given just the repo won't have these):
- `~/Downloads/HANDOFF.md`: the 1.1.1 handoff from 6 Nov 2026, with full specs. Still accurate unless `CLAUDE.md` or the code says otherwise (for example, the server's first check is now 20, not 100).
- `~/.claude/projects/`, in the folder named after this project's path: past session transcripts and a small memory folder. The transcripts quote tester data, so apply the hostname rule.
- The tester exports (`windows_5.json`, `feedback_3.json`). They're needed only to re-run the replay or the detector check, and they hold the user's browsing history, so ask before using them.

**Not this project:** `CLAUDE.md` also mentions an ECG paper for a professor. It is separate, and it waits on the user.

---

## 13. Keeping this current

When the state changes (something ships, the server is updated, a decision is made), update section 4 here and the matching part of `CLAUDE.md`, with the date. Keep the same voice: short, plain, and only claims the code or a test backs.
