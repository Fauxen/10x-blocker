# 10x Blocker — Project & Growth Handoff (Dec 10, 2026)

Read these repo files first before changing code or strategy:
1. `HANDOFF.md` — product vision, 5 principles, and architecture
2. `CLAUDE.md` & `dg/README.md` — standing product rules, research numbers, and tester-log findings
3. `AGENTS.md` — non-negotiable engineering, privacy, testing, and token-efficiency rules
4. `.agents/skills/growth-manager/SKILL.md` — marketing, voice, and release runbook

---

## 1. What We Are Building (Product & Vision)
**10x Blocker** is a free Chrome/Edge MV3 extension built by 3 CS/AI students in Lahore that stops doomscrolling **without blocking entire websites**.
- **Core idea:** Instead of domain-level blocking (which people disable 20 minutes later when they need a YouTube lecture, a Reddit thread, or DMs), 10x Blocker runs a lightweight on-device classifier (`0.87` out-of-sample AUC across ~19,451 real browsing windows, zero URLs/history ever leaving the browser) that reads page layout + scroll behavior locally.
- **How it behaves:**
  - Lectures, docs, search arrivals, specific forum threads, and chats (both dedicated chat URLs and in-page Shadow-DOM chat drawers) stay untouched.
  - Sustained endless feed scrolling (Shorts, Reels, home feeds) triggers a gentle nudge first with a 1-click **"Back to [work tab]"** exit, then dims/blurs the feed if you keep scrolling, using one shared daily currency (`"Keep going"` + daily free time rolling over at 4 AM).
- **5 Non-Negotiable Principles:**
  1. Effortless from tap 1 (invisible until behavior proves drift)
  2. Complying easier than bypassing (no bureaucratic nagging, no easy escape hatches)
  3. Never in the way of real use (chats, lectures, search/deep links, typing stay clean)
  4. Private by construction (aggregate differential-privacy stats only; never collect hostnames or browsing history)
  5. Kind on a bad day (warm, non-guilt copy — never say `"donations"`, never say `"looser"`)

---

## 2. Current Technical & Release State
- **Workspace:** `c:\Users\Amina Rizwan\Downloads\driftguard-v1.1.1-source`
- **GitHub:** `https://github.com/Fauxen/10x-blocker.git` — branch `main` is synced at commit `73a8785`.
- **Chrome Web Store:** `https://chromewebstore.google.com/detail/10x-blocker/dhhccdcaifajnnaicnkcaodndeeliiko` (Publisher: `Fauxen Tech`).
  - **Live on CWS:** `v1.4.0`
  - **Built locally & ready to submit (not uploaded yet):** `10x-blocker-chrome-v1.5.0.zip` (`46` entries, `0` backslashes). Wait for user approval before submitting to CWS (review locks the listing for 24–48h).
- **Learning Server:** `https://fauxen852.duckdns.org` (Oracle Cloud, running Server `1.5.0`, `schema 4`).
  - Local server bundle: `driftguard-server.zip` (`22` entries, `0` backslashes, excludes `server/data/`). Note: `73a8785` tracked empty `dg/server/data/state.json` in git — never let that overwrite live server data.
- **What's new in `v1.5.0` (commits `ea17984` + `73a8785`):**
  - **Pre-engagement feed gate:** Opening a feed homepage without scrolling (`< 140px`, no video, `< 3` navs) no longer triggers *"What's this visit for?"* or fills the drift meter.
  - **Shadow-DOM chat detection:** Pierces Reddit's nested open Shadow-DOM Matrix chat (`<rs-app>`) + treats `reddit.com/notifications` and `/messages` as chat; removed passive `mousemove` 45s immunity while keeping click/type/scroll/no-video-hover chat protection.
  - **Silent Search/Link arrival prediction:** Opening a thread/article from search or link-click skips interrogation.
  - **YouTube Education fix:** Fixed nested-brace `extractYtCat` and widened microformat slice to `16,000` chars so long lecture descriptions still detect `"Education"`.
  - **Nudge/bypass hardening:** `freeOut` disables free `"Got it"`; close-and-reopen within 2m re-attaches active dimmed L2/L3 nudges; popup breaks disabled while L2/L3 nudge is active; leisure categories take 3 separate days to disarm; parallel nudge timers; Incognito `shieldOff` guard; honest `spent` toasts; Windows lock hardening.
- **Verification baseline:** `node --test dg/test/unit/core.test.js` passes **58/58** (`~1.4s`). Keep test runs lean (`node --check` + `core.test.js` + targeted `audit.js --only "<section>"`) instead of running full E2E suites on small edits.

---

## 3. Marketing Strategy & Current Traction
- **Goal:** Get 10x Blocker off the ground organically ($0 ad spend) by reaching desktop Chrome/Edge users who actually suffer from the *"opened YouTube for 1 lecture, lost 45 mins to Shorts"* loop.
- **Active Accounts (authenticated in the shared Antigravity browser session):**
  - **Reddit:** `u/Any_Boysenberry_2719`
  - **YouTube:** `@faz852-c2e` (`UCu3nb267942gRQ-LuJylflg`)
