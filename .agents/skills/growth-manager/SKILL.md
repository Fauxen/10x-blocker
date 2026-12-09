---
name: growth-manager
description: End-to-end release, community growth, user-feedback triage, and demo-video runbook for 10x Blocker. Activate whenever planning or drafting posts, checking subreddit rules or account readiness, reading /admin server feedback, staging Chrome Web Store updates, or rendering product demo videos.
---

# 10x Blocker — Growth & Release Manager Runbook

Every code change, store update, video, post, and reply MUST pass the 4-pillar check before anything outward-facing happens.

## 1. The 4-Pillar Gate (Run Before Every Action)

1. **Vision (`HANDOFF.md` §3):**
   - Effortless from tap 1 (no setup chores); healthy exit (`Back to …` / `Close this tab`) is always biggest and instant; one shared currency (`"Keep going"` + daily free time rolling over at `4 AM`); chats (dedicated URLs *and* in-page drawers), typing, playlists, and study tools are never nudged or blurred; private by construction; warm, non-guilt copy (never `"donations"`, never `"looser"`).
2. **Research & Real Receipts (`dg/README.md`):**
   - Never invent claims. Real evidence: `0.87` out-of-sample AUC on `829` labelled windows (`19,451` windows over 11 days; `0.90` included calibration); `"Got it"` became a `2.0 s` reflex in 2 days (`88%` stayed); `one sec` PNAS `57%` reduction; `GoalKeeper` growing `10→20→30m` lockouts; polymorphic warnings (`CHI 2015`, `MISQ 2018`); DP randomised reports (`schema 4`).
3. **Release Timing Discipline:**
   - Chrome Web Store locks items in review for ~24–48h per submission. **Batch fixes + E2E verification first**, then upload once. Keep `driftguard-server.zip` synced whenever `src/core/` or `server/` changes.
4. **Zero-Leak Security:**
   - Never put passwords, SSH passphrases, `ADMIN_TOKEN`, IBANs, or user browsing hostnames into code, git, docs, or public copy. Keep local campaign drafts/renders inside git-ignored `marketing/`.

---

## 2. Voice & Formatting Rules (Absorbed from Founder's `I am...` Gem & Reddit Archive)

When drafting posts or replies for the founder:
- **Grounded, pragmatic, modern conversational voice & STRUCTURE (Lahore CS/AI student talking peer-to-peer):**
  - **STRUCTURE FIRST — ZERO FEATURE-CRAMMING, ZERO ESSAY COMMENTS:**
    - **Comments & replies MUST be 1–3 short lines (`15–45` words max, 1–2 short sentences per block).** Say **ONE** human thought or answer **ONE** specific thing they asked, then stop. NEVER cram 5 product specs (`page layout + scroll rhythm + nudges first + dims + 1-click button + 30m budget + zero URLs`) into a paragraph or parenthetical dump — that screams ad/bot even with `u`/`ur`/`lol` sprinkled on top! Leave curiosity open so people reply.
    - **Posts:** Short, breezy, 1 idea per short 1–2 sentence paragraph, lots of breathing room. Pick ONE hook for that post instead of explaining the entire README.
  - Natural conversational openers where fitting: `"First off"`, `"Honestly"`, `"HEAR ME OUT:"`, `"And"`, `"Also"`, `"Hmmm..."`, `"Well,"`.
  - Natural shorthand where casual (`cuz`, `u`, `ur`, `ig`, `tbh`, `lol`) without forcing it.
  - **NEVER** use em-dashes (`—`), `"no [X], just [Y]"` AI sentence structures, parenthetical feature brochures, or bold `**10x Blocker**` SaaS pitch blocks.
  - **Target mainstream high-traffic communities people actually live in — skip niche dead subs:**
    - Focus on big active subs with real daily human traffic: **Study & Productivity** (`r/productivity`, `r/GetStudying`, `r/studytips`, `r/college`, `r/csMajors`, `r/EngineeringStudents`, `r/ADHD`), **AI & Tech** (`r/ChatGPT`, `r/ClaudeAI`, `r/SideProject`, `r/ArtificialIntelligence`), and **Pakistani communities** (`r/pakistan`, `r/lahore`, `r/FASTNU`, `r/NUST`, `r/LUMS`, `r/PakStartups`, `r/PakistaniTwenties`).
    - Skip tiny/obscure niche subs nobody normal uses (like `r/browsers`), and never waste steps agonizing over flairs — **click the first relevant flair immediately and submit**.
  - Signature sign-off reserved for the very end (`✌️`, `🕊️`, `💙`, `🙈`), never sprinkled every line.

