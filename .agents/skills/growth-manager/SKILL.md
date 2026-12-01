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

## 2. Voice & Formatting Rules (Human, Never AI-Ad)

When drafting posts or replies for the founder:
- **Sound like a real CS student in Lahore talking to peers, not a SaaS founder:**
  - Short 1–3 sentence paragraphs separated by blank lines.
  - Natural shorthand in comments (`u`, `ur`, `cuz`, `->`, parentheses); clean casual English in main posts.
  - **NEVER** use em-dashes (`—`) or bold `**10x Blocker**` pitch blocks — Redditors and AutoMod treat `—` + bold product names as ChatGPT ad spam. Use commas, parentheses, or `->`.
  - Lead with the lived frustration (*opening YouTube for one uni lecture or checking group-project DMs, turning a site blocker off "for 5 minutes", and losing 2 hours to Shorts*), then explain plainly how page-shape + scroll rhythm fixes it.
  - Disarming, non-defensive replies to skeptics: invite people to break it and report false positives; use at most one light sign-off emoji where natural (`✌️`, `🕊️`, `😭`, `😋`), never emoji soup.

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
