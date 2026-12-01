# For AI assistants working in this folder

Read `HANDOFF.md` first: what 10x Blocker is, who it's for, the vision, and where things stand. Then read `CLAUDE.md` and `dg/README.md`: the standing rules, every decision made so far, the research and tester-log numbers behind each nudge, and the product rules that must not regress. All apply to any AI, whatever the file name says.

## Non-negotiable safety & privacy rules
- No credentials in code, docs or chat. Never ask for the admin token or SSH passphrase.
- The user's browsing data is private: aggregate numbers only, never individual hostnames.
- Ask before anything outward-facing: uploading to the server, pushing to GitHub, publishing, creating accounts.

## How to think, build, and test here (the 1.2.0 standard)
1. **Build a self-learning organism, never a pile of patches.**
   - Judge **page shape and behaviour** (`model.js`, `stillPage`, `learner.js`), not hardcoded per-site URL regex tables. When a legitimate use case gets flagged, fix the general signal — do not bolt on a new site list, bypass pass, or footer link.
   - **One shared currency for every exception:** `"Keep going"` and the single daily free-time allowance (`rule-free-time`). Never invent parallel passes or side counters that stack cheap time.
   - **Fix root causes silently; resist new UI.** Before adding any button, link, or Settings card, run the five-question gate in `HANDOFF.md` §3. Every new button on an arrival bar, nudge, or block screen competes with the healthy exit (`Back to …` / `Close this tab`).
   - **Read `src/core/policy.js`, `dg/README.md`, and `git log` before calling existing behaviour a bug.** Every mechanism (`One specific thing` 2× meter, polymorphic `intent` chips, `rule-break-budget`, `stillPage`, `rule-ease`) was put there for a tested reason.
2. **Test adversarially, check the math, and stay lean.**
   - Verify before claiming ("check urself for BS"): check the math (`core.js`, `sim/simulate.js`, clock/DST/upgrade edges) and state honest limits plainly (what small sample sizes cannot move, what headless Chromium fakes).
   - Look at real rendered pictures with nasty data (`test/e2e/visual.js`: long domains, Urdu + emoji RTL/LTR titles, 200% zoom, `420×600` windows, strict CSP, dead tabs), never DOM selectors alone.
   - **Lean runs while iterating:** `node --check` on edited JS + `node --test test/unit/core.test.js` (`0.5 s`) + only the single `--only "<section>"` in `audit.js` that changed (capturing screenshots in the same pass). Run full `audit.js --no-web` only after shared-code finishes or right before shipping.
3. **Work with ownership, plain words, and zero bias.**
   - **Don't ask to be spoon-fed:** once told to do work, carry it through; pick sensible defaults that fit the five principles and say what you picked in one line. Only pause for outward-facing actions or when explicitly asked to plan/judge first.
   - **Never poison a review:** when asking Claude Opus to judge a problem or diff, pass *only* raw code/diffs, the user's exact words, and these rules — never your own proposed fix or loaded labels (`"Verified flaw"`).
   - **Talk plainly and briefly:** no internal variable names in user-facing text (say "the closed-site screen", not `fx.noAccess`), no fluff, never "donations", never "looser".
