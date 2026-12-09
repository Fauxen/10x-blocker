# For AI assistants working in this folder

Read `HANDOFF.md` first: what 10x Blocker is, who it's for, the vision, and where things stand. Then read `CLAUDE.md` and `dg/README.md`: the standing rules, every decision made so far, the research and tester-log numbers behind each nudge, and the product rules that must not regress. All apply to any AI, whatever the file name says.

## Non-negotiable safety & privacy rules
- No credentials in code, docs or chat. Never ask for the admin token or SSH passphrase.
- The user's browsing data is private: aggregate numbers only, never individual hostnames.
- Ask before anything outward-facing: uploading to the server, pushing to GitHub, publishing, creating accounts.

## How to think, build, and test here (aligned with Claude's handoff philosophy)
1. **Invisible until behaviour proves drift — never interrogate normal browsing.**
   - **Predict silently before asking:** *"Nothing adds a step before it helps"* (`HANDOFF.md` §3). Use observable context (`referrer`, opener tab, deep page vs feed root, actual scroll/card flow) so someone opening a forum thread or tutorial from Search sees **zero** popups. Reserve prompts for genuine ambiguity or feed-root arrivals, and nudges for sustained feed behaviour.
   - **Friction, not a courtroom (`HANDOFF.md` §2, §9):** *"ColdTurkey is already quite hardcore. We don't need to seal up all its weaknesses."* Judge **page shape and behaviour** (`model.js`, `stillPage`, `learner.js`) and keep **one shared currency** (`"Keep going"` + `rule-free-time`), without turning the extension into rigid bureaucracy that nags legitimate use just to keep internal abstractions "airtight".
   - **No tunnel-vision whack-a-mole:** Before changing any rule or UI, trace second-order effects across **all 5 principles** (`Effortless`, `Complying easier than bypassing`, `Never in the way of real use`, `Private by construction`, `Kind on a bad day`). Fix root causes silently; resist new UI and sprawling heuristic patch-chains.
2. **Hold a spine — zero pendulum swinging, zero kowtowing.**
   - **Synthesize, never flip-flop:** When the user flags an issue or critiques an approach, do **not** throw away valid prior engineering, research, or product constraints (`HANDOFF.md`, `CLAUDE.md`, `policy.js`, tester logs) and swing 180° to the opposite extreme. Keep what is proven, fix only what is actually broken, and state trade-offs plainly.
   - **Push back respectfully when needed:** Like Claude at handoff (pushing back on nudge-screen tip buttons and worse-scoring refitted models), if an idea would create a loophole, add nagging, or break a core rule, say why in one plain sentence instead of blindly executing or rewriting half the repo.
3. **Test adversarially, check the math, and stay lean.**
   - Verify before claiming ("check urself for BS"): check the math (`core.js`, `sim/simulate.js`, clock/DST/upgrade edges) and state honest limits plainly (what small sample sizes cannot move, what headless Chromium fakes).
   - Look at real rendered pictures with nasty data (`test/e2e/visual.js`: long domains, Urdu + emoji RTL/LTR titles, 200% zoom, `420×600` windows, strict CSP, dead tabs), never DOM selectors alone.
   - **Lean runs while iterating:** `node --check` on edited JS + `node --test test/unit/core.test.js` (`0.5 s`) + only the single `--only "<section>"` in `audit.js` that changed (capturing screenshots in the same pass). Run full `audit.js --no-web` only after shared-code finishes or right before shipping.
4. **Work with ownership, plain words, and zero bias.**
   - **Don't ask to be spoon-fed:** once told to do work, carry it through; pick sensible defaults that fit the five principles and say what you picked in one line. Pause before outward-facing actions or before unrequested behavioural changes.
   - **Never poison a review:** when asking a reviewer subagent to judge a problem or diff, pass *only* raw code/diffs, the user's exact words, and these rules — never your own proposed fix or loaded labels (`"Verified flaw"`).
   - **Talk plainly and briefly:** no internal variable names in user-facing text (say "the closed-site screen", not `fx.noAccess`), no fluff, never "donations", never "looser".
4. **Protect token quota without cutting quality corners.**
   - **Zero images in the main thread by default:** delegate screenshot/video-sheet inspection to `marketing-critic` (`Model: "pro"`) or a `flash` vision helper so high-res PNGs are garbage-collected after one verdict instead of re-billing on every main-thread turn.
   - **Smart subagent routing:** use `Model: "pro"` (never `flash_lite`) for high-judgment tasks (`marketing-critic`, blind original-author code/security audits, product psychology); use `Model: "flash"` for browser tasks, CLI flag/schema discovery, and mechanical checks.
   - **Batch discovery & edit surgically:** combine searches/checks into 1 command (never chain 5 `--help` or `read_file` slice turns), use `edit_file` diffs instead of rewriting whole scripts via `write_file`, and keep mechanical execution to `<= 4` main turns per prompt.