- **Ready-to-Use Media Assets:**
  - `marketing/wanna-save-your-week.mp4` (`1.4 MB`) & `marketing/wanna-save-your-week.gif` (`5.8 MB`) — v4 desktop loop with standardized `"Stops endless feeds by nudging you"` caption style (approved by user & critic).
  - `dg/brand/logo.png` — clean brand logo PNG. **Important Reddit quirk:** Reddit image comments (e.g. `r/ClaudeAI`) only accept `PNG/JPG/WEBP` and reject `.gif` uploads. Never upload a frozen video frame as a fake GIF — use `dg/brand/logo.png` for static comment attachments, and use `.mp4`/`.gif` for full OP posts.
- **Live Placements So Far:**
  - **YouTube Short (+ pinned comment):** `https://www.youtube.com/shorts/tDoRkkIEo9A`
  - **Reddit OP Posts:**
    - `r/FASTNU` (`1yfaxzk`, GIF + link comment)
    - `r/PakStartups` (`1yfb474`)
    - `r/SideProject` (`1yf9b6n`)
    - `r/ClaudeAI` (`1yfapmz`, in showcase mod queue)
    - `r/PakistaniTwenties` (`1yedfls`)
    - `r/chrome_extensions` (`1yedq90`)
    - `r/browsers` (`1yfav27` — do NOT post to `r/browsers` again)
  - **Reddit Comments:** Active threads on `r/ClaudeAI` weekly showcase (`1yh25q2`), `r/ADHD_Programmers`, `r/youtube`, `r/digitalminimalism`, `r/ADHDerTips`, `r/GetStudying`, `r/studytips`.

---

## 4. Founder Voice, Context & Posting Rules (CRITICAL)
1. **Match the CONTEXT — never confuse a project showcase with a casual reply:**
   - **Project showcase megathreads** (like `r/ClaudeAI`'s *"Show us what you've created with Claude!"*) & launch posts: Actually explain what 10x Blocker is, the problem it solves, how it works, and the real technical/Claude substance (`~19k` windows, `0.87` AUC, on-device, MV3/Shadow DOM) in clean, readable short paragraphs. Never post a 2-line throwaway joke in a showcase thread.
   - **Normal conversational replies / peer thread comments:** Keep them **1–3 short lines (`15–45` words)**, **ONE thought per reply**, no feature-cramming, no parenthetical spec dumps.
2. **Founder voice:** Grounded, human, peer-to-peer CS student tone (`cuz`, `u`, natural openers like `Honestly`, `First off`, occasional end-only `✌️`). Vary hooks, titles, and formats across posts so nothing looks templated or bot-like.
   - **Never use:** em-dashes (`—`), `"no X, just Y"` AI phrasing, corporate SaaS pitch blocks, `"donations"`, `"looser"`.
3. **Where to post next (mainstream, high-traffic subs):**
   - **Study & Productivity:** `r/productivity`, `r/GetStudying`, `r/studytips`, `r/college`, `r/csMajors`, `r/EngineeringStudents`, `r/ADHD`
   - **AI & Builder:** `r/ChatGPT`, `r/ClaudeAI`, `r/SideProject`, `r/ArtificialIntelligence`
   - **Pakistani communities:** `r/pakistan`, `r/lahore`, `r/FASTNU`, `r/NUST`, `r/LUMS`, `r/PakStartups`, `r/PakistaniTwenties`
   - **Skip:** `r/browsers` (too niche), `r/nosurf` (bans tools), `r/developersPak`, `r/PakistaniTech`.
4. **Execution speed & caution balance:**
   - Do **not** waste turns writing essays about subreddit rules or agonizing over flairs — pick the first relevant flair immediately and post. A few removed posts are fine; momentum matters more.
   - Space OP posts by a few hours (don't burst 5 OP posts in 20 minutes or Reddit's spam filter trips). Prime posting window: **7:00–10:00 PM PKT**.
   - **Monitoring:** Check Reddit `/notifications` every ~3 hours to reply naturally to real humans, and check `/v1/stats` + `/admin` feedback daily. (Note: standalone OS scheduled jobs open a fresh unauthenticated browser window, so browser checks must run inside the active Antigravity session.)

---

## 5. Non-Negotiable Safety, Privacy & Token Rules
- **Never** put `ADMIN_TOKEN`, SSH passphrases, IBANs, or individual user hostnames into code, docs, git, or chat.
- **Protect token quota:** Keep mechanical work to `<= 3–4` turns; batch shell checks; use `Model: "flash"` for `browser` subagents; never load high-res PNGs into the main thread (delegate visual inspection to `marketing-critic` on `pro`).
- **Ask before outward-facing irreversible actions** like pushing to GitHub, deploying to the server, or submitting a new CWS package (unless the user explicitly says to upload/post without asking).