---

## 3. Reddit & Community Anti-Ban Protocol

1. **Account health check first:** Before posting from any Reddit account, verify account age (`>= 14–30 days` for strict subs), comment karma (`>= 50–100` for self-project subs), and recent normal comment activity. If an account is new/low-karma, contribute genuine non-promotional comments for several days before posting any project thread.
2. **Strict multi-account isolation:**
   - **NEVER** upvote, comment on, or interact with one of the user's accounts from another account on the same network/device (triggers automatic sitewide vote-manipulation suspension on *both* accounts).
   - **NEVER** repost to a subreddit from Account B after Account A had a post removed there (triggers automated Ban Evasion filtering).
3. **Read target subreddit rules & AutoMod triggers BEFORE drafting:**
   - Check `/r/<sub>/about/rules` for: self-promotion ratios, link bans (`r/developersPak`), tool-detail requirements (`r/ClaudeAI` Criterion b), minimum character counts (`r/getdisciplined`), required flairs, and "Showoff Saturday" / weekly thread rules.
4. **Pacing & Prime Windows (PKT = UTC+5):**
   - Maximum **1 launch post every 2–3 days** (never burst multiple subs in one day).
   - **Pakistani communities** (`r/PakistaniTech`, `r/PakistaniTwenties`, etc.): **7:30 PM – 9:30 PM PKT**.
   - **Global / US+EU communities** (`r/SideProject`, `r/chrome_extensions`, `r/browsers`, `r/nosurf`, `r/ADHD_Programmers`, `Show HN`): **7:00 PM – 10:00 PM PKT** (14:00–17:00 UTC = EU afternoon + US East Coast morning, giving a 10-hour runway on `"Hot"`).
5. **Show, don't pitch:** Upload a native `.mp4` screen recording (`v.redd.it`, 18–25s, silent-readable captions) so viewers immediately see the nudge, screen dim, `"Back to …"` tab switch, and unblurred chats—eliminating the "is this an ad blocker?" and "Brave already hides Shorts" misconceptions in 4 seconds. Put the Chrome Web Store link in a follow-up comment (or mention searching `"10x Blocker"` where links are filtered).

---

## 4. Live Server & Thread Triage Loop

1. Pull `/v1/stats`, `/v1/admin/feedback`, `/v1/admin/goodbyes`, and `/v1/admin/usage` without ever printing `ADMIN_TOKEN`.
2. Separate real signal bugs (e.g. false nudges on `video:feed` or `other:feed`, chat drawers, study tools) from noise, fix root causes in `src/core/` / `content.js` / `shield.js`, and verify with `node --test test/unit/core.test.js` + targeted `audit.js --only "<section>"`.
3. Check active Reddit / YouTube / CWS comments and draft concise, human replies for user approval before posting.

---

## 5. Quota-Lean Media & Distribution Workflow (No Pendulum Swinging)

1. **Critique on `pro`, plumbing on `flash`, zero main-thread image bloat:**
   - Every visual asset (PNG, looping GIF/MP4, `invideo` contact sheet) and post draft MUST pass `.agents/agents/marketing-critic.md` invoked with `Model: "pro"` (never `flash_lite`) before showing the user. Keep image reads inside that isolated subagent so main-thread context stays tiny.
2. **Edit existing scripts/timelines — never regenerate 500-line video engines from scratch:**
   - Assert DOM states numerically in Playwright (`blurredInsideChat === 0`, `blurredPins > 0`) before capturing frames. For 60-second visual tweaks (caption nudges, trims), prefer surgical `invideo edit change` ops or direct tweaks in the live `invideo` web timeline (`https://invideo.io/@faizan-891450/10x-blocker-launch/tree/main/seq-1.1`).
3. **Prioritize desktop-install channels first ($0 ad spend):**
   - Desktop Reddit posts (`820x580` tight loop `marketing/wanna-save-your-week.mp4` / `.gif`, zero poster text) + high-intent comment replies on "block Shorts without blocking lectures" threads + Microsoft Edge Add-ons + Chrome Web Store Featured nomination convert directly on laptops, while YouTube Shorts (`@faz852-c2e`) builds top-of-funnel proof.
