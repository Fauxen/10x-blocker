# 10x Blocker 1.5

10x Blocker (formerly DriftGuard) notices when a page turns into an endless feed and you are scrolling on autopilot, and it steps in. It ships trained, so there is nothing to set up. When you tune a nudge out, the next one is different. It never interrupts a chat, it blurs the pictures on adult sites, and it learns from every tap you make on it and from everyone else using it, without anyone seeing what you browse.

It addresses the three things that make other blockers fail:

| The usual problem | What 10x Blocker does instead |
|---|---|
| You have to list sites, then you drift to an unlisted one (news, image grids, shopping) | It watches the **shape** of the page and your behaviour: cards flowing past, mostly pictures, little to read, you scrolling on. That works on any site, including ones nobody listed. Your own block list is there for the few you never want. |
| You have to switch it off for legitimate use | Each site is judged on its own page, so a feed open next to your document does not count against the document. Chats and anything you are typing are never nudged, and a resting site stays open on its messages. Work tools, references and AI assistants start out trusted. One tap on arrival says what the visit is for. On a site that is not a known feed, one “That’s wrong” is enough. Work that looks like a feed doesn't count: known work tools never fill the meter, and on a site nobody listed only things racing past do. Known feeds, autoplay chains, video after video and leisure videos count, judged by YouTube's category word. |
| Bypassing is easier than complying | The healthy button is the biggest one and never waits. Ignoring a nudge, or tapping “Got it”, and then scrolling on counts as a “Keep going”, and after that the free dismiss is gone. Reloading the page brings a dimmed nudge back. A site you keep returning to rests for a while. Any setting that makes it laxer waits out a cooling-off (at least 10 minutes, and at least an hour when asked for right after a nudge), and deleting your data does not reset what you committed to for the hour. |

## What is new in 1.5

- **Days roll over at 4 AM, and overnight closures keep escalating.** Late-night sessions past midnight no longer refill your daily free time or quick pauses mid-scroll; the local day starts at 4 AM (with DST-safe calendar stepping and a clock-backward guard), while site closures (`10 → 20 → 30 min`) and out-of-free-time pause waits (`1h → 2h → 4h`) escalate across a rolling 12-hour window even across 4 AM.
- **One shared currency, zero parallel passes.** Every temporary exception — `"Keep going"`, planned breaks, pauses, `"That's wrong"` quiet, `"Show pictures"`, revealing a marked NSFW post (1.5s press-and-hold), and opening a closed site early — draws from `"Keep going"` and your single daily free-time allowance. When `"Keep going"` runs out for the hour, disabled buttons and text boxes are omitted and replaced by `"No more 'Keep going' this hour, back at HH:MM"`.
- **Self-learning picture shield & YouTube playlist continuity.** Generic `og:restrictions:age="18+"` tags (emitted by YouTube educational playlists) are ignored; CAPTCHA, payment, and sign-in iframes stay usable; `.nsfw` wrappers on text posts blur only the media inside; and on non-adult sites that emit a soft `rating="adult"` tag, tapping `"That's wrong"` on 2 separate days teaches your local learner to stop blurring that site (never overriding `RTA-5042`, adult domains, `blurList`, or adult searches, and never sent anywhere).
- **Sites you use for work (`workSites`).** Up to 5 dual-use sites (waiting out the cooling-off to add, instant to remove; blocked, streaming, and adult sites refused) let page shape and `stillPage` judge non-feed pages and curated YouTube playlists (`list=PL...`) while home feeds and short-video paths still count.
- **Cleaner dock, fullscreen & Windows Lock UX.** Non-modal prompts share one bottom-right Top-Layer dock (never covering top search bars, visible over fullscreen video while L2/blocks/adult-shield exit fullscreen & PiP); 60 continuous seconds of unmuted video past an unanswered L1 card counts as tuning out; the arrival bar offers 3 choices (`One specific thing · A break · Just browsing`); Settings uses a sticky bottom Save bar; and Windows Lock adds a `1 day` option plus non-destructive `Unlock` that keeps 10x Blocker and your data installed.
- **Steadier learning on sparse server traffic.** Partial server rounds wait up to 7 days (`168h`) so early testers pool together, decay scales proportionally on partial rounds, and catalog evolution requires 30 parent showings before breeding new nudge variants.

## What is new in 1.2

- **Name and look.** DriftGuard is now 10x Blocker: a steel gear with “10x” in its hub, followed by BLOCKER (`node tools/logo.js`), and one dark violet theme everywhere, with every text colour at least 4.5:1.
- **Chats are never nudged** (rule-talk). A message list full of avatars looks like a feed to the page-shape model, so these count as purposeful: the meter does not fill, no nudge or question appears, and a resting site stays open there.
  - **Messaging pages:** DMs on Instagram, Facebook, X, Reddit, LinkedIn, TikTok, Snapchat, Pinterest and Bluesky; WhatsApp Web, Telegram, Messenger, Discord, Slack, Teams, Gmail, Google Chat, Outlook and Skype.
  - **Typing into any text box** (6 or more key presses in a 5-second window). A nudge that comes due waits until 20 seconds after the typing stops.
- **The picture shield.** It blurs pictures and videos while the page stays usable: it is not a block.
  - **What gets blurred:**
    - adult sites, recognised by the RTA label or rating tag they publish or by their name, from the first frame, with their videos stopped;
    - posts a site marks NSFW, on any site;
    - the results of a search whose words are plainly adult, on any site's search;
    - any site you choose, with one tap in the popup or in Settings.
  - **SafeSearch stays on.** On Google, Bing and DuckDuckGo it adds the engine's own SafeSearch word to the search address before the results load (`safe=active`, `adlt=strict`, `kp=1`), so the engine's own filter does the judging. If an engine sends the page back without it, that page is blurred instead. It stays on during "Show them". There is no picture-recognition model.
  - **Showing them** takes “I choose to see this” and a “Keep going”.
  - **Getting round it:** pausing does not lift it, and taking a site off your list waits out the cooling-off.
  - **Privacy:** it all happens in the browser, and nothing about it is sent.
  - **Deliberately light.** No picture recognition: feeds are the target, and adult feeds already get nudged like any other. The shield is extra protection for the obvious cases.
