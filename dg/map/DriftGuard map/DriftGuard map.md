---
tags: [home]
---

# DriftGuard map

How DriftGuard reads a situation, which of its nudges and blocks it tries, how it tells your responses apart, and what it does next. The extension runs on the same data (`extension/src/core/policy.js`), so this map is what the code does.

Open the graph view (colours by type) or the canvas **DriftGuard map** for the left-to-right flow: situation, context, nudge or block, response, rule.

## Situations

- [[Endless feed of posts]]: Cards flowing past, new ones loading, little to read.
- [[Short-video feed]]: Shorts, Reels, TikTok: one clip after another.
- [[Image grid]]: Pinterest, image search, shopping thumbnails.
- [[Video after video]]: Home page, sidebar, autoplay: the rabbit hole.
- [[One long video]]: A lecture and a film look the same to page shape.
- [[News scroll]]: Headline after headline, refreshing for more.
- [[Shopping browse]]: Product grid after product grid.
- [[Work that looks like a feed]]: PDF previews, notebooks, AI chats, search results.
- [[A planned break]]: You said "a 10-minute break" on arrival.
- [[Came for one thing]]: You said "one specific thing" on arrival.
- [[Over the daily budget]]: More feed time today than you allowed yourself.
- [[Late at night]]: Some people drift more after dark.
- [[Back right after leaving]]: You closed it, and 10 minutes later you are back.
- [[Tuning nudges out]]: "Got it" in two seconds, or no answer at all, then more scrolling.
- [[A site on your own block list]]: Sites you never want to drift on.
- [[Chatting or writing]]: DMs on a feed site, WhatsApp Web, Discord, email, or typing into any text box.
- [[Adult pictures]]: An adult site, or a post a site marks NSFW.

## Contexts

- [[Scroll feed, fresh]]: A feed, and nothing unusual on this site recently.
- [[Scroll feed, habituated]]: A nudge here was dismissed or ignored and the scrolling went on.
- [[Scroll feed, came back]]: Back on this site within 30 minutes of leaving it on a nudge.
- [[Video, fresh]]: A video playing for most of the last minute; nothing unusual recently.
- [[Video, habituated]]: A nudge on this video site was dismissed and watching went on.
- [[Video, came back]]: Back on the video site within 30 minutes of leaving it on a nudge.

## Nudges and blocks

