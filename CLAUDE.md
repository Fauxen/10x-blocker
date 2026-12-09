# 10x Blocker (formerly DriftGuard)

Chrome/Edge MV3 extension that nudges people out of endless feeds, plus a zero-dependency Node learning server. All code is in `dg/`. This file is the memory that must survive compaction: vision, standing rules, decisions already made, and details the code does not explain. Details of behaviour and evidence are in `dg/README.md`, `dg/DEPLOY.md` and `dg/STORE.md`. Update this file when a decision changes.

`HANDOFF.md` (next to this file, written 11 Nov 2026 at the user's request) is the overview for any AI picking this up cold: vision, state, how it works, how to run it. `AGENTS.md` points other AI tools to both. When the state changes (shipped, server updated, a decision made), update `HANDOFF.md` section 4 too, with the date.

## The person

An AI student in Lahore, Pakistan. Not a sysadmin: give exact commands, one step at a time.

## Standing rules (always)

- Never hardcode credentials. No tokens or keys in code, docs or this file.
- The user's tester data contains sensitive browsing. Never quote individual hostnames from it or save them anywhere. Aggregate numbers only.
- Verify before claiming ("check urself for BS"). State what was run and what you did not.
- **Use Claude Opus 5.5 (Medium) (`claude-opus-5-5-medium`) proactively, in 1-turn pre-packaged briefs (user, 16 Nov 2026):** Opus 5.5 is the stronger brain for product judgment, edge-case hunting, and tricky logic. Use it proactively without waiting to be asked — **but never make Opus run 15–20 `read_file` tool calls in a loop**, which re-sends its growing context on every tool call (one open-ended file-reading review burned 34% of the weekly Claude quota). Pre-package the exact diff/code excerpts and rules in the brief so Opus can judge or design in 1–2 turns.
- **Stop running unnecessary full project checks (user, 16 Nov 2026):** Run `node --test test/unit/core.test.js` (0.5 s) for core logic, and at most the single `--only "<section>"` in `audit.js` that a UI change directly touched. Do NOT run `run.js`, `visual.js`, or multi-section/full `audit.js` unless explicitly asked or right before shipping.
- Never invent citations. Only link pages that were actually read.
- Don't ask them to do more testing. Test it yourself (Docker + Playwright), and name what could not be tested.
- Communication: direct and short, no fluff. Plain words, not internal names.
- Refinement, not rebuilds. A product that ships now and learns by itself, not a research project.
- Ask before anything outward-facing: uploading to the server, publishing, creating accounts. The user does those.
- Before recommending an outside service, check what forums say too, not only its docs. The user asked for this on 8 Nov 2026.

## Researching forums

There is a user-level skill for this: `~/.claude/skills/forum-search/SKILL.md`. It works in every project and holds the current version of this routine, so update it there. It was tested on one real question (donations from Pakistan) on 8 Nov 2026.

Reddit is refused by all three tools (tested 8 Nov 2026): search says it is "not accessible to our user agent", fetching says "unable to fetch", and the built-in browser says "not allowed due to safety restrictions". This can't be fixed from here, and don't route around it. The `.json` versions of its pages are refused the same way (tested on request, 8 Nov 2026); don't fetch them from the shell either. The user can use `.json` in their own browser and save the file for you to read.

Asked on 8 Nov 2026 for other ways in:
- **Their Reddit password:** no. Logging in for them is not allowed even with permission, and it wouldn't help, because the tools refuse the site before any login.
- **Reddit API:** Reddit stopped accepting new requests on 31 Oct 2026, so it only works if they already have an app. Any secret stays in an environment variable on their machine, never in chat. Existing apps must register by 12 Jan 2027, and public access closes in March 2027.
- **Reddit archives such as Arctic Shift:** not from my tools. This is a judgment call, not a technical block, and I never tried it. Reddit blocked the Wayback Machine in 2025 because it says AI companies used it to get round its policies, so an archive is the same refusal by another door. The user can use Arctic Shift's site or API themselves and save the results for me to read.
- **Their Gemini account in the built-in browser:** works, and the user asked for it. Use a Temporary chat and short questions; the skill has the details.
- **Claude in Chrome:** the route to try next. No browser was connected on 8 Nov 2026, so it's untested on Reddit. Reddit isn't in its published blocked categories. It needs Google Chrome, not Edge. Read a few threads for a question, no bulk scraping, and don't post.

What works, best first:
1. **Primary sources first.** A company's public code beats any forum: Gumroad's repo (`antiwork/gumroad`) is open and shows real numbers.
2. **Find threads through Google in the built-in browser**, then read the page's text. This shows real threads with title, date, comment count and a snippet:
   - Forums view, which covers Reddit, Quora, Facebook groups, LinkedIn and Stack Exchange: `https://www.google.com/search?q=<words>&udm=18`. Some results can be off-topic junk.
   - One site or subreddit: `https://www.google.com/search?q=site%3Areddit.com%2Fr%2FdevelopersPak+<words>&udm=14`.
3. **Ask AI Mode about one thread by its title:** `https://www.google.com/search?q=<question>&udm=50`. It says what the post and comments said. It is secondhand and can't be checked, so treat it as leads, never as fact: on 8 Nov 2026 a general question got it to recommend Ko-fi and Buy Me a Coffee for Pakistan (neither can pay out here).
4. **Readable directly:** Hacker News (`hn.algolia.com/api/v1/search`), Lemmy (`lemmy.world/api/v3/search`), dev.to, GitHub search, Discourse forums (`<forum>/search.json?q=`) and Trustpilot. Gumroad's help pages need the built-in browser, because they render with script.
5. **Refused when fetched directly:** Stack Exchange's API, Quora, Indie Hackers, Bluesky. Use Google's view of them.
6. **The user can paste a Reddit thread** when it matters.

Keep it to focused searches, not bulk scraping. If Google shows a CAPTCHA, stop and tell the user: never solve it. Say which kind of source each claim came from.

**PullMD (`AeternaLabsHQ/pullmd`), checked 8 Nov 2026: not installed, and it doesn't solve this.** It reads Reddit only with existing Reddit API credentials. Reddit stopped accepting new API requests on 31 Oct 2026 and plans to close public API access in March 2027 (RSS ends 13 Nov 2026). Otherwise it is a good page, PDF and YouTube to Markdown converter. Ideas worth taking: package research as a Claude Code skill, and pull only the parts of a page relevant to the question.

## The vision, in their words

- "the best habits learning blocker ever, with minimal testing", using "human psychology" and nudging, "to keep learning over some central server", "with minimal privacy" intrusion, "to make the internet a less ... distracting place".
- "i am sick and tired of finding ways to distract myself, or dealing with blockers that i have to turn off for legitimate use cases, or have literally better UI for bypassing rather than blocking."
- "a living breathing organism", against "the corporists". "The way to beat corporations is for it to be self-learning."
- "it needs to actually help people, especially those depressed ones that really like to turn off all blocks. and it needs to be effortless. any unnecessary setups, and you'll have people quitting it (like having to deal with wrong blocks, or no blocks, or blocked while chatting)."
- "any simple mechanism to keep giving infinite time is embarassing." "people shouldn't be losing momentum on their work by constant cheap workarounds that can stack up with time lost throughout the day."

What follows from it, for every decision:
1. **Effortless:** no setup, no accounts, one tap. Nothing that adds a step before it helps.
2. **Complying is easier than bypassing:** the healthy button is the biggest and never waits. Every way to buy time costs time.
3. **Never in the way of real use:** chats, typing and work tools are never nudged.
4. **Private by construction:** the guarantees hold even if the server is hostile: anything that could reveal browsing is scrambled on the device first, and a report has no account, device id, web addresses or browsing history.
5. **Kind to someone on a bad day:** no guilt, no shaming copy, a small way out always exists. Being annoyed should end in easing off, not in removal.

## Decisions already made (don't reopen unless asked)

- **Name:** 10x Blocker. Steel gear with "10x" in the hub, then BLOCKER. Internal identifiers still say DG / driftguard, and that is fine.
- **Server is hardcoded (user, 11 Nov 2026):** `DEFAULT_SERVER` in `extension/config.js` is the live server, and no screen or saved setting can change it (`serverUrl` is gone from `commit.js`). The tests blank it or point it at a local server in their own copies, and must never reach the live one.
- **The learning contribution can't be opted out (user, 11 Nov 2026).** No "Only on this device" or "receive only", and no `learning` setting. Nothing leaves before Start (`s.sync.onboarded`), and the setup page says what is sent in one line under the button, because the store's privacy form and policy have to match. The store text, privacy page and listing must never call it optional.
- **Reports carry more, so false alarms can be seen (user, 11 Nov 2026: "we have cared too much about privacy"; "are we keeping good record"):** `SIGMA` 0.5, was 2 (simulator: 100 people now gain what took 1,000; fake reports do less harm, 74% vs 67.5% at 5% attackers). Report schema 4: 5 randomised site answers instead of 1, plain counts of nudges shown, left and called wrong by rough kind of page and site (`c`, capped at 50, never which site), and an install-age bucket (`a`). The inbox (`/admin`) has "Where it got in the way". After "That's wrong", "Send this site's name" names that one site, only on the person's tap, never in private windows. Extension and server must ship together: the live server refuses schema 4 until the new zip is uploaded.
- **It must feel like a finished product (user, 11 Nov 2026):** no testing-phase text, and few details. Removed: the "sharing · model v" badge and version in the popup, the v0.4 import card, the server box, "Check now", privacy maths, nudge rankings and per-situation tables, the "Why now" line on nudges, percentages in the popup, and the response map from the extension (`npm run map` still writes `map/`). Notifications are a few words and last 2.5 s, up to 6 s if long. The auto-migration from old v0.4 storage stays, because nobody sees it. Settings has a "Your privacy" card, and the "Privacy" page keeps every report readable, folded away.
- **Server pages use the extension's colours (user, 10 Nov 2026).** The near-black neutral cards (`#16151b` on `#0d0c12`, text `#eeecf3`, muted `#b8b3c6`, lines `#2c2a33`) replaced the server's purple-tinted ones in `server/pages.js`. The fonts were already the same (system font).
- **NSFW: no classifier of our own, but no porn from the get-go** (user, 10 Nov 2026, updated 26 Nov 2026 after YouTube playlist false positive): Feeds are still the core and there is still no AI picture classifier. On by default, in `shield.js`:
  - **Meta tags & CSS:** checks only `meta[name="rating"|"rating-label"]` and `meta[http-equiv="pics-label"]` (`RTA-5042-1996-1400-1577-RTA` = hard adult; exact `adult`/`xxx`/`mature adult` = soft adult, latched per URL so script removal cannot unblur). **Never inspect `meta[property="og:restrictions:age"]`** — YouTube emits `content="18+"` on ordinary educational `/playlist` pages (e.g. Data Warehousing tutorials). Host-anchored CAPTCHA iframes (`google.com/recaptcha/`, `recaptcha.net/recaptcha/`, `challenges.cloudflare.com/`, `hcaptcha.com/`, `newassets.hcaptcha.com/`, `iframe.arkoselabs.com/`) are exempted from blur so login/checkout gates stay usable; `.nsfw` wrappers on large text posts (`data-dg-wrap="1"`) blur only media inside so articles remain readable.
  - **Queries & domains:** bare `'sex'` is excluded from domain tokens (`sexton.edu`); search words split into `STRONG_QUERY` (1 word blurs anywhere) vs `WEAK_QUERY` (`>=2` weak words or `1` weak + `MEDIA_CONTEXT`, suppressed by `EDU_NEG` when `weak.size === 1` or academic/docs hosts), evaluated case-insensitively across all query params; SafeSearch strips duplicate/mixed-case params.
  - **False-positive escapes (updated 1 Dec 2026, v1.5.0 — one shared currency & local learning):** All parallel bypass passes (`shieldAllow`, `falseAlarm`, `markedReveals`) were removed. On soft `rating="adult"` sites (never on `RTA-5042`, `adultHost`, `blurList`, or `adultSearch`), the shield card offers `"That's wrong"` (`1/day/site`, scoped to `bareHost` on multi-tenant domains like `github.io`/`tumblr.com`/`substack.com`); tapping it on **2 separate days** teaches the local learner (`learner.personal.shieldWrong` → `shieldLearned`) to stop blurring soft rating tags on that site (cleared by `Forget`, `Reset what it learned`, or adding to `blurList`, and never included in `hist` or `outbox` reports). Temporary unblur (`"Show pictures for N min (uses a 'Keep going')"`) and 1.5s press-and-hold reveal on individual `.nsfw` items (`revealMarked`, `1 min` free time, suppressing `<a href>` click navigation on release) both spend from the single shared `"Keep going"` + daily free-time budget; when `"Keep going"` runs out (`overridesLeft === 0`), disabled buttons/boxes are omitted and replaced by `"No more 'Keep going' this hour, back at HH:MM"`. SafeSearch stays on during `"Show pictures"`.
- **Closed sites do not reopen by themselves.** At zero the screen says it is open again and asks, with "Back to …" and "Close this tab" first and "Open <site>" last.
- **Private windows nudge too, from memory only** (details below).
- **"Delete all data" stays instant** (a privacy right) but keeps what was committed to, including the day's free time.
- **The two quick pauses a day stay instant.** A small way out keeps the drastic ones (disabling, removing) unattractive.

## Payments (the "Support ♥" link)

**What the user wants (10 Nov 2026), in their words:** "something like a visa card option should open up, their browser auto fills the details, they type in the pkr or dollars, then BOOM!" Plain money transfer.
- **Don't call it donations:** not in searches, not in questions to Gemini, not in copy.
- **Don't lead with legal or regulatory caveats.** "A few dollars probably won't get the CIA on my ass." If a rule truly blocks something, say so in one line.
- **No bank details to copy.** "Who the hell copies my IBAN or account number?" The IBAN and copy-button option was built on 9 Nov and removed on 10 Nov 2026; don't bring it back.
- **Explain it as "how does a stranger pay" and "where does the money land",** not as platform names and rules.

Status (10 Nov 2026): **the user chose Gumroad, and the product is live.** `TIP_URL` is set to `https://rizwanster651.gumroad.com/l/support`, and `TIP_PK_URL` stays empty. It is the plain link, not `?wanted=true`: Gumroad documents that option for products "with a set price", and this one is pay-what-you-want, which already opens on its amount box. The tests now accept an empty `TIP_URL` or one plain https link with nothing added. Shipping the build still waits for the user's go-ahead (see "Still to do"). The Gumroad page says the extension is "made by 3 students", so cover 3 says "three students" to match. A draft r/developersPak post was given to them on 9 Nov 2026.

- **Built:** `tip.js` accepts only plain https links. The popup footer shows "Support ♥" (`popup.js`, `popup.html`), hidden in private windows and before setup is finished. The "All set" screen shows one line ("support it ♥"), only the first time setup finishes (`onboarding.js`).
  - **Both always open `support.html` inside the extension first** (user, 10 Nov 2026: going straight to another website "seems kinda off"). It says what 10x Blocker is (free, no ads, no accounts, three students, never sends browsing history) and that paying changes nothing, then asks "Where are you paying from?" with "International" and "From PK".
  - **"PK", not "Pakistan", on that first view** (the user's wording). Pakistan is spelled out only in the `#pk` view the person opens by clicking "From PK".
  - "International" opens `TIP_URL` (Gumroad) directly. "From PK" opens the `#pk` view: with `TIP_PK_URL` set it offers "Pay in rupees"; empty (as now), it offers "Pay by card" on Gumroad, says it's charged in dollars and the bank adds a few percent, and says to switch on online payments abroad in the bank's app if the card is turned down.
  - **Raast QR (user asked, 10 Nov 2026: "has merit… the interface should be good"; no NTN or FBR):** `TIP_PK_QR` names a picture inside the extension (`pay/raast-qr.svg`), and `TIP_PK_NAME` the account name payers' apps show. With it, the `#pk` view shows the code on white (220 px) beside three steps (bank app, JazzCash or Easypaisa → Scan QR → type rupees), says it's free and instant, and keeps the card checkout below as "No phone nearby? Pay by card". A missing picture hides itself. This is scanning, not copying, so it doesn't reopen the removed IBAN option.
  - **A floor in rupees (user, 10 Nov 2026, so Rs 50 doesn't feel like enough):** "Maybe not $5, but even Rs 500 helps a lot!" right under the QR steps, and under "Pay in rupees" with a rupee link. Never on the card-in-dollars path, because Gumroad starts at $3 (about Rs 840).
  - **The guide PDF for everyone who pays (user, 10 Nov 2026: "the payment page should tell about the pdf too. with local [payments] also giving one"):** the first view says "Everyone who pays gets a short guide (PDF): the research behind the nudges, in two pages." The card path says "The guide comes with your receipt" (Gumroad delivers it). A Raast transfer has no store, so the QR view has "I’ve sent it: get the guide (PDF)", which opens `extension/pay/10x-Blocker-guide.pdf` and, on their word, counts as having supported (the rare ask stops). The extension's copy must stay identical to `brand/gumroad/10x-Blocker-guide.pdf` (a unit test compares them): after re-rendering the guide, copy it into `extension/pay/`.
  - **JazzCash Business (checked 10 Nov 2026):** CNIC-only signup in its app, and it gives a Raast QR under a business name. The user declined it: people still scan with their phone, so the only gain would be the name.
  - **Set (10 Nov 2026):** `TIP_PK_QR: 'pay/raast-qr.svg'`, made from the user's Meezan Bank Raast QR. It holds only the IBAN: reusable, no amount, no name, no phone number. `TIP_PK_NAME` stays empty because the user hoped their full name wouldn't be shared, so the page says only that the app shows "the account holder's name: one of the three students who make 10x Blocker". A Raast transfer still shows payers the account title before they send; that can't be avoided with any bank transfer. The on-screen QR in screenshots reads back identical to the bank's; no phone has scanned it, and other banks', JazzCash's and Easypaisa's apps reading Meezan's layout is untested.
  - `tools/raast-qr.js` reads the bank app's QR (PNG or JPG, a full screenshot is fine). It knows two layouts: EMV (format "01", the shop kind, CRC in field 63) and Raast person-to-person (format "02", as Meezan makes it: fields 00, 01, 02, 04 = IBAN, then the CRC in field 10). It refuses a fixed amount, a one-time code, bad check digits, unknown fields or a non-payment code, says whether it holds an IBAN, a phone number or a name, and writes a sharp SVG that it reads back to compare. Run it in Docker (command at its top). `test/fixtures/raast-sample.svg` is a fake "TEST ACCOUNT". Never write the real IBAN anywhere but that SVG, and never save the bank's original picture into the project.
  - The audit's "support link" section runs two more browsers with these on.
- **Constraint:** a plain link the person clicks. No embedded widget, no remote script or image, no ID or affiliate code in the URL, so extension pages still load nothing from the network.
- **What matches the user's picture: Gumroad's checkout.** A pay-what-you-want product shows an amount box, then card details (browser autofill), Apple Pay or Google Pay (official help page). Gumroad then pays a Pakistani bank.
  - No PayPal button: that needs the seller to connect PayPal, which a Pakistani can't.
  - Currencies: USD or the buyer's own currency from a list of about 30, which doesn't include PKR (official, read 10 Nov 2026). A Pakistani card pays in dollars, and whether Pakistani cards go through is untested.
- **The Gumroad product (10 Nov 2026):** "Support 10x Blocker" at `rizwanster651.gumroad.com/l/support`, published: $3+, "Name a fair price", with the guide PDF attached (checked in the browser). Its images and guide are in `dg/brand/gumroad/`:
  - `cover-1..3.png` (2560x1440) and `thumb.png` (1200x1200);
  - `10x-Blocker-guide.pdf`, two A4 pages of the research behind the nudges, taken from the README's "receipts" and sources. It is the content buyers get, because Gumroad warns that an empty product gives buyers an empty page.
  - Edit `covers.html` or `guide.html`, then rebuild everything with the command at the top of `render.js` (Docker, needs the network for the font).
  - The user wanted the page more enticing and with images: tell the story (most blockers get switched off; this one works the other way round), keep claims to what the code does, and never offer perks, since time can't be bought.
- **A rupee checkout for Pakistani cards** (`TIP_PK_URL`): not chosen. PayFast takes Visa and Mastercard (Dawn, 2022); a partner guide on Scribd says a sole proprietor needs only a CNIC (unverified). Profit (Apr 2026) says local gateways can't directly take foreign cards, so this is for Pakistani cards only. Checked again on 10 Nov 2026:
  - Safepay's own document list: sole proprietors "registered or unregistered" and freelancers need a CNIC, a bank account maintenance certificate (account in their own name is fine, under 3 months old) and an NTN certificate from FBR. Its payment links ("Quick Links") have the amount set by the seller, so pay-what-you-want would need a few fixed-amount links.
  - Forums disagree with that: individuals with only a personal NTN get rejected or stuck; people say to register a sole proprietorship and open a business bank account first (r/PakStartups "I am literally going insane trying to launch a 499 PKR SaaS", 13 Jul 2026, and "Need advice: FBR and Bank sequence…", Jun 2026, both via Gemini and snippets). An r/PakStartups snippet: "nearly impossible for an individual to get a merchant account". JazzCash and Easypaisa checkouts need a business too (r/PakistanBookClub, Jun 2026, via AI Mode).
  - SadaBiz (SadaPay's freelancer payment links) is closing existing accounts (LinkedIn and r/Sadapay, about Sept 2026). Rapid Gateway (rapidgateway.pk) says freelancers join with a CNIC and a personal NTN, 2.5% cards and 2% wallets, but that's its own marketing, nobody independent reports using it, and it also sells crypto services.
  - Pakistani cards on dollar checkouts: they often fail until online payments abroad are switched on in the bank's app (r/pakistan and Google help-forum snippets). Gemini found no first-hand report of paying on Gumroad with a Pakistani card, and says buyers pay a 3 to 4% conversion markup plus tax on top (unverified).
  - The user asked (10 Nov 2026) whether a free Shopify-like site could make them "a business", and whether Safepay strictly needs an NTN. Safepay's own list requires an NTN certificate for every seller type, and Rapid Gateway's FAQ says every merchant needs one, so yes. Shopify Payments doesn't cover Pakistan (official country list), so a Shopify store there uses the same local gateways and the same papers. "A business" here means a tax registration and a business bank account, not a storefront. Gumroad is already the free "business on your behalf", which is why it needs no papers, but it charges dollars.
  - Free route: the Raast QR (built, see above). JazzCash's site says Raast QR works from any bank app or wallet, and its Raast transfers are free (official). A Raast transfer shows the payer the account holder's name.
- **What a payment leaves on Gumroad (official fee page, read 10 Nov 2026):** 10% + $0.50, plus card processing 2.9% + $0.30, on direct sales. $3 leaves about $1.81, $5 about $3.55, $10 about $7.91, $20 about $16.62. EU and UK VAT is added on top for the buyer, so it doesn't come out of your share. Conversion to PKR uses the rate at the time of sale, "typically mid-market". There's no fee on bank payouts (PayPal payouts have one), and the minimum is $100. Pakistani tax on foreign receipts: about 1%, or 0.25% if PSEB-registered (tax blogs, not official). Encourage $5 or more, because the fixed $0.80 eats small payments.
- **The user has an old Wise personal account (opened before Pakistan was dropped; it still logs in).** A personal Wise payment link shows the payer bank details for a transfer, with no card option (official help page); card payments are for Wise Business only. Gemini (Pro, High, summary, no thread titles) says Pakistan-registered personal accounts lost their details for receiving money in mid-2023, while sending money to a Pakistani bank still works. Gumroad doesn't pay out to Wise or Payoneer (official). So Wise doesn't replace a card checkout.
- **Why not Payoneer or Wise:** they hold money but give a stranger nowhere to pay by card. Payoneer's receiving accounts take only business payments from business accounts, and its card links are for business clients. Wise doesn't open accounts for people living in Pakistan (its own blog). Gemini found no Reddit reports of Pakistanis getting tips through Payoneer, Wise or Remitly.
- **Dodo Payments:** its own blog says Pakistan sellers can't onboard yet.
- **Bank-rule background, only if it ever matters:** State Bank's AML regulations (2022 text) say personal accounts shouldn't collect donations. That concerned publishing an account number, which is gone now.
- **Other names checked (8 Nov 2026):**
  - Whop: Pakistan is on its payout list ($10 minimum), but its rules ban "standalone tipping or donation platforms" and "personal fundraising campaigns". Whether one developer's tip page counts is unclear, so ask Whop before relying on it.
  - Commet: 88 countries, and the test run's reading of the list found no Pakistan.
  - XPay, AssanPay, Safepay: local merchant gateways, built for shops. Safepay wants an NTN certificate. Nobody reports using them for tips.
  - Creem: lists Pakistan with possible bank limits; its donation rules weren't read in full.
- **The biggest gap:** nobody was found saying tip money actually reached a Pakistani bank, even after asking Gemini directly. The closest is one r/developersPak poster (Sept 2026) saying a Gumroad support link works with a local bank, and that the $100 minimum hurts.
- **What Gemini found on Reddit (8 Nov 2026, secondhand, from search snippets):**
  - Polar: the only personal withdrawal found: over 50k to a Meezan account after a manual check (r/developersPak, Mar 2026). Its terms still ban donations.
  - Lemon Squeezy: stuck at identity checks that demanded Stripe, with no payout reported (r/PakistaniTech, Apr 2025).
  - Patreon, Whop, Creem: discussed, but nobody reports being paid.
  - Payoneer: an artist says it works by invoicing a client (r/Pakistani_Art, Sept 2026), which doesn't suit anonymous tips.
  - Raast, Easypaisa, JazzCash: no reports of use as a tip jar.
  - Local gateways: NTN and manual reviews stalled one founder, who took crypto instead (r/PakStartups, July 2026).
- **Leading candidate so far: Gumroad.** Checked on Gumroad's own pages and public code:
  - bank payouts to Pakistan in PKR; needs a government photo ID and proof of residence; $100 minimum, then Tuesdays;
  - proof it works at scale: its production data (PR #7991, Sept 2026) shows 43,912 Pakistani payout accounts, 36,506 linked. "Linked" means the bank details were accepted, not that every payout arrived;
  - **a normal bank only.** SadaPay, NayaPay, JazzCash, Easypaisa and microfinance IBANs fail, and Gumroad now refuses them on save;
  - **CNIC: all 13 digits** (PR #8585, Oct 2026, fixed a bug that left payouts paused with no error);
  - the account holder name must match the bank's records exactly;
  - **bank code (BIC):** use the 8-character code or the `XXX` head-office form. Branch codes never linked (HBL's `HABBPKKA007`: 0 of 1,018, `HABBPKKA`: 2,440 of 2,590), and PR #7198 now shortens them when sending to Stripe. A code rejected for its format needs re-entering, not waiting: sellers lost about two months that way before PR #6366;
  - fees 10% + $0.50, plus card processing 2.9% + $0.30. A $5 tip leaves about $3.55. Share the direct link: Gumroad's Discover marketplace takes 30%;
  - never buy your own product to test. Gumroad says that can get an account banned, and that sales all to the same person stall the review.
- **Start with a real small product, not the tip-only Coffee type.** Pay-what-you-want at "$3+", suggested $5, containing something real, such as a short guide to the research behind the nudges. Gumroad's review looks for proof "your customers are receiving what they paid for" and stalls when it is unclear what they are paying for. A Coffee product delivers nothing, and it needs an account 30 days old. Coffee can come later. In the product editor (official help page, read 10 Nov 2026): set Amount to $3, turn on "Allow customers to pay what they want", and type $5 in Suggested Amount.
- **The real risk: slow or held payouts.** Trustpilot gives Gumroad 1.4/5 (423 reviews, self-reported and unverified), with many reports of suspensions and held payouts, including from Bangladesh and India. Google's summary of Reddit says tip jars on new accounts get extra scrutiny (unconfirmed). Gumroad says skipped payouts stay in the balance. Keep payout records.
- **Ruled out, from official pages:**
  - Buy Me a Coffee: Pakistan is not on its payout list (Stripe only);
  - GitHub Sponsors: Pakistan is not a supported region;
  - Polar: pays out to Pakistan but bans donations;
  - Lemon Squeezy: pays out to Pakistan but bans donations "where no product exists";
  - Stripe direct: Pakistan is not on its list. The only way is a US company through Atlas: $500, then $100 a year for the registered agent, plus US filings. Its page says "almost anywhere" and doesn't name Pakistan. r/developersPak recommends it for SaaS, and one commenter warns of accounts blocked at payout (snippets). Far too heavy for tips;
  - Payoneer: payment links and "request a payment" are for business clients. Its help page excludes consumers and gifts, and says it may review payments to check they aren't from consumers. Its Checkout rules also name donations (Google snippet; the page wouldn't open). It suits invoicing a client.
- **Ruled out, less firmly:** Ko-fi needs PayPal or Stripe. Stripe's own list has no Pakistan. PayPal's absence comes from Payoneer's guide and blogs, because PayPal's page would not open.
- **Backup: Patreon.** 10% plus processing and payout fees (official). PKR bank payouts with a $10 minimum come from a third-party guide and Google's summary only, because Patreon's help pages could not be opened. That summary also says the transfer runs through Payoneer behind the scenes.
- **Placement:**
  - the setup page's line goes on the "All set" screen after Start, never before: setup stays one tap, and Chrome lists bundling "offers within the same installation flow" as a deceptive tactic;
  - the popup footer link, short ("Support ♥"), hidden in private windows and before setup is finished;
  - never on a nudge, block, rest screen or the goodbye page (it points to helplines, for someone on a bad day). On 10 Nov 2026 the user suggested ("maybe") a Support button in the corner of the centred nudges and closed-site screens. I recommended against it, and the user then asked for this instead:
  - **The rare "Is it helping?" (user, 10 Nov 2026: "sometimes after a successful block (not intrusively and rarely)… u figure out the ways"):** right after "Back to …" on a nudge or a closed-site screen, 1.2 s later, a small card in the bottom-left of the tab they went back to (the learning question's style): "You've stepped away from a feed N times. Is it helping?" [Yes] [Not really] [×]. "Yes" → "Glad it is. It's free, made by three students. If you'd like to help keep it going:" [Support ♥] [I already did], and the background opens `support.html`. "Not really" → a thank-you toast pointing to Settings' Gentle/Strict, and no money asked for.
  - **Rules (`supportAskDue` in `background.js`):** set up 3+ days ago (user, 10 Nov 2026); N = `stats.responses.left + leftLater` (left a feed after a nudge) at least 10, and 10 more since the last ask; 30 days apart, 60 after "Not really"; 3 times ever; never again once they say they supported: "I already did" on the card, or "Don't ask me again" on the Support page (`sync.supportAsk.supported`). Just opening the Support page doesn't stop it (user: "only if they actually supported"); 10x Blocker can't see payments, so it takes their word. Never in a private window, while paused, on an easing-off day, or once the day's free time is used up. Never after the picture shield's "Back". The page refuses (and nothing is counted) on a chat, after typing in the last 20 s, when hidden, or with any other 10x Blocker UI up. It fades after 20 s (25 s after "Yes"). State is in `sync.supportAsk`, never in reports.
  - Still never on the nudge or closed-site screen itself (unit test checks the page script's builders; audit checks the text).
  - **Settings footer & Popup controls (updated 26 Nov 2026):** `#tipLine` (`main.lastElementChild` in `options.html`) renders as two clean side-by-side buttons with no extra subtitle text: **`♥ Support 10x Blocker`** on the left (`#tipLink` → `support.html`) and **`Tell a friend`** on the right (`#shareLink` → `share.html`), separated by `#tipSep`. `SHARE_URL` in `config.js` is set to `https://chromewebstore.google.com/detail/dhhccdcaifajnnaicnkcaodndeeliiko` (`DG.Share.link` still returns the Edge Add-ons URL on Edge store installs, and CWS URL on unpacked/Chrome installs). In the Popup (`popup.html`), `#lockLink` (padlock icon + `Lock` / green `Locked` on Windows) and `#settings` (gear icon + `Settings`) sit top-right in `<header>`, `Privacy` (`#transp`) was removed from the popup (still reachable via Settings → Your privacy), and `<footer>` holds `Share` (left) + `Support ♥` (right).
- **"Tell a friend" (user, 10 Nov 2026: "I just want it to spread by the people, cuz they may sometimes forget to share something useful"; where and when left to me):** `share.html` + `src/core/share.js`. An editable ready message ("I’ve been using 10x Blocker, a free browser extension that gently nudges you out of endless feeds (never mid-chat). No ads, no account. It might help you too: <link>") and plain links: WhatsApp first (`wa.me/?text=`, per WhatsApp's help page: it opens a contact list), Email, Telegram, X, Facebook, "Copy the message", and "More…" only where the system has its own share list. The link: `SHARE_URL` in config.js if set, else the store page of a store copy (Chrome Web Store or Edge Add-ons by id; Edge's id-only link checked in the browser, Chrome's from its developer blog), else none and Share is hidden (as on a hand-loaded copy). Nothing is added to the link, and nothing about the person goes with it.
  - Where: "Share" in the popup footer beside "Support ♥" (after setup, never in a private window); "Tell a friend" in the Settings footer; "Can’t pay right now? Telling a friend helps just as much" on the Support page; and **Tell a friend** on the rare "Is it helping?" card after "Yes" (the nudge itself, at the moment it has just helped). The card's third button is now "Already supported". Sharing doesn't stop the asks; only saying you supported does. Never before setup, on nudges, closed-site screens or the goodbye page.
- **Never:** paid perks or anything that buys time (bypassing is not for sale), reminders, counters, guilt, asking twice. The one exception is the rare "Is it helping?" above, which the user asked for; keep it within those limits.
- **Wording:** "support the developer", not charity. Edge policy 1.8.1 applies to "charitable contributions" and wants it stated that Microsoft is not the fundraiser, so add one line to the Edge listing.
- **Not settled:** Pakistani tax on tips. Google's summary claimed banks deduct 5% for filers and 10% for non-filers, which no source confirmed. Tax blogs give 0.25% to 1% for IT exports, and none says whether tips count. Also open: whether taking tips makes the developer a "trader" in Chrome's EU declaration (self-declared, the docs don't mention donations), and whether Pakistani cards go through on Gumroad.

## Layout

```
dg/
  extension/            MV3, no build step
    background.js       service worker: state, onWindow, onAction, private windows, alarm
    content.js          measures pages (v0.4.3 definitions, do not change) + on-page UI, nudge CSS at the end
    keyguard.js, shield.js   run at document_start
    popup / options / onboarding / transparency / support / feedback / noaccess / share   .html + .js
    tip.js              which payment options are really set up (https links, a local QR picture, a name)
    config.js           DEFAULT_SERVER, TIP_URL, TIP_PK_URL, TIP_PK_QR, TIP_PK_NAME
    pay/                the Raast QR picture, once made (tools/raast-qr.js)
    styles.css          the theme
    src/core/           pure logic shared by extension, server, simulator, tests
      model learner meter policy bandit nudges commit privacy sites migrate util lockfile share
  server/               server.js (HTTP, storage), core.js (rounds, steps, priors), net.js, pages.js, brand.js
  sim/ tools/ map/ test/ brand/ deploy/
  compose.yaml Dockerfile .env.example DEPLOY.md STORE.md README.md
driftguard-server.zip   what gets uploaded to the server (22 entries, forward-slash names)
```

## Running things on this machine

Windows, PowerShell 5.1. Node is at `C:\Program Files\nodejs` and not always on PATH:

```powershell
$env:Path = "$env:ProgramFiles\nodejs;$env:ProgramFiles\Git\cmd;$env:ProgramFiles\GitHub CLI;$env:Path"
```

**Git (since 10 Nov 2026, the user asked):** the project folder (`driftguard-v1.1.1-source`, with `dg/` and this file) is a git repo, pushed to the **private** GitHub repo `Fauxen/10x-blocker` (branch `main`). Git and GitHub CLI were installed with winget; `gh` is signed in as Fauxen. Commits use the GitHub no-reply email, never the user's own. Left out: `*.zip` and what `dg/.gitignore` lists (node_modules, server data, simulator output). **If the repo is ever made public, take this file and `HANDOFF.md` out first, history included** (they hold the server's address, SSH user and notes on other projects). Pushing is outward-facing: ask before each push unless the user just asked for it.

Run from `dg/`:

```powershell
npm test     # 76 unit tests (57 core + 11 server + 8 server-robust); expect 75/76 on Windows (the SIGTERM test "docker stop saves the state" is Linux-only)
docker run --rm -v "${PWD}:/app:ro" -w /app node:22-alpine node --test test/unit/server.test.js   # 11/11
# Native Windows Playwright works directly (with C:\Program Files\Git\usr\bin on PATH for openssl):
#   node test/e2e/audit.js --no-web --only "<section>"
docker run --rm --ipc=host -v "${PWD}:/app:ro" -w /app mcr.microsoft.com/playwright:v1.65.0-noble node test/e2e/run.js   # 46 checks
docker run --rm --ipc=host -e AUDIT_OUT=/out -v "${PWD}:/app:ro" -v "<out dir>:/out" -w /app mcr.microsoft.com/playwright:v1.65.0-noble node test/e2e/audit.js --no-web   # 409 checks
```

- The lock in real Chromium (as root, writes /etc in the container): `docker run --rm --ipc=host -v "${PWD}:/app:ro" -w /app mcr.microsoft.com/playwright:v1.65.0-noble node test/e2e/lock.js` (4 checks).
- **Run only what changed** (user, 10 Nov 2026: not an hour of audits per prompt): add `--only "support ask,support link"` (section names as in the summary, any case; `web` = the real websites). One section takes under a minute; a misspelled name fails with the list of names. Sections aren't fully independent: "popup" needs "settings" before it (run `--only "settings,popup"`), or its third-pause check sees the day's free time as used up. Full audit at the end of a turn that touched shared code, and before shipping.
- Drop `--no-web` to include the real websites. `npm run visual` photographs every screen with nasty data at three window sizes. `npm run map` regenerates the map after changing `policy.js`.
- Extensions under Playwright need `launchPersistentContext` with `channel: 'chromium'`.
- After editing JS, run `node --check <file>`. A `//` comment once swallowed call arguments.
- `.dockerignore` lets only `server/` and `extension/src/core/` into the server image.

Last full results (1 Dec 2026, v1.5.0): core unit 57/57 (`0.5 s`), server unit 11/11, E2E `run.js` 46/46, `audit.js --no-web` 409/409 with 0 failed, `visual.js` nasty-data contact sheets inspected across `1200×800`, `420×600`, and `600×400` (200% zoom) with 0 offscreen/overflow issues, 200-user 30-day simulator (`80.3%` personal accuracy, `1.76 → 1.23` false nudges/day), lock.js 4/4 in real Chromium (not re-run; lock policy format didn't change). Not covered: the "Give access back" button's native Chrome prompt (headless can't answer it; the extensions-page path is tested). The audit serves google.com, bing.com and duckduckgo.com locally (host mapping); the real engines were checked by hand with a harmless search only. Not exercised: a real private window, and the 30-day timings in real time (the audit sets the clocks in state). The on-screen QR in screenshots decodes back to the bank's exact code at 1100 and 360 px; no real phone has scanned it. Real websites (last run 8 Nov 2026): 99 checks passed, with X and 9GAG skipped because they would not load in the test container.

## Server (live)

- Oracle Cloud free tier, `VM.Standard.E2.1.Micro` (1 GB + 2 GB swap), Ubuntu 24.04, instance `FauxenInstance`. The ARM shape was out of capacity.
- `https://fauxen852.duckdns.org`, IP 161.118.189.14, user `ubuntu`, SSH key `$HOME\.ssh\oracle-dg`, folder `~/dg`.
- Docker needs `sudo` there (`permission denied` on the socket otherwise).
- UptimeRobot is the uptime monitor. Its URL must be `/health`. Plain Docker does not restart an unhealthy container, so the monitor matters.
- Update, from the laptop, then on the server:

```powershell
scp -i "$HOME\.ssh\oracle-dg" "$HOME\Downloads\driftguard-v1.1.1-source\driftguard-server.zip" ubuntu@161.118.189.14:~
ssh -i "$HOME\.ssh\oracle-dg" ubuntu@161.118.189.14
```

```bash
unzip -o driftguard-server.zip -d dg && cd dg && sudo docker compose up -d --build
```

- **The SSH key has a passphrase**, so I can't connect from my own shell (the server accepts the key, then signing needs the passphrase). Run the upload in the user's Terminal panel (`run_in_terminal`, literal paths, no `$HOME`) and tell them to type it right away, twice (copy, then restart). The server drops a login left waiting about 2 minutes ("Connection closed"); then the restart just rebuilds the old zip (every build step `CACHED`, container "Running", not "Recreated"). Check afterwards: the public page has `#16151b`, and `/health` uptime is fresh.

- `.env` on the server holds `DG_DOMAIN` and `ADMIN_TOKEN`. Never ask for the token's value or write it down.
- Pages: `/` public page and privacy policy, `/privacy`, `/admin` feedback inbox (paste the token), `/bye` goodbye page, `/health`.
- **Build the zip** from `dg/`: `powershell -ExecutionPolicy Bypass -File tools\server-zip.ps1` (22 entries, forward slashes).
- **Current state:** Live image `driftguard-server:1.2.0` was uploaded on 11 Nov 2026. **`driftguard-server.zip` was rebuilt on 1 Dec 2026 (v1.5.0)** with report schema 4, `maxRoundHours: 168` (7 days, rendered as `"7 days"` on `/`, so 1–2 daily testers pool into meaningful rounds instead of closing 1-report rounds every 24h), report-proportional decay (`decay^(reports / minReports)` so ten 1-report rounds decay the same as one 10-report round), and `minParentShowings: 30` so catalog evolution never breeds new nudge variants on pure noise. Server tests `11/11` pass on that source; upload `driftguard-server.zip` alongside `10x-blocker-chrome-v1.5.0.zip`.
- Rate limits are per network address (10 a day, 2 per round). Carrier NAT is common in Pakistan, so raise `REPORTS_PER_DAY` if real users hit it.

## Product rules that must not regress

**Defaults and presets (16 Nov 2026):** `Rules` in Settings and Setup are three self-contained presets (`PRESETS` in `commit.js`), with no raw number boxes, no cooling-off dropdown, and no loose checkboxes (`#askIntent`, `#askQuestions`, `#youtubeHint`, `#shieldAdult`) on the page:
- **Gentle:** nudge after 8 min, daily feed budget 45 min (45 min free time), "Keep going" 5 min × 3/h, 2 corner cards/h before dimming, typed sentence after 3 tune-outs, site closes for 10/20/30 min after 4 tune-outs (or 3 returns).
- **Standard (default):** nudge after 5 min, daily feed budget 30 min (30 min free time), "Keep going" 5 min × 2/h, 1 corner card then dims, typed sentence after 2 tune-outs, site closes for 10/20/30 min after 3 tune-outs (or 2 returns).
- **Strict:** nudge after 3 min, daily feed budget 15 min (15 min free time), "Keep going" 3 min × 1/h, dims from the 1st nudge, typed sentence after 2 tune-outs, site closes for 10/20/30 min after 2 tune-outs (or 2 returns).
- Countdowns 10, 20, 40, 60 s (`useWaits`), intent prompt (`askIntent`), rare learning question (`askQuestions`), YouTube category hint (`youtubeHint`), and adult picture shield (`shieldAdult`) are all part of every preset (`true` by default) and cannot be switched off permanently in the UI. To prevent nagging normal browsing, the arrival intent bar (`askIntent`) is skipped when arriving on a non-feed-root page from a search engine (`rec.ref === 'search'`) or from a non-feed page/opener tab (`tabNav`), or when opening a text-heavy thread/article (`textShare >= 0.22`, `mediaShare < 0.2`, `itemsInView <= 2`), is suppressed on easing-off days, and backs off for 24 hours on a site after 3 consecutive unanswered/dismissed offers (resetting when used). Cooling-off is fixed at 10 min (1 h in the heat of the moment). Quick pauses: 2 a day, up to 15 min.
- **No "looser" wording in UI (user, 16 Nov 2026; sticky Save bar 1 Dec 2026):** UI copy uses "Firmer rules apply at once. Stepping back waits 10 minutes (or an hour right after a nudge)" — never "looser" (which visually reads like "loser"). Settings uses a sticky bottom `#saveBar` (`hidden` until dirty) with live unsaved-change preview before Save, explicit `from → to` descriptions on Save and in the waiting list, `#resetNote` beside `Reset what it learned`, a `(waiting)` state on preset buttons and site chips, and an inline waiting banner inside `Rules`. Setup has a single `#start` button below `<details id="rulesDetails">`, and hides `#openSettings` when Windows `#lockCard` is shown.

**Ladder:** L1 corner card. L2 page dims, scroll and video pause, "Keep going" has a countdown. L3 typed sentence "I choose to keep scrolling" (always the same, because a page can watch keystrokes). L3 applies over budget, on Strict from the 3rd nudge in an hour, or after 2 tune-outs within 3 h (3 in Gentle). The healthy button never waits. On `kind === 'intent'` nudges, answering a chip is the answer so duplicate `"Got it"` is omitted. When `overridesLeft === 0`, disabled `"Keep going"` buttons and `input.reason` boxes are omitted across L1–L3, blocks, shield, and `noaccess`, replaced by `"No more 'Keep going' this hour, back at HH:MM"` (`MT.nextOverrideAt`).

**Contexts:** {feed, video} × {fresh, habituated, came back}. Habituated = a tune-out within 3 h. Came back = left on a nudge and returned within 30 min. Leaving counts only after 60 s away.

**Tuning out & on-page dock (updated 1 Dec 2026):** a nudge ignored or dismissed, then scrolling within a minute — OR 60 continuous seconds (12 visible windows) of unmuted video drifting past an unanswered L1 corner card — spends at most one "Keep going" (`"No answer, so that counted as a 'Keep going'."`), fades the stale L1 card, and marks `tuned` so the next nudge has no "Got it", dims (in all presets, including Gentle), and is a different kind. Starting a Popup break (`breakHere`) settles any open nudge on that site without zeroing `meter`. A reload brings an unanswered dimmed nudge back. `<driftguard-ui>` uses `popover="manual"` Top Layer (preserving shadow focus on fullscreen re-stack) so L1 cards show over fullscreen video, while L2/L3, blocks, and the adult shield exit fullscreen & Picture-in-Picture before pausing video. All non-modal prompts (`L1`, `breakOver`, 3-choice `intentAsk` `.bar` `[One specific thing] · [A break: N min] · [Just browsing]`, `.ask`, `.sup`, and L1 `wrongnote`) share one high-contrast `#211f29` + `3px` `#b197fc` bottom-right dock (never covering top search bars, pausing fade timers on hover/focus/hidden tab); `wrongnote` after centered L2/L3 appears centered in-place (`30s`), and tucking the shield card with `×` leaves a bottom-left `Pictures blurred` + `×` `.shield-pill`.

**4 AM local day boundary & rolling 12h escalation (1 Dec 2026):** `U.DAY_START_HOUR = 4` (`util.js`). `U.dayKey(ts)` rolls the day over at **04:00 local time** (using calendar `setDate(-1)` when `getHours() < 4`), and `U.shiftKey(key, deltaDays)` steps calendar dates at local noon so DST spring-forward / fall-back never duplicates or skips a day. All day resets (`commit.js`, `meter.js`, `learner.js`, `archiveDay`) require forward-only advancement (`newDay > storedDay`) plus `clockMovedBack` (`5m` guard), with a one-time `migrateDay4AM` in `background.js` so upgrading between `00:00` and `03:59` merges the prior evening without double-counting `hist` or refilling allowances. Cross-site closures (`S.restTimes`: `10 → 20 → 30 min`) and out-of-free-time pause waits (`C.pause.outTimes`: `1h → 2h → 4h`) use a **rolling 12-hour window** so an all-nighter past 04:00 never resets closure escalation back to 10 minutes. Canonical domain aliases (`twitter.com ↔ x.com`, `threads.com ↔ threads.net`) map to one `siteOf` key across meter, learner, block list, blur list, and work sites.

**Rests:** 2 returns (3 in Gentle) or 2/3/4 tune-outs in an hour (Strict/Standard/Gentle). 10, 20, 30 min, growing with closures on any site in the last 12 hours. One "Keep going" opens the site for that long, then the closure resumes. With no plan written, the closed screen asks "A glass of water, a short walk, or a message to someone?". Your own plan replaces it. A site on the block list doesn't ask.

**One daily allowance of free time (rule-free-time):** every minute handed out outside the rules comes out of the daily budget (`45 / 30 / 15 min` in Gentle/Standard/Strict): "Keep going", any break (including 2 min when a break-over card is ignored), a pause, the quiet after "That's wrong", "Show pictures" / 1.5s NSFW reveal (`1 min`), opening a closed or blocked site early. Once used up: no breaks offered, "Keep going" is 2 min with the typed sentence, a pause waits 1 h, then 2, then 4. It returns at 4 AM.

**Stepping back (cooling-off):** firmer is instant, stepping back waits the 10-minute cooling-off. In the heat of the moment (within 15 min of a nudge, a site resting, or meter past half on a feed) it waits at least 1 h. The setup page opened again at any time after first setup goes through the same wait (no 30-min zero-cooling-off window). "Reset what it learned" waits too. "Delete all data" stays instant for privacy, while preserving `onboarded`, the active drift meter, the hourly nudge ladder (without site names), pushbacks/easing, rests, overrides, and free time used.

**That's wrong:** always learned from. Buys quiet only while a "Keep going" is left, and only on the first tap in an hour on a site: 10 minutes, then none. After two taps in a day on a site, the button is gone there until 4 AM (`MT.wrongHidden`), so it is neither a loop nor a way out (user, 10 Nov 2026). On a known feed it counts once a day, for that site only. Image search (Google, Bing, DuckDuckGo, Yahoo, Yandex) counts as a known feed (`imageSearch`, `IMG_PRIOR` 0.8 in `background.js`), because google.com has no leaning and one tap used to excuse all of it. With a server set, the tap ends in a corner card, "Tell us what it got wrong", which opens `feedback.html` in a small 10x Blocker window (never a box on the website, which can watch keys); the text goes through the usual feedback path, prefixed "That's wrong: ", with no site. The same card's "Send this site's name" sends "That's wrong on <site>", only if tapped. Never in private windows.

**Site access taken away (user, 10 Nov 2026):** Chrome lets anyone take 10x Blocker's access away per site ("On click", "On specific sites"). On a site that tends to become a feed (`feedLike`: FEEDY, a leaning `0.3` or above, blocked, blurred, resting, or image search; never time alone), `checkAccess` in `background.js` sends the tab to `noaccess.html`: "Back to …" or "Close this tab" first, "Give 10x Blocker its access back" (Chrome's own prompt; or the extensions page), and opening it for a "Keep going" with the typed sentence (`fx.noAccess`, re-closed by the minute tick). Other sites, a feed site's messages (a `CHAT` list kept equal to content.js's by a unit test), a paused copy and one not set up are left alone. When access returns (`permissions.onAdded`), waiting tabs go back. Tested by switching "Site access" on chrome://extensions in the audit, because `permissions.remove` refuses required hosts.

**Not doing (user, 10 Nov 2026: "how lenient are we gonna get?"):** no "Off until tomorrow" (another way to switch off) and no calendar check-in.

**Lock it on (built 10 Nov 2026; opt-in, Windows, Chrome and Edge):** at Cold Turkey's level, not past it (user: "we don't need to seal up all its weaknesses"). Settings card (`options.html` `#lockCard`, `options.js`), files from `src/core/lockfile.js`:
  - The lock file (.reg, UTF-16LE with BOM, HKLM, needs the admin password) sets `ExtensionSettings` (force_installed from the store it came from, icon pinned: Chrome `toolbar_pin`, Edge `toolbar_state`), private windows off (`IncognitoModeAvailability` / `InPrivateModeAvailability` = 1, because policy installs don't reach them), guest windows off, no new profiles (`BrowserAddPersonEnabled` / `BrowserAddProfileEnabled`).
  - **Non-destructive Unlock vs full Undo (26 Nov 2026, user concerned that removing the lock uninstalled 10x Blocker):** `LF.unlockReg` (`10x-Blocker-unlock-<browser>.reg`, primary `#lockUnlock` button) switches `ExtensionSettings` for `<id>` to `installation_mode: "normal_installed"` and deletes the three window policy values (`=-`). This keeps 10x Blocker and all `chrome.storage.local` data installed, unlocks its on/off switch (`mayDisable: true`), and restores private/guest/profile windows (`"Managed by your organization"` stays until full `undoReg`). `LF.undoReg` (`#lockUndo`) remains alongside `#lockBackup` (and safe `#importBtn` in Your privacy, which routes imported settings through `K.propose` and never imports `meter`/`free`/`rest`/`lock`/`pending`) for anyone who wants full policy removal.
  - The id and store address come from `chrome.runtime.id` and `management.getSelf()` (no permission needed), so nothing to fill in after publishing. `installType` tells the state: `admin` = locked (unless `mayDisable === true && lock.unlockAt`, which shows `Unlocked`), `normal` = from a store, `development` = loaded by hand (a lock can't hold it: off-store force-installs need a managed PC).
  - The date (`commit.lock`): **1 day (`day`), 1 week (`week`), or 1 month (`month`)** (capped at 31 days ahead so a forward system-clock glitch can never trap someone for years); before the policy is active in the browser (`installType === 'normal'`), switching plans replaces the unapplied date cleanly so a misclick on `1 month` cannot trap a `1 day` trial, whereas once actively locked (`installType === 'admin'`), longer is instant and never shorter. After the minimum date passes, doing nothing keeps 10x Blocker locked on indefinitely; unlocking / undo files require waiting out the cooling-off (`10m` calm, `1h` hot right after a nudge, expiring if unused after `2h` so an abandoned unlock attempt never leaves a 0-second unlock armed), and `#lockUnlock` is styled as a secondary button rather than `.primary`. By the normal clock (changing the clock beats it, as with Cold Turkey; deliberately not sealed). "Delete all data" keeps it. The small ways out (quick pauses, easing off) still work while locked.
  - Trying it before a store listing exists: `tools/lock-trial-files.js` writes `test/windows/trial-lock-<browser>.reg` and `trial-undo-<browser>.reg` (only the three window settings, same code, no install). The user's PC had no Chrome or Edge policies before (checked read-only, 10 Nov 2026), so the trial undo returns it exactly. **The user ran the trial on 10 Nov 2026 in both Chrome and Edge: it "worked flawlessly"**, so the registry format and the three window settings are confirmed on real Windows. The full lock needs a store copy (Chrome Web Store "Unlisted" is enough); a stuck store-copy lock comes off by hand with `reg delete` on the four values, as admin.
  - Not covered: other browsers, someone with the admin password undoing it by hand, Mac. Tested: `test/e2e/lock.js` installs a packed copy through these exact policies in real Chromium (Linux reads them from /etc instead of the registry) and checks Chrome's own pages; the audit's "lock" section checks the card's states with Chrome's install answer stood in for. Not tested: the registry itself on a real Windows PC, and the store install (needs the published listing).

**Easing off (rule-ease):** a pause or loosening right after a nudge, twice in one day, makes every nudge gentler until 4 AM, at most 2 days a week. Closures still happen.

**Work that looks like a feed is not a feed (rule-still, built 11 Nov 2026; refined 1 Dec 2026 to remove per-site regex tables and parallel passes):** `stillPage` in `meter.js`. A leaning (`parts.cat + site + prior`) of 0.2 or more counts as usual (`CATEGORY_PRIOR['People & Blogs']` is `0.1` so tutorials uploaded under YouTube's default category aren't treated as leisure). A site leaning of -0.75 or below is a known work tool and never fills the meter or fires a nudge (nor erodes on `y === 0`), until the person's own answers say otherwise (`DAY_ONE` in `sites.js`, including `-1.5` for AWS, localhost, Wikipedia, Kaggle, HuggingFace, Slack, OpenAI, ResearchGate, Nature, `studio.youtube.com`, plus university and docs patterns); `application/pdf` pages also return `true` in `stillPage`. On unknown tools (`prior <= 0`, `!knownFeed`), one tap on `"That's wrong"` or `"I'm focused"` drops the site's score to `0.3` immediately (`oneTap` is strictly blocked whenever `knownFeed` so feeds cannot be permanently excused). On `youtube.com/playlist` and `/watch?v=...&list=PL...` (excluding `RD*`/`LL`/`LM`/`WL` mixes), `ytPlaylistUrl` + `samePlaylist` preserve `stillPage` continuity across lessons. For people who regularly work on a dual-use site, **Sites you use for work** (`workSites` in `commit.js`, max 5, 10m/1h cooling-off to add, instant to remove; blocked, streaming, and adult sites refused; suppresses the arrival bar and skips the `task` `2×` meter multiplier) clamps positive site/prior leaning to `0` on non-feed pages so `stillPage` + page-shape behaviour judge the visit, while a 3-line site-agnostic `feedRootUrl` (`/` and `/shorts|/reels|/foryou|/explore|/home|/popular|/all` on `pr0 >= 0.3` sites) and YouTube leisure categories (`Entertainment`, `Gaming`, etc.) keep feeds counting without a per-site URL regex table or parallel `startWork` passes. A tab with an open unanswered nudge never overwrites `lastWork` (`"Back to …"`).

**Chats and typing (rule-talk, expanded 1 Dec 2026 for in-page chat drawers & chat-blur immunity):** dedicated messaging pages (`CHAT`, including `facebook.com/e2ee`, `chat.x.com`, `web*.telegram.org`, `<team>.slack.com`, `pinterest.*/messages|inbox`, kept byte-identical across `background.js`, `content.js`, and `shield.js`), active reading/scrolling/clicking inside in-page slide-over chat drawers (`data-dg-chat="1"` in `content.js` — Pinterest Messages drawer, Facebook/IG floating Messenger, LinkedIn messaging overlay, X `DMDrawer`, while excluding comments/live-chat and clearing if the main feed behind the drawer scrolls `>= 160px`), and typing (6+ real key presses in 5 s, key repeats ignored, page must stay put) are never nudged, dimmed, or blurred (`after` `blur`/`grey` and `shield.js` `blurList`/`MARKED` skip `chatPage()` and `[data-dg-chat="1"]`). A due nudge waits 20 s after typing stops, and a resting site stays open on its messages. AI study-chat & virtual study tools (`aistudio.google.com`, `grok.com`, `poe.com`, `mistral.ai`, `qwen.ai`, `kimi.com`, `phind.com`, `studytogether.com`, `focusmate.com`) carry `-1.5` in `sites.js` so study threads never fill the meter.

**"Back to …":** only a tab that still exists and is on the same site, otherwise "Close this tab". A dead target never dismisses the nudge. Titles are cleaned with `U.cleanTitle`, in quotes.

**Other:** "Close this tab" on a window's last tab opens a new tab rather than closing the browser. Refused feedback says "Not sent", never "Sent". Number boxes left empty are refused, not defaulted. Prompts that vanish by themselves start with "10x Blocker".

## Private windows (how it works)

- **Getting them covered (10 Nov 2026, the biggest everyday gap):** browsers run an extension in private windows only if the person allows it. After Start, the "All set" screen shows one button, "Cover private windows too", which opens 10x Blocker's extensions page and names the switch ("Allow in Incognito", or "Allow in InPrivate" in Edge). The popup shows a small amber line, "Private windows aren't covered yet. Cover them", until it's on. Neither shows before setup, inside a private window, or while the lock is on (private windows are off then).

- The `PV` state in `background.js` holds `{meter, pend, fx, commit:{intents}, work: Map, tabs: Set, stats}`. Mirrored to `chrome.storage.session` key `priv` (memory only, needed because the worker stops when idle).
- `viewOf(s, tab)` returns ST for a normal tab, and for a private tab an `Object.create(s)` whose fields point at PV, adding `tab.id` to `PV.tabs`.
- Shared with normal windows, as plain numbers naming no site, via `link()` accessors: the meter's level, `lastTs`, `overrides`, `snoozeUntil`, `breaks`, `pushes`, `ease`, `easeDays`; settings, pending, pause, free, offers.
- `MT.push` takes `ctx.other = {nudges, high, driftSec, rests}`, so a private window keeps its place on the ladder and under the budget.
- Closed in a normal window also closes in private (`fromNormal`). Closed privately closes only in private, because otherwise a normal window would reveal what was open.
- Never learned from: no snapshot in pend, no `L.learn`, no ask question, no bandit update, `label` refused, stats thrown away.
- Wiped only when no tracked private tab remains **and** `windows.getAll` lists no incognito window, because the docs do not say whether those APIs cover incognito.
- Limit: headless tests fake `tab.incognito`. A real private window has not been exercised by the tests.

## Writing and design

- **Copy:** plain, warm, no guilt, leaves the choice with the person. Controlling language triggers reactance. Don't make a claim the code does not back ("Thanks, it learns from that" only when it did).
- **Theme:** one dark violet palette in `extension/styles.css`, the end of `content.js`, and `server/pages.js`. Cards near-black `#16151b`. Violet only for what means something (buttons, links, picked things) and the glow on full pages. Text at least 7:1 on its background, except white on the violet button (5.7:1, bold).
- **Nasty data:** every screen must survive long titles, empty titles, emoji, Urdu or Arabic, tiny windows and 200% zoom.

## Honest limits to keep saying

- **Where the learning happens (asked 10 Nov 2026: "are you even confident the extension will learn automatically… or will i be using you to decipher everything?"):** each copy learns on its own device, automatically, from every answer and nudge result (personal detector layer, site offsets, time of day, video category, and which nudge works per situation). The shared server model is a slow, cautious extra for new users, because every report is scrambled on purpose (noise SD = 2 × the largest real update, `SIGMA` 2, `CLIP` 1). Simulator, `--world shifted` (the starting model wrong in places), invented people:
  - 5 people, 30 days: own-copy detection 89% vs the shared starting model's 60%; chosen nudges worked 61% vs 47% at random. 5 or 25 people for a month never moved the shared model. 100 people for 30 days moved it 3 to 4 times. Halving the noise (`--sigma 1`) let 25 people move it once.
  - The server's first check was lowered from 100 to 20 updates (`minGradients`, with `checkBase` so a saved state restarts its count). At 1,000 people it made no difference with or without a 5% attack; 30 days of pure noise still give 0 steps. The noise level was the real limit, so on 11 Nov 2026 the user had it lowered to 0.5.
  - `sim/simulate.js --mingrad N` sets that first check.

- One tester's data (one person, 11 days). Detector AUC 0.87 on the 829 windows it was not fitted on; 0.90 includes calibration windows, so 0.87 is the fair number.
- Simulation is not proof: the people in it are invented.
- Friction, not enforcement: anyone can remove an extension. Pages can tell it is there.
- Desktop Chrome and Edge only. No phones, native apps or PDFs.
- Clock changes, and already-open tabs needing a reload after an update, remain known gaps.

## Known stale docs (fix when next in there)

- README says `map/10x Blocker map/`; `tools/map-export.js` still writes `map/DriftGuard map/`.
- DEPLOY.md names `driftguard-v1.1.1-source.zip`.
- README's "What is new in 1.1" holds several 1.2 features (site access, Lock it on, the "That's wrong" window); they belong under 1.2.

## Still to do before shipping

1. **Server update (`1 Dec 2026`):** Upload the rebuilt `driftguard-server.zip` to the Oracle server so `/v1/report` accepts schema 4 and the server runs with the 7-day partial-round window (`maxRoundHours: 168`), report-proportional decay, and 30-showing variant-breeding floor.
2. **Chrome Web Store v1.5.0 update (`1 Dec 2026`):** v1.3.0 is live on the Chrome Web Store (`dhhccdcaifajnnaicnkcaodndeeliiko`). Upload `10x-blocker-chrome-v1.5.0.zip`, swap `screen-1-nudge.png` & `screen-2-popup.png` in `dg/brand/cws/`, clear Official URL (`duckdns`), update the Single purpose line in `dg/STORE.md`, and turn on CWS email notifications under Account → Notification preferences. (Gumroad guide PDF is already synced by the user.)
3. Later ideas, not started: proof-of-work report stamps, extension-iframe UI, a Firefox port, a domain they own instead of DuckDNS (about $10 a year).

## Other project (not this one)

ECG arrhythmia paper for Dr. Tariq Mahmood (UMT), waiting on the user's Step 21 output. The user's Kaggle API key was in a public repo and must be revoked.

## Older context

Past transcripts are in `~/.claude/projects/C--Users-Amina-Rizwan-Downloads-driftguard-v1-1-1-source/*.jsonl`. They contain tester numbers, so apply the hostname rule. The original handoff is `~/Downloads/HANDOFF.md` (build 1.1.1): its exact specs (detector weights, bandit, privacy budget, server gates) are still accurate unless this file or the code says otherwise.