- **Private windows work as usual, from memory only.** Browsers run an extension in InPrivate / Incognito only if you allow it on its details page; Settings → Private windows links there.
  - **The same protection:** nudges, sites closed for a while, the picture shield and the block list. A site closed in a normal window stays closed in a private one.
  - **Nothing kept:** its state is held apart from everything saved. It lives in memory and in the browser's session storage, which [Chrome keeps in memory and never writes to disk](https://developer.chrome.com/docs/extensions/reference/api/storage); the worker needs that because the browser stops it when idle. It is never learned from, never in a report, the stats, the history or an export. It is wiped once no private tab it has seen is open and the browser lists no private window, and the browser clears it on quitting anyway.
  - **Not a way round:** only plain numbers that name no site are shared with normal windows: the meter's level, the hour's "Keep going" count and breaks, the day's free time, easing off and the pause. A private window counts the normal windows' nudges and feed time today, so it does not start a fresh ladder. A site closed privately stays closed only in private windows; showing it in a normal window would tell anyone there what was open.
- **Every way to buy time costs time** (rule-hot-wait).
  - **Fixed cooling-off, three presets.** Rules are chosen as a self-contained preset (`Gentle`, `Standard`, or `Strict`), with a fixed 10-minute cooling-off (a saved “none” from 1.1 becomes 10 minutes).
  - **Stepping back in the heat of the moment waits at least an hour.** That means within 15 minutes of a nudge, with a site resting, or with the meter past half on a feed. Calm changes wait the normal 10-minute cooling-off. The two quick pauses a day stay instant, because a small way out keeps the drastic ones (disabling or removing the extension) unattractive.
  - **The setup page, opened again later,** goes through the cooling-off like Settings.
  - **“Reset what it learned” waits too.** “Delete all data” stays instant (a privacy right) and still keeps what you committed to.