- [[Check-in card]]: "9 minutes of scrolling" with your time on the feed.
- [[Your numbers]]: "21 screens in 6 minutes": the scroll made visible.
- [[What did you come for|What did you come for?]]: Three chips: got it, this is a break, nothing really.
- [[One breath]]: A 5-second breathing circle before the other buttons work.
- [[Future you]]: "You, an hour from now: glad you kept scrolling?"
- [[Tone warm, plain or direct|Tone: warm, plain or direct]]: The same nudge in three voices.
- [[Delay on the other buttons]]: 0, 3 or 6 seconds before "Got it" and "Keep going" work.
- [[Colour off]]: If you stay, the page turns grey for a while.
- [[Blur what is next]]: If you stay, new posts and recommendations blur as they appear.
- [[Page left as it is]]: If you stay, nothing changes.
- [[Close this tab]]: The big button. Never waits.
- [[Back to ...]]: Switches to the tab you were working in.
- [[Make it a 5-minute break]]: Turns drifting into a bounded, planned break.
- [[Keep going]]: 5 minutes, 2 per hour, with a growing countdown.
- [[That's wrong]]: Teaches 10x Blocker that this is not a feed for you.
- [[Dim and pause]]: Level 2: page dimmed, scrolling paused, video paused.
- [[Growing countdowns]]: "Keep going" waits 10, 20, 40, then 60 seconds.
- [[No Got it|No "Got it"]]: After tuning out: leave, or spend a "Keep going".
- [[Type to continue]]: Level 3: "Keep going" asks you to type a short sentence.
- [[Closed for a while]]: The site closes for 10, then 20, then 30 minutes.
- [[Your block list]]: Sites blocked outright, by your own choice.
- [[What's this visit for|What's this visit for?]]: One tap on arrival: one thing, a break, just browsing.
- [[Your plan]]: "When 10x Blocker taps me on the shoulder, I will..."
- [[Cooling-off]]: Laxer settings wait 10 minutes to 24 hours.
- [[Picture shield]]: Pictures and videos blurred, the page still usable.
- [[Daily feed budget]]: Past it, nudges come faster and ask why.
- [[Break is over]]: A gentle stop when a planned break ends.
- [[Is this on purpose|Is this on purpose?]]: One-tap question, only when 10x Blocker is unsure.

## Responses

- [[Left]]: Left the site within 90 seconds and stayed away.
- [[Left later]]: Stayed a while, then left within 10 minutes.
- [[Settled]]: Stayed, but stopped scrolling a feed.
- [[Came straight back]]: Left, and back on the site within 10 minutes.
- [[Moved to another feed]]: Left, and drifting on a different site within 5 minutes.
- [[Tuned it out]]: "Got it" (or nothing), and the scrolling went on.
- [[Kept going on purpose]]: Spent a "Keep going".
- [[Made it a break]]: Turned the moment into a planned break.
- [[Said it was wrong]]: Tapped "That's wrong": this is not a feed for them.
- [[Pushed back]]: Paused 10x Blocker or loosened a setting within 5 minutes.

## Rules

- [[After tuning out switch|After tuning out: switch]]: Different kind, level 2, page changes if you stay.
- [[No free dismiss after a tune-out or a return]]: "Got it" disappears in habituated and came-back contexts.
- [[Ignoring or dismissing, then scrolling, spends a Keep going|Ignoring or dismissing, then scrolling, spends a "Keep going"]]: Within a minute of a nudge or of "Got it", more feed = one "Keep going" used.
- [[Tuned out twice type to continue|Tuned out twice: type to continue]]: Two tune-outs on a site within 3 hours make "Keep going" ask for a typed sentence.
- [[Credit what worked]]: Left = 1, settled = 0.75, left later or break = 0.5.
- [[Came back start half full|Came back: start half full]]: The meter restarts at half, "Back to ..." first, no free dismiss.
- [[Came back twice or tuned out three times rest the site|Came back twice or tuned out three times: rest the site]]: 10 minutes, then 20, then 30 within 12 hours.
- [[Moving to another feed carries the meter]]: One meter across all sites.
- [[That's wrong teaches, but is not an exit|"That's wrong" teaches, but is not an exit]]: Always learned; quiet only while a "Keep going" is left.
- [[Pushback soften|Pushback: soften]]: Warm tone, no new countdowns, for the rest of the day on that site.
- [[Annoyed ease off for the day|Annoyed: ease off for the day]]: Pushback twice in a day (pausing or loosening a rule right after a nudge) makes every nudge gentler until tomorrow.
- [[One daily allowance of free time]]: Every minute handed out outside the rules comes out of your daily feed budget.
- [[Talking is not drifting]]: A chat, or typing in a text box, never fills the meter or gets a nudge.
- [[Private windows the same rules, nothing kept|Private windows: the same rules, nothing kept]]: Nudges and closures work there as usual, from memory only.
- [[Heat of the moment wait longer|Heat of the moment: wait longer]]: Loosening within 15 minutes of a nudge or a rest, or with the meter past half, waits at least an hour.
- [[Breaks are left alone, then end]]: No nudges during a planned break; one card when it is over.
- [[One free break an hour, and only on a fresh site]]: After a tune-out or a return, "Make it a break" is not offered.
- [[Work that looks like a feed is not a feed]]: Known work tools never fill the meter; on an unknown site, only things racing past do.
- [[The first nudge counts most]]: Repeat nudges change, they do not repeat.
- [[15% random picks]]: An honest sample for the network.
- [[Starting beliefs fade]]: Map beliefs, then the network's, then yours.

## Evidence

- [[Got it became a reflex|"Got it" became a reflex]]: 102 taps, a median of 2.0 s after the nudge appeared.
- [[After Got it, the scrolling went on|After "Got it", the scrolling went on]]: 88% still on the site 20 s to 3 min later.
- [[Close this tab worked|"Close this tab" worked]]: Left in 12 of 14; next nudge there a median 69 min later.
- [[But half came back]]: 5 of the 12 who left were back 5-30 minutes later.
- [[The same card wore out in two days]]: 12 closes on Oct 20; 0-1 a day after.
- [[A bigger block alone did not help]]: Full-screen lock: 9% closes. Corner card: 18%.
- [[The first nudge works best]]: Closes: a median 3.0 min into a visit. "Got it": 6.8 min.
- [[False alarms were on tools]]: 6 "That's wrong": 2 AI chats, 1 notebook tool, 3 videos.
- [[The page-shape model holds up]]: AUC 0.87 on 829 windows the person labelled later.
- [[Video is a judgment call]]: Page shape flagged 55% of playing-video windows.
- [[Some work looks like a feed]]: Overleaf: 86% of active windows flagged.
- [[Some nudges get no answer]]: 9 of 133.

## Research

- [[one sec (PNAS 2023)]]: Friction plus an easy way out cut app openings by 57%.
- [[Polymorphic warnings (CHI 2015)]]: Warnings that change resist habituation.
- [[Tuning out warnings (MIS Quarterly 2018)]]: Habituation to repeated warnings, in the brain and in the field.
- [[GoalKeeper lockouts (IMWUT 2019)]]: Lockouts cut use more than warnings; the hard one stressed people.
- [[Removing the Facebook feed (CHI 2020)]]: Feed removal and goal reminders helped people stay on task.
- [[YouTube and sense of agency (CHI 2021)]]: Recommendations and autoplay take control away; search and playlists give it back.
- [[Grayscale (Current Psychology 2023)]]: A grey screen reduced problematic phone use and screen time.
- [[Digital addiction (AER 2022)]]: People want limits; self-control problems drive about 31% of use.
- [[If-then plans (2006 meta-analysis)]]: Implementation intentions help people act on goals.
- [[Reactance (2015)]]: Controlling pressure makes people resist.
- [[Digital self-control tools (CHI 2019)]]: Blocking, friction, self-monitoring, goals, rewards.
- [[Just-in-time adaptive interventions (2018)]]: The right support at the right moment, tailored by context.
- [[Micro-randomised trials (2015)]]: Randomise at each decision point to learn what works when.