- **A goodbye page.** If a copy that learns with a server is removed, the browser opens the server's goodbye page.
  - **One tap says why.** It is anonymous, stored like feedback, and shown in the inbox.
  - **It points to free helplines** ([Find A Helpline](https://findahelpline.com/)) for anyone removing it on a bad day.
- **A quiet Support link.** With a support option set, there is one line on the "All set" screen after setup, shown once, a small "Support ♥" in the popup's corner, and one line at the bottom of Settings.
- **Tell a friend.** A share page with a ready message you can change, and WhatsApp (first), email, Telegram, X, Facebook and "Copy the message". It's reached from "Share" in the popup, the bottom of Settings, the Support page ("Can't pay right now? Telling a friend helps just as much"), and the rare "Is it helping?" card after "Yes". It shares the extension's store page (or `SHARE_URL`), with nothing added to the link and nothing about you; a copy loaded by hand has no Share.
  - **A page inside the extension first, then a card checkout.** The link opens a small page that says what 10x Blocker is and that paying changes nothing, then offers "International" and "From PK". "International" opens the card checkout (`TIP_URL`), where the person types an amount and pays by card, Apple Pay or Google Pay (the browser can fill the card in). "From PK" opens a second view that spells out Pakistan. With a Raast QR set (`TIP_PK_QR`, a picture inside the extension, made with `tools/raast-qr.js` from the QR a bank app gives), it shows the code with three steps: open any bank app, JazzCash or Easypaisa, scan, type an amount in rupees. It's a free, instant bank transfer, with no company in between. The card checkout stays below it for anyone without their phone. Everyone who pays gets the same two-page guide (PDF) to the research behind the nudges: by card it comes with Gumroad's receipt, and after a Raast transfer from "I've sent it: get the guide", which also counts as having supported. Without a QR it offers `TIP_PK_URL` (a checkout in rupees) if set, or else the same card checkout, saying the card is charged in dollars. The person chooses; nothing guesses where they are. Nobody has to copy an account number.
  - **Never before Start,** so starting stays one tap.
  - **Now and then, after a real win: "Is it helping?"** Right after someone picks "Back to …" on a nudge or a closed site, a small card in the corner of the tab they went back to asks, with the real count of times they left a feed. "Yes" offers the Support page and an "I already did"; "Not really" gets a thank-you and no ask. Only after 3 days of use and 10 times away from a feed (10 more each time), 30 days apart, 3 times ever, and never again once they say they have supported, on the card or with "Don't ask me again" on the Support page. 10x Blocker can't see payments, so it takes their word. Never in a private window, while paused, on an easing-off day, with the day's free time used up, on a chat, or while typing.
  - **Never on a nudge, a block, a closed site, the goodbye page or in a private window.** No reminders.
  - **A plain link:** it opens only when clicked, with nothing added to the address, and it needs no new permission.
  - **Tipping changes nothing.** There are no paid perks, because time you can buy would be another way round the rules.
- **When you are annoyed, it eases off instead of being switched off** (rule-ease). Pushback twice in one day makes every nudge gentler until midnight, at most 2 days a week: pausing or loosening a rule within 5 minutes of a nudge. Gentler means:
  - the warm voice;
  - no waits and no typed sentence;
  - a free "Got it";
  - never above level 2;
  - the next nudge only after a full limit.

  Nudges still come, a site you keep returning to still closes, a toast says what changed, and the popup shows it.
- **A pause on the toolbar icon's right-click menu,** right above the browser's own "Remove". It is quicker than switching 10x Blocker off, and still limited: two quick pauses a day, then the cooling-off. While paused the icon shows "II", and the same item reads "Resume 10x Blocker now".
- **"Back to …" you can rely on.**
  - **Only a real destination:** it offers only a tab that still exists and is still on the same site; otherwise the big button is "Close this tab".
  - **A dead target never dismisses the nudge:** if the tab closes after the nudge appears, clicking leaves the nudge (or block) up and turns the button into "Close this tab". Choosing to leave can no longer end with staying.
  - **A clean label in quotes** (`U.cleanTitle`): the tab's current title, without unread counts or site-name endings, cut at a word, and the site's name when there is no real title.
- **"Closed for 10 minutes", in plain words.** The rest screen now:
  - says which rule closed the site ("You came back to it twice this hour after leaving it" or "You kept scrolling past three of its nudges this hour");
  - shows the countdown under "You can open it again in";
  - shows your plan, or, if you never wrote one, asks "A glass of water, a short walk, or a message to someone?". One-tap setup leaves the plan empty, and leaving with nothing to do next is when people go straight back. A site's messages stay open while it is closed, so the message is a real option. A site on your block list does not ask: you chose that one.
  - **At zero it no longer puts the feed back by itself** in front of someone who sat waiting for it. It says the site is open again and asks, with "Back to …" and "Close this tab" first and "Open <site>" last.
- **One daily allowance of free time** (rule-free-time). Every minute handed out outside the rules comes out of your daily feed budget (30 minutes by default):
  - a "Keep going";
  - a break: planned in the popup, from the arrival bar, or from a nudge;
  - a pause;
  - the quiet after "That's wrong";
  - "Show them";
  - opening a closed or blocked site early.

  Each used to be limited on its own while nothing added them up. Once the allowance is used up:
  - no breaks are offered;
  - "Keep going" is 2 minutes with the typed sentence;
  - a pause waits 1 hour, then 2, then 4.

  The popup shows what is left, and it comes back at midnight. Closed loopholes:
  - **The popup's planned break** could be pressed again every time it ended: there was no limit at all.
  - **The arrival bar's breaks,** hopping between sites, gave up to 60 minutes an hour.
  - **A pause every 25 minutes,** asked for again whenever the cooling-off allowed, gave 15 of them.
  - **One "Keep going" cancelled a whole 30-minute closure.** Now it opens the site for that long, and the closure resumes.
  - **Repeating "That's wrong"** bought more quiet each time (10, 20, 30 minutes), then less (10, 5). Now only the first tap in an hour buys quiet, and after two in a day the button is gone on that site until midnight.
  - **Easing off** could be bought with two "That's wrong" taps, and cancelled closures. Now only a pause or a loosening right after a nudge counts, it happens at most 2 days a week, and closures still happen.
  - **Hopping from one feed to the next** started each site's closure at 10 minutes. Now closure lengths grow with closures on any site that day.
  - **A key held down in a comment box** while scrolling counted as "writing". Repeats are ignored now, and real writing means the page stays put.
  - **Tapping "I'm focused" again and again on a feed** taught every site to look less like a feed. Now it counts once per look at a page, a few times a day, and on a known feed it teaches only that site, once a day.
  - **"Delete all data"** reset the day's free time. Now it keeps what has been used.
- **Holds up when things break.** These came from an audit that broke each thing the extension depends on, took screenshots of every screen with nasty data, and hunted silent failures.
  - **An update or switch-off mid-screen** takes everything down at once and unlocks the page, with one line saying why. Before, a closed-site screen stayed up with dead buttons until reload.
  - **Small windows and 200% zoom:** every card fits the window and scrolls inside itself, so no button is out of reach behind a locked page.
  - **"Close this tab" on the last tab of a window** opens a new tab instead of closing the browser.
  - **Feedback the server refuses** (a wrong address answers 404) says "Not sent", never "Sent".
  - **A settings number box left empty or out of range** is refused with a note, instead of quietly becoming the default.
  - **A page that throws the extension's screen away** gets it back.
  - **Honest messages:**
    - "2 more minutes" on a break that already ended says so;
    - "Thanks, it learns from that" only appears when it did;
    - "One specific thing" says that nudges then come sooner.
  - **Your work tab's title** no longer appears as page text in one note.
  - **Urdu and Arabic titles** read in their own direction, while mostly-English text with a few Urdu words stays left to right.
- **Prompts that say who they are from.** The two prompts that go away by themselves now start with “10x Blocker”: the “What’s this visit for?” bar (25 s) and the “is this scrolling on purpose?” question (20 s).

## What is new in 1.1

1.1 is 1.0's learning loop with the tester's measurement and model put back in, plus the response map. It works on day one.

- **Ships trained on your v0.4 runs.** The page-shape model is the v0.4 detector, fitted on the tester's labelled calibration session (Oct 16). `content.js` measures pages exactly as v0.4.3 did, so the model and the recordings stay valid.
  - **On data it was not fitted on:** across 11 days of the tester's recordings (Oct 16–28), it scored AUC 0.87 on the 829 windows the person labelled through later answers.
  - **The 0.90 figure** covers 1,486 windows, but that set includes the calibration windows it was fitted on, so 0.87 is the fair number.
  - **Refits did not beat it.** On those same 829 windows, models refitted on every site except the one being tested scored 0.79, and 0.75 with scroll, key, click or video counts added. The shipped detector saw some of these sites in its calibration session, so the comparison flatters it a little, but nothing refitted did better, so it ships as it is.

  `tools/check_detector.py` reproduces these numbers.
- **Day-one site leanings** for 178 sites plus a few local patterns (course sites, university domains, documentation). Feeds lean towards drift; work tools, references, AI assistants, notebooks and PDF editors lean towards “on purpose”. They fade with your own answers, and the network's learned priors replace them. Google's products are told apart, so Colab, Scholar, Mail and News no longer share one verdict.
- **The response map.** Every nudge falls into one of six contexts: a scroll feed or a video, crossed with three states.
  - **Fresh:** nothing unusual on this site recently.
  - **Habituated:** a nudge here was dismissed or ignored and the scrolling went on.
  - **Came back:** you are back within 30 minutes of leaving on a nudge.

  What you do next is classified by behaviour into one of 10 responses: left, left later, settled, came straight back, moved to another feed, tuned it out, kept going on purpose, made it a break, said it was wrong, pushed back. Each has a rule for what happens next. The extension runs on the map (`extension/src/core/policy.js`), and the same data renders as an Obsidian vault and an interactive graph (see [The response map](#the-response-map)).
- **The habituation fix, straight from your logs.** In the tester logs, “Got it” became a 2-second reflex within two days, followed by more scrolling and another nudge 3 minutes later. A bigger block alone did not help. Now:
  - **Tuning out spends a “Keep going”.** A nudge ignored or dismissed, followed by more feed scrolling within a minute (two 5-second windows with scrolling), spends one (2 per hour). You are told on the page when that happens.
  - **Reloading doesn't help.** Reloading the page brings an unanswered dimmed nudge back.
  - **A quick glance elsewhere isn't leaving.** You count as having left only after a minute away, so flicking to another tab does not erase a tune-out or count as a nudge that worked.
  - **The next nudge on that site has no “Got it”.** You leave, or you spend a “Keep going”.
  - **It switches tactics.** It is a different kind of nudge from the one you tuned out, at level 2 or more, and the page changes if you stay.
  - **Typing to continue.** Tune out twice on a site within 3 hours, and “Keep going” needs a typed sentence. The sentence is always the same, “I choose to keep scrolling”, because the website can watch keystrokes typed into its page.
  - **Rests.** A third tune-out within the hour, or a second quick return, and the site **rests**: 10 minutes, then 20, then 30 within 12 hours. “Back to …” and “Close” stay free; opening it early costs a “Keep going” and the typed sentence.
  - **“That's wrong” is always learned from**, but it is not a free way out:
    - It buys quiet only while a “Keep going” is left, and only on the first tap within the hour on a site (10 minutes). Without that, it only halves the meter, like “Got it”.
    - After two taps in a day on a site, the button is gone there until midnight, so it can't become a loop.
    - On a known feed it counts once a day and only for that site, so excusing a feed takes answers on several days. Image search counts as a known feed, so one tap can't excuse all of google.com.
    - With a learning server set, the tap ends with “Tell us what it got wrong”, which opens 10x Blocker's own small window (never a box on the website, which could watch the keys). Only the words typed are sent, marked as a “That's wrong” note.
  - **Reasons on a video** never say “pictures or video” (a video page always is); they name the video's category first when that is what counted.
  - **Taking its site access away** (Chrome's puzzle-piece menu or the extensions page) is not a way round it on a feed. 10x Blocker still sees the tab's address, so a site that tends to become a feed counts as closed: the tab goes to 10x Blocker's own page with “Back to …”, “Close this tab”, the access back in one click, and opening it for a “Keep going” with the typed sentence. Other sites, and a feed site's messages, are left alone. When the access comes back, waiting tabs return by themselves.
  - **Lock it on (Windows, opt-in, in Settings).** For people who want it strict, at about the level of Cold Turkey's locked blocks. One file, run with the Windows admin password, makes the browser keep 10x Blocker on (it can't be switched off or removed from the extensions page) and switches off private windows, guest windows and new profiles, until a date you choose (1 week or 1 month; longer at any time, never shorter). After the date, the undo file is in Settings once the cooling-off has passed; removing the lock makes the browser take 10x Blocker off too. Only for the copy from the Chrome Web Store or Edge Add-ons. Other browsers aren't covered, and someone with the admin password can always undo it by hand.
  - **Breaks.** “Make it a break” from a nudge is offered only on a fresh site, and is free once an hour. Another break costs a “Keep going”. Breaks you plan when you arrive are not limited.
- **New ways to step in.**
  - **After-effects** if you stay after a nudge: the page goes grey, or new posts and recommendations blur as they appear. Which one, if any, is learned per context like the rest of the nudge.
  - **Rest blocks:** a site you keep coming back to rests for a while (weak lockout with growing durations).
  - **Your block list:** sites blocked outright; adding one is instant, removing one waits out the cooling-off.
- **It learns per context, in the field.** The nudge chooser keeps its beliefs per context, on the device and, if sharing is on, across everyone. Each nudge chosen at random for the report carries its context code. The network can learn, for example, that a breathing pause beats a check-in card for people who have been tuning nudges out. The map's starting beliefs fade as those results arrive.
- **Steadier learning across everyone.**
  - **Class-balanced.** Answers mostly come from pages 10x Blocker flagged, and a long scroll produces many “feed” answers, so a plain average kept pushing the shared model towards flagging more. Now each class counts half.
  - **A step needs a real signal.** The server only moves the shared model when a batch of updates shows one. Each report's noise is known exactly, so the batch is tested against pure noise. Without that test, a model updated every few reports wanders on the noise.
  - **Three new canaries:** the typical feed, short-video feed and work page from the recordings. They make the server refuse a step once everyday pages start coming out wrong, not only extreme ones.
- **One tap to start.** Setup is one button, with the rules folded away, and one line under it saying what is sent.

  Either way, each old answer is learned with the page shape of the minute before it, and the same history is never learned twice.
- **Tools.**
  - `node sim/replay.js windows.json feedback.json` runs any v0.4 recording through this build and reports what it would have done.
  - `python3 tools/check_detector.py windows.json feedback.json` checks the model against a recording.
  - `node tools/map-export.js` regenerates the map.

## Install the extension (developer mode)

1. Unzip `10x-blocker-chrome-v1.5.0.zip`.
2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the unzipped folder (the one with `manifest.json`).
4. The setup page opens. Press the start button. The rules are folded away and can be changed later.
5. Refresh tabs that were already open. Pin the icon.


## Run your own learning server

The server is one Node file with no dependencies. **For a real deployment, follow [DEPLOY.md](DEPLOY.md):** `compose.yaml` runs it in Docker behind Caddy, which handles HTTPS, with restarts, health checks, log limits and daily backups. Setup takes about 15 minutes on a small VPS. For a quick local try:

```sh
node server/server.js                       # http://localhost:8787
```

It is built to run unattended:
- **Requests:** no request can crash it, and malformed, slow or oversized requests are refused.
- **Saving:** the state is written atomically, with a dated backup each day. A corrupt state file at start is set aside and the newest backup loaded instead.
- **Restarts:** `docker stop` saves before exiting, and a crash or reboot brings it back from the last save.
- **Outages:** if it is down, devices carry on by themselves and retry with a growing, randomised wait.

DEPLOY.md lists what was tested in a real container.

The server's address is fixed in `extension/config.js` (`DEFAULT_SERVER`). No screen can change it.

| Environment variable | Default | Meaning |
|---|---|---|
| `PORT`, `HOST` | 8787, 0.0.0.0 | |
| `DATA_DIR` | `server/data` | where `state.json` and `backups/` live |
| `MIN_REPORTS` | 10 | a round closes at this many reports… |
| `MAX_ROUND_HOURS` | 168 | …or after this long (7 days) |
| `MIN_GRADIENTS` | 20 | model updates are first checked at this many (they carry over between rounds); a step still needs a clear signal |
| `REPORTS_PER_DAY` | 10 | per network address (IPv6: per /64), counted in memory only |
| `PER_ROUND_PER_ADDRESS` | 2 | no address gets more than this many reports into one round |
| `TRUST_PROXY` | 0 | how many reverse proxies are in front (`1` behind Caddy or nginx); the client address is read from the right end of `X-Forwarded-For`, the part a client cannot forge |
| `ADMIN_TOKEN` | none | enables `POST /v1/admin/close` and `GET /v1/admin/feedback`; at least 24 characters |
| `BACKUP_DAYS` | 14 | daily backups kept |
| `FEEDBACK_PER_DAY` | 5 | feedback messages accepted per network address per day (refused tries count too) |
| `FEEDBACK_KEEP` | 5000 | newest feedback messages kept; older ones are dropped |
| `CONTACT_EMAIL` | none | shown as a contact in the public page's privacy policy |
| `STORE_URL` | none | the extension's store page, for “Add it again” on the goodbye page (https only) |

Pages: `GET /` (also `/privacy`) is the public page: what the server is, live numbers, how it learns and the privacy policy, with no script. `GET /admin` is the feedback inbox: it asks for the admin token, keeps it in the tab's memory only, and shows the feedback (searchable), why people removed it, and the learning log. `GET /bye` is the goodbye page the browser opens on removal; its reasons are a plain form (`POST /bye`, same-origin only, 3 a day per network), and `GET /v1/admin/goodbyes` reads them with the admin token.

Endpoints: `GET /v1/bundle`, `POST /v1/report`, `POST /v1/feedback` (the popup's suggestion box), `GET /v1/stats` (public numbers and the change log), `GET /health` (503 if saving has failed for 5 minutes), and with the admin token `POST /v1/admin/close` and `GET /v1/admin/feedback` (add `?format=text` for plain text). 1.1 uses report schema 3 (it refuses the earlier formats, which carried server-chosen numbers) and feature schema `fs2`. A server that finds a 1.0 state (`fs1`) keeps it aside as `state.fs1.json` and starts fresh, because that state holds a model on another scale.

## Privacy: exactly what can leave the browser

What each learning option sends:
- It downloads the shared model every 6 hours. Once setup is done it sends, with no switch to turn it off, at most one report a day, covering your answers since the last one, at a random time in the first hours after midnight.

A report has:
- no account, no device id, no URLs, no names of sites you visited, no page content and no times;
- no number the server chose, so a server cannot hand each person a unique version number and recognise their reports.

It contains only these fields:

```json
{"schema":4,"client":"1.5.0","g":[0.41,-0.9,0.33,0.2,-0.6],"s":[[38,1],[4,0],[90,0],[121,2],[7,0]],"sv":2,"e":[[61,1,0,1],[187,2,1,0]],"c":[[0,0,3,2,0],[2,2,1,0,1]],"a":7}
```

A report is built once a day, with all its noise drawn once. If sending fails, the same bytes are tried again later, never a newly noised copy, because averaging many copies would wash the noise out. The answers it covers are taken out of the running total when it is built, so no answer is in two reports.

- **`g`: the model update.** 5 numbers: the average direction your answers since the last report would move the shared model (each kind of answer, “feed” and “not a feed”, counts half).
  - It is clipped to length 1, then Gaussian noise with SD 0.5 is added to each number. That is ε ≈ 24 (δ = 10⁻⁵) per report: a weak formal guarantee, chosen on purpose, because these 5 numbers name no site and stronger noise meant the shared model needed about 1,000 people to improve.
  - It is `null` until you have given 5 answers since the last report, so whether it is present says whether you answered at least 5 times.
- **`s`: five site facts.** Each site is picked at random from a fixed public list of 149 sites (`src/core/sites.js`), whether you visited it or not.
  - The answer is one of “not visited”, “mostly on purpose” or “mostly drifting”.
  - The true answer is sent with probability 0.75, otherwise a random other one. That is randomised response with ε = ln 6 ≈ 1.8.
  - Sensitive categories are left out of the list.
- **`e`: nudge results.** Up to 4, and only for nudges that were picked at random (15% of them). Each gives:
  - which nudge it was, as its number among the 405 combinations in the fixed gene lists (the same for everyone, not a server-assigned id);
  - the level;
  - one of 6 coarse contexts (scroll feed or video, crossed with fresh, habituated or came back);
  - whether it worked.

  Only the “worked” bit is randomised: it is flipped with probability 0.25 (ε = ln 3 ≈ 1.1 each). The nudge, level and context, and how many results there are, are sent as they are. They are coarse, but no ε covers them. They say nothing about which site, or when.
- **`c`: plain counts for the day.** Rows of rough kind of page (cards, video, one big picture, text, other), rough kind of site (known feed, known work site, other), then nudges shown, left and called wrong, each capped at 50. Not randomised, and never which site. This is how false alarms show up in the inbox.
- **`a`:** roughly how long it has been installed (under a day, a week, a month, or longer).
- **`sv`, `client`:** the site list's version and 10x Blocker's version.

The noise is applied on the device, so it holds even if the server is hostile. The privacy budgets add up across days.

**The goodbye page.** With learning on and a server set, the extension tells the browser which page to open if it is removed: `<server>/bye?v=<version>&d=<0|1|7|30>` (installed for under a day, a week, a month, or longer). Nothing else is in it. A reason tapped there is stored like feedback.

**Feedback is separate from reports.** The popup has a box for suggestions or complaints. Its text is sent only when you press send, whatever the learning option, to the same server, as written and with no privacy noise. The box says so when you start typing. It carries the text and 10x Blocker's version, nothing else. The server keeps it with the time to the hour, never in logs or public pages, and only the admin token can read it. A message that cannot be sent yet waits on the device (at most 10) and is retried with the same backoff as reports.

The server sees your IP address when a report arrives, as with any web request. It is never written to disk, and Caddy's access log is off in the shipped setup. Rate limiting hashes each address (for IPv6, its /64 network) with a random salt that lives only in memory and is replaced daily. Reports are validated strictly: exact fields, value ranges, and a length check that an honest clipped-plus-noised update fails with probability below 1 in 100,000.

On your device, the content script reads:
- counts: scrolls, clicks and key presses (and how many of those were in a text box), never which keys;
- whether the page is a messaging page (from the address, against a fixed list; only the yes/no leaves the script);
- for the picture shield: the page's rating tags and the site's name (worked out in the page, never sent);
- the page's layout on screen, checking whether text is present by its length only;
- the hostname;
- the page's address, only to notice when it changes;
- where you came from, only as “search engine”, “same site” or “elsewhere”;
- on YouTube watch pages, the video id from the address and the category from the page's metadata.

Only the hostname, the counts, the layout numbers, the referrer kind, the messaging yes/no and the category word (from YouTube's fixed list) leave the page script, and they go only to 10x Blocker's own background worker.

The text 10x Blocker puts on a page is drawn so the website's scripts cannot search it: the title of your other tab on “Back to …”, and your plan. A closed shadow root alone does not stop `window.find()`. A page can still tell that 10x Blocker is showing something.

The pages inside the extension (settings, map, transparency) load nothing from the network.

On the server, browsers may post reports only from an extension's origin, so a website cannot make its visitors' browsers send reports.

## The response map

`src/core/policy.js` holds the map as data:

| What it holds | How many |
|---|---|
| Situations 10x Blocker can recognise | 17 |
| Contexts it learns in, each with starting beliefs | 6 |
| Nudges and blocks: messages, after-effects, ways out, friction, blocks, commitments | 28 |
| Responses, told apart by behaviour | 10 |
| Rules for what happens next | 21 |
| Evidence notes from the tester logs | 12 |
| Research notes, linked to the papers | 13 |

The extension runs on it, and `node tools/map-export.js map` renders it three ways:

- **`map/10x Blocker map/`** is an Obsidian vault. Open the folder as a vault.
  - One note per node, with `[[links]]`.
  - The graph view is coloured by type.
  - `10x Blocker map.canvas` lays out situation → context → nudge or block → response → rule.
- **`map/index.html`** is the same map as an interactive page: a graph or flow view, filters, search and the notes.

What the tester logs said (one person, Oct 16–28 2026, 133 nudges, from `sim/replay.js`):
- **“Got it” became a reflex.** It was tapped 102 times, a median of 2.0 s after the nudge appeared, and 75% of the time within 3 s.
  - In 88% of cases the person was still on the site 20 s to 3 min later.
  - The next nudge there came a median 3.1 min later.
  - 60 of the 102 led to another nudge on that site within 10 minutes.
- **“Close this tab” worked, for a while.** The person left in 12 of 14 cases, and the next nudge there came a median 69 min later. But 5 of the 12 were back on the site 5–30 minutes later.
- **The same card wore out in two days.** There were 12 closes on Oct 20, then 0–1 a day, while “Got it” ran at 3 to 27 a day.
- **A bigger block alone did not help.** The full-screen lock ended in a close 9% of the time (10 of 111), against 18% for the corner card (4 of 22).
- **The first nudge of a visit works best.** Closes came a median 3.0 min into a visit; “Got it” came at 6.8 min.
- **False alarms were on tools.** 2 of the 6 “That's wrong” were on AI chats, 1 on a notebook tool and 3 on videos.

## Why these nudges (the receipts)

- **Friction plus a clear way out:** one sec, a self-nudge app, cut target-app openings by 57% over 6 weeks (280 participants). In its online experiment the option to dismiss had the strongest effect and a delay helped, while a deliberation message alone did not. So 10x Blocker's healthy button is first and never delayed.
- **Habituation is the enemy, and variation fights it:** attention to a repeated warning collapses quickly. Warnings that change their look hold attention longer, in the brain and in the field. Hence “never the same nudge twice” after a tune-out.
- **Lockouts work, hard ones hurt:** in GoalKeeper, a warning dialog cut weekday use by about 32 min/day (not significant). A lockout with growing durations cut about 50 min/day. A lockout until midnight cut about 74 min/day but caused the most frustration, and the growing lockout was the one people preferred. So 10x Blocker's rest block grows (10, 20, 30 minutes) and always keeps an honest way out.
- **Change the page, not just the message:** removing the Facebook feed helped people stay on task. Recommendations and autoplay are what YouTube users say take control away from them. A grey screen reduced problematic phone use. Hence the blur and grey after-effects.
- **People want help limiting themselves:** in a large field experiment, letting people set limits on their future use reduced social media use, and the authors attribute 31% of it to self-control problems. Hence the budgets, the block list and the cooling-off.
- **If-then plans:** implementation intentions (“when X, I will Y”) are one of the best-studied ways to act on an intention. Hence “your plan” on every nudge and the intent question on arrival.
- **No guilt trips:** controlling language triggers reactance, so the copy leaves the choice with you. After a pushback, the warm voice is used on that site for the rest of the day, without new countdowns.
- **Learning what works for whom, and when:** just-in-time adaptive interventions. The 15% random picks are a micro-randomised trial, with context as the tailoring variable. The privacy and learning machinery comes from randomised response (RAPPOR), DP federated averaging, and coordinate-wise trimmed means.

## Does it work?

### On the real recordings

`node sim/replay.js` ran the tester's recordings (19,451 windows over 11 days, Oct 16–28) through this build's actual code. Sites were grouped by the person's own explicit answers: 12 work sites, 8 feed sites. Sessions are visits to one site with no gap over 5 minutes. Work sessions count if they lasted at least 2 minutes, feed sessions if they lasted at least 6.

| | v0.4 as it ran | 1.1, page shape only | 1.1 on day one (shape + site leanings) | 1.1 learning from the answers as they came | 1.1 on day one, never answering |
|---|---|---|---|---|---|
| Work sessions that got a nudge | 3 of 43 (7%) | 2 of 43 (5%) | 0 of 43 | 0 of 43 | 0 of 43 |
| Feed sessions that got a nudge | 32 of 61 (52%) | 38 of 61 (62%) | 46 of 61 (75%) | 47 of 61 (77%) | 44 of 61 (72%) |
| First nudge, minutes into a feed session (median) | 4.0 | 5.2 | 3.3 | 2.2 | 3.3 |
| Nudges per day | 12.1 | 12.6 | 17.3 | 18.1 | 19.7 |
| Rest blocks in 11 days | | 2 | 10 | 11 | 11 |

The replay does not know how the person would have reacted, so it compares when nudges would fire, not what they would achieve. It assumes one of two reactions after each replayed nudge:
- **The cheapest way to carry on** (all but the last column): “Got it” where offered, else “Keep going” while one is left, else “That's wrong”.
- **Never answering at all** (last column): like leaving the corner card alone, or reloading the page.

Both are worst cases for the rules: in them the person never stops. That is why 1.1 nudges more often than v0.4 ran (17–20 a day against 12). Someone who closes the tab on a nudge gets far fewer. In the learning column, each answer only affects what comes after it.

Ignoring nudges now escalates like dismissing them. Before this fix, never answering kept every nudge in the “fresh” context and never rested a site.

### In a simulated population

`sim/simulate.js` simulates 1,000 people of four kinds over 30 days, browsing eight kinds of pages. Every decision runs through the real extension and server code.
- **Recorded shapes:** in the main world, page shapes are the mean and spread of each page type in the tester's recordings.
- **Starting model wrong:** the `--world shifted` world makes page shapes differ from what the built-in model assumes.
- **Responses are assumed:** how each kind of person responds to each nudge in each context is an assumption. The main ones are that a repeated check-in card wears out, changing the page helps after a tune-out, and “Back to …” helps after a return.
- **Repeat nudges:** a drift visit gets a nudge at 5 minutes and another every 2.5 minutes while the person stays, so many later nudges land in a “habituated” context, as in the tester's logs.
- **The server runs as shipped:** reports arrive through the day, rounds close every 10 reports, and the shared model only steps when a batch shows a clear signal.

![results](sim/results.png)

| | Page shapes as recorded | Starting model wrong (`--world shifted`) |
|---|---|---|
| Shared model, day 0 → day 30 (balanced accuracy) | 67.7% → 67.8% | 66.0% → 74.1% |
| Best a single refitted shared model could do | 66.2% | 79.7% |
| Shared model + your personal layer, day 30 | 79.5% | 82.7% |
| Someone installing on day 20, on their first day | 73.3% (first users: 71.3%) | 77.4% (first users: 68.8%) |
| Wrong nudges per person-day | 1.63 → 1.03 | 1.84 → 1.02 |
| Drift minutes it missed per person-day | 4.8 → 5.0 | 2.4 → 2.9 |
| Nudges that worked, first 3 days → last 5: response map and per-context chooser | 43.5% → 48.1% | 43.2% → 48.0% |
| Same, with one belief for every context and no map rules (the 1.0 chooser) | 39.8% → 45.0% | |
| Same, random nudge (control group, last 5 days) | 45.8% | 44.8% |
| Effort | about 7.6 answers a day, mostly taps on nudges; under 1 question a day | 7.7 answers, 0.6 questions |

How to read this:
- **The shipped model already sits at what a shared model can reach.** With page shapes like the recorded ones, no refit beats it, so the shared model barely moves. The gains come from:
  - your personal layer: about 71% on a first day, about 80% by day 30;
  - the network's site priors: someone installing on day 20 starts 2 points ahead.
- **When the starting model is wrong, the network fixes it.** In that world the shared model climbs 8 points and newcomers start 8.6 points ahead of the first users. That is slower than before the signal test (which reached 77.5%), the price of not letting the model wander on noise.
- **The response map pays off early.** In the first days, 43.5% of nudges worked with the map against 39.8% with the 1.0 chooser. By day 30 it is 48.1% against 45.0%. The random control group ended at 45.8%, so the gain from smarter choosing is a few points, under these assumptions.
- **Under stress** (recorded shapes, day 30, from 67.7%):
  - no privacy noise: 67.4%; double the noise: 68.9%;
  - only 200 people: 68.1% (from 65.5% in that run);
  - 10% of reports from attackers sending huge updates: 67.4%, because the length check refuses them;
  - careful attackers who stay inside every bound: 61.7% at 5% and 62.3% at 10% before the typical-page canaries freeze the model. With a plain average instead of the trimmed mean, 5% of them reach 62.5%.

    Because honest updates carry almost no signal here, a steady bias is the clearest signal in a batch. So even 5% of attackers get a few steps through.

  Personal layers stay at 78–81% in every run.
- **Simulation, not proof.** The people in it are invented. The replay above is the real-data check.

### Tests

The tests run in Node and in real Chromium:
- **`npm test`:** 76 unit tests (57 core, 11 server, 8 robustness). They cover:
  - the core and the server;
  - the response map: consistency, classification, the rules and rest blocks;
  - the bypass paths: ignoring a nudge, “That's wrong” without a “Keep going”, the break budget, the typed sentence, a trailing dot on a blocked host, a hostile catalog;
  - the per-context chooser, the class-balanced gradient, the migration, one-tap learning and the map export;
  - the retry back-off, the privacy accounting, and the report format with no server-chosen numbers;
  - the server's signal test: 30 simulated days of pure-noise reports in rounds of 10 moved the model 0.000.

  Seven of the tests attack a real server process with:
  - a malformed URL, and oversized and stalled requests;
  - forged `X-Forwarded-For` entries;
  - a website trying to post reports;
  - one network trying to fill a round;
  - a SIGTERM, and a corrupt state file at start;
  - `kill -9` at random moments under load.
- **`npm run audit`:** full UI checks in real Chromium, plus checks on real websites (`--no-web` skips the websites).
  - **The extension's own screens:** every onboarding path, every setting (applied at once or waiting out the cooling-off), every popup button, every nudge kind × big button × level, every button on a nudge and its effect, both blocks, the intent bar, the quick question and the end of a break.
  - **The ways round the rules:** loosening in the heat of the moment, the setup page again, and reset.
  - **Chats and typing:** a messaging page, a resting site's messages, and a nudge held until the typing stops.
  - **The picture shield:** rating tag, adult name from the first frame, NSFW-marked posts, the popup's one tap, "Show them", and pause.
  - **The goodbye page.**
  - **The Support link:** nothing without an address; before and after Start; never asked twice; the exact address opened, with nothing added; no link in a private window; an address that is not plain https refused. With a rupee checkout set too: the page loads nothing from the network, both links go to exactly the addresses set, a link that is not plain https is never offered, and it fits a tiny window. This part runs two more browsers with the link switched on.
  - **Private windows:** a real nudge from the meter with nothing saved or learned, "Keep going" drawing on the same hour and free time, closures in both directions, "Show them", the shield, the block list, and the wipe when the last private tab closes.
  - **Easing off and the icon pause:** two pushbacks ease off and say so; the menu pauses, resumes and counts.
  - **"Back to …":** messy and missing titles, and the tab closed or moved on before or after the nudge, on nudges and rest blocks.
  - **Breakage:** a refusing server, empty number boxes, the last tab in a window, a page deleting the extension's screen, an ended break, a too-late answer, 200% zoom, and the extension reloaded mid-screen.
  - **Cheating:**
    - pressing the planned break again and again;
    - the arrival bar once free time is gone;
    - "Keep going" and pausing after that;
    - "I'm focused" spam;
    - a closed site opened early;
    - a key held down while scrolling.
  - **On YouTube, Reddit, Instagram, TikTok, Facebook, Twitch and Pinterest:** the typed sentence, plus no false alarm from the shield.

  `--no-web` skips the websites.
- **`npm run visual`:** photographs every on-page screen with nasty data at three window sizes (wide, small, 200% zoom). The data is a very long site name, a messy Urdu + emoji tab title and a mixed Urdu/English plan. It covers:
  - every on-page screen, the popup, settings, setup, the Privacy page and the goodbye page;
  - a page whose security policy forbids inline styles.

  It also flags anything that runs off the screen. The output is contact sheets for a person to look at (`VISUAL_OUT`).
- **`npm run e2e`:** 46 checks in real Chromium:
  - setup;
  - sensing on a fake feed with the v0.4.3 measurement;
  - the nudge ladder, and a reload that brings back an unanswered dimmed nudge;
  - “Got it” followed by scrolling, which is caught, spends a “Keep going” and makes the next nudge a different kind with an after-effect and no “Got it”;
  - blur and grey;
  - a rest block and the block list;
  - “Back to …”;
  - settings friction;
  - a first start over v0.4.3 storage, which learns from the old answers and then frees the space;
  - storage in use stays small, under 1 MB, after all of the above;
  - a report to a local server, and the transparency page;
  - the server going down: the device waits before trying again instead of retrying every minute, and a report that did not get through is retried byte for byte.

## Honest limits

- **One tester's data.** The model and the evidence come from one person over 11 days. They show what can happen, not how often it happens to everyone. The network is what turns this into everyone's data.
- **The on-page UI was tested in real Chromium on synthetic pages.** The measurement is v0.4.3's, which ran on the tester's real browsing, including YouTube categories (571 windows). The new after-effects and blocks have not met real sites yet:
  - Blur works on whatever 10x Blocker recognises as a feed card.
  - Grey covers the whole page.
- **Single videos are a judgment call.** Page shape flags a playing video about half the time, whatever it is. The category, your site answers and the time of day decide. Expect a few “That's wrong” on lectures without a category.
- **One tap is generous on unknown sites.** On a site with no positive leaning, one “That's wrong” moves its score below the line. A new feed nobody listed could be excused that way; “I'm drifting” in the popup moves it back.
- **Firm by design.** Someone who carries on past every nudge gets a level-2 nudge every few minutes and, eventually, a rest. In the replay that was 17–20 nudges a day for a person who never stops. Gentle mode dims after two corner cards an hour and closes a site after four tune-outs or three returns; your own block list still applies. Quick pauses (2 a day) and planned breaks are the honest ways out.
- **Friction, not enforcement.** Anyone can remove an extension.
- **Pages can tell 10x Blocker is there.** A website cannot read 10x Blocker's text or drive its buttons. It can notice 10x Blocker's element on the page, the scroll lock and the timing of nudges.
- **Not covered:** desktop Chrome and Edge only (tested in Chromium). Phones, native apps and PDFs aren't covered.
- **Trade-off on known feeds.** Because “That's wrong” on a known feed now counts once a day and only for that site, people who use a known feed for work get false nudges there for longer. In simulation that cost about 0.3 extra false nudges per person-day by day 30. “One specific thing” on arrival is the quicker way out for a legitimate visit.
- **The network:** in simulation, 5% of reports from careful attackers lowered the shared model by about 6 points before the canaries froze it, and newcomers then start a few points lower. Personal layers are not affected. Against one person posing as many, the only defences are limits per network address (10 reports a day, 2 per round by default) and the trimmed mean; someone with many addresses gets around them. Users who share one address (a university, a mobile carrier's NAT) also share its limit, so raise `REPORTS_PER_DAY` if many of yours do. The privacy budget is meaningful, not tiny: about ε 24.4 + 1.8 + 1.1 per reported nudge per day, and the nudge types, levels and situations in a report are sent as they are.

## For developers

```
extension/      the Chrome/Edge extension (Manifest V3, no build step)
  src/core/     all decision logic, shared with the server and the simulator, unit-tested in Node
    model.js    the score: shared model (the v0.4 detector) + personal layer + site/category/time + priors + intent; canaries
    policy.js   the response map: situations, contexts, nudges and blocks, responses, rules, beliefs, evidence; context, plan, classify
    meter.js    the drift meter, the nudge ladder, and the map's rules (tune-outs, returns, rests, the "Keep going" budget)
    bandit.js   factored Thompson sampling over nudge genes, per context; the 15% random slice
    nudges.js   genes (kind, tone, delay, big button, after-effect), all wording, rendering
    learner.js  labels, online learning, one-tap corrections, the class-balanced shared-model gradient, when to ask
    commit.js   settings friction, the block list, pauses, intents, planned breaks
    privacy.js  report building, clipping, noise, randomised response, validation
    sites.js    the public site list and the day-one leanings
    migrate.js  v0.4 history -> training examples
  background.js orchestration; content.js measuring (v0.4.3 definitions) + on-page UI; popup/options/onboarding/transparency pages
server/         core.js (aggregation, robust model steps, priors, per-context nudge results, evolution) + server.js (HTTP, storage)
sim/            simulate.js (--world real|shifted|base, --flat), experiments.sh, plot.py, replay.js (real recordings)
tools/          map-export.js + map-page.html (vault, canvas, graph.json, page), check_detector.py
map/            the exported map
test/           unit (node --test) and e2e (Playwright, real Chromium; DG_V0_WINDOWS / DG_V0_FEEDBACK to import real exports)
```

`npm test` · `npm run e2e` · `npm run server` · `npm run experiments` · `npm run replay -- <windows.json> <feedback.json>` · `npm run map`

**Logo:** `node tools/logo.js` draws the logo as SVG (`extension/icons/mark.svg`, `mark-16.svg`, `logo.svg`, and `server/brand.js` for the server's pages); then `powershell -File tools/logo-png.ps1` (Windows, uses Edge) renders the extension's PNG icons and `brand/mark-1024.png` (app icon) and `brand/logo.png` (lockup). The theme is one dark violet palette: `extension/styles.css`, the nudge CSS at the end of `extension/content.js`, and `server/pages.js`.

## Sources

- [Grüning, Riedel & Lorenz-Spreen, *Directing smartphone use through the self-nudge app one sec*, PNAS 2023](https://doi.org/10.1073/pnas.2213114120)
- [Anderson, Kirwan, Jenkins, Eargle, Howard & Vance, *How polymorphic warnings reduce habituation in the brain*, CHI 2015](https://doi.org/10.1145/2702123.2702322)
- [Vance, Jenkins, Anderson, Bjornn & Kirwan, *Tuning out security warnings: a longitudinal examination of habituation*, MIS Quarterly 2018](https://doi.org/10.25300/MISQ/2018/14124)
- [Kim, Jung, Ko & Lee, *GoalKeeper: exploring interaction lockout mechanisms for regulating smartphone use*, IMWUT 2019](https://doi.org/10.1145/3314403)
- [Lyngs et al., *“I just want to hack myself to not get distracted”: evaluating design interventions for self-control on Facebook*, CHI 2020](https://doi.org/10.1145/3313831.3376672)
- [Lukoff et al., *How the design of YouTube influences user sense of agency*, CHI 2021](https://doi.org/10.1145/3411764.3445467)
- [Holte, Giesen & Ferraro, *Color me calm: grayscale phone setting reduces anxiety and problematic smartphone use*, Current Psychology 2023](https://doi.org/10.1007/s12144-021-02020-y)
- [Allcott, Gentzkow & Song, *Digital Addiction*, American Economic Review 2022](https://doi.org/10.1257/aer.20210867)
- [Gollwitzer & Sheeran, *Implementation intentions and goal achievement: a meta-analysis*, 2006](https://doi.org/10.1016/S0065-2601(06)38002-1)
- [Steindl et al., *Understanding psychological reactance*, Zeitschrift für Psychologie 2015](https://doi.org/10.1027/2151-2604/a000222)
- [Lyngs et al., *Self-Control in Cyberspace: Applying Dual Systems Theory to a Review of Digital Self-Control Tools*, CHI 2019](https://doi.org/10.1145/3290605.3300361)
- [Nahum-Shani et al., *Just-in-Time Adaptive Interventions (JITAIs) in Mobile Health*, 2018](https://doi.org/10.1007/s12160-016-9830-8)
- [Klasnja et al., *Microrandomized trials*, Health Psychology 2015](https://doi.org/10.1037/hea0000305)
- [Erlingsson, Pihur & Korolova, *RAPPOR*, 2014](https://arxiv.org/pdf/1407.6981)
- [McMahan et al., *Learning Differentially Private Recurrent Language Models*, 2018](https://arxiv.org/pdf/1710.06963)
- [Yin et al., *Byzantine-Robust Distributed Learning: Towards Optimal Statistical Rates*, ICML 2018](https://proceedings.mlr.press/v80/yin18a.html)
