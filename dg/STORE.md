# Publishing 10x Blocker (Chrome Web Store / Edge Add-ons)

Copy-paste material for the store forms. Check it against the build you upload.

## Before you zip

1. `DEFAULT_SERVER` in `extension/config.js` is set to the live learning server. To run the server, see `DEPLOY.md`.
2. Optionally set `TIP_URL` (and `TIP_PK_URL`) for the "Support ♥" link (see [Support link](#support-link)).
3. Run `npm test` and `npm run e2e`, then zip the contents of `extension/` (with `manifest.json` at the top level).

## Single purpose

10x Blocker helps people stop scrolling endless feeds on autopilot. It notices when a page has turned into a feed, from the page's layout and activity counts, and nudges the person out, with nudges and blocks they control. As part of the same purpose, it blurs pictures the person would rather not scroll through: adult sites by default (a setting), posts a site marks NSFW, and sites the person lists.

## Permissions

| Permission | Why |
|---|---|
| Content script on http/https pages | Measures the page's layout (how many card-like items are on screen, how much is pictures or text) and activity counts (scrolls, clicks, key presses, never which keys). Tells messaging pages and typing apart from feeds, so chats are never nudged. Shows 10x Blocker's nudges and blocks on the page. At page start it checks the page's rating tags, the site's name and the words of a search in the address, and blurs pictures on adult sites, adult searches and sites the person listed, by adding one style rule. On Google, Bing and DuckDuckGo results it reloads the same search once with the engine's own SafeSearch word added. On a YouTube video reached by clicking inside YouTube, it reads that video's own YouTube page once to get its category word; that request goes only to YouTube. |
| `tabs` | Reads the hostname of the tab a nudge is for, closes that tab when the person chooses "Close this tab", and switches to their work tab for "Back to …". It reads that work tab's title to label the button; the label is drawn so the website cannot read it, and the title is never sent anywhere. If the person takes 10x Blocker's site access away from a site that tends to become a feed, it sends that tab to its own page (which offers the access back) instead of leaving a way round its closures. |
| `storage` | Keeps settings, what 10x Blocker has learned, and a short daily history on the device (well under 1 MB). |
| `alarms` | A one-minute timer for planned breaks, cooling-off periods and the daily report. |
| `contextMenus` | One item on the toolbar icon's right-click menu: "Pause 10x Blocker for 15 minutes" (or "Resume" while paused). |

## Data use (privacy practices form)

- **Collected and kept on the device:** website hostnames visited while 10x Blocker measures (used to learn per site), activity counts (not keystrokes), and the person's answers to 10x Blocker. No page content, no full URLs, no personal communications.
- **Sent off the device:** to the learning server fixed in the build, once the person presses Start (the setup page says so right under the button). There is no switch to turn it off; removing the extension stops it. At most one anonymous report a day, built once and retried unchanged if sending fails. It contains:
  - 5 noised numbers for the shared model;
  - randomised answers about 5 randomly picked sites from a fixed public list;
  - up to 4 nudge results. Each gives which of the fixed nudge types was shown, its level and which of six coarse situations it was in; only whether it worked is randomised;
  - plain counts for the day: nudges shown, left and called wrong, by rough kind of page and of site (never which site), and a coarse "installed for" bucket.

  There is no account, no device identifier, no URLs, no names of sites visited and no number chosen by the server. The server sees the sender's IP address, as with any request, and does not store it. The person can read every report on the extension's Privacy page.
- **Feedback the person types (user-provided content):** the popup has a box for suggestions or complaints. Only when the person presses send, the text goes to the same server as written, with the extension version. It is stored with the time to the hour, without the IP address or any identifier, and only the developer can read it. The box says this before anything is sent. In the store's form, tick "Personal communications" only if you treat these messages as such; they are messages to the developer, not between users.
- **"Send this site's name":** after the person taps "That's wrong", a corner card offers this button. Only if they tap it, that one site's name goes to the same server as a feedback message. Never in private windows.
- **The goodbye page:** once setup is done, the extension registers the server's goodbye page as the page the browser opens if it is removed. Its address carries only the version and a coarse "installed for" bucket. A reason the person taps there (and any text they type) is stored like feedback.
- **Picture shield:** recognising adult sites and adult searches happens in the browser; nothing about it is sent. On Google, Bing and DuckDuckGo results pages it adds the engine's own SafeSearch word to the address (`safe=active`, `adlt=strict`, `kp=1`) and nothing else; the search itself is unchanged and nothing is sent to 10x Blocker.
- **Private windows:** only if the person allows the extension there. It then works as usual, but keeps what it needs about private tabs in memory only (`chrome.storage.session`, never written to disk), never learns from them or reports them, and wipes it when the last private window closes. Only plain numbers that name no site, such as the day's free time, are shared with normal windows.
- **Tell a friend:** a page inside the extension with a ready message; WhatsApp, email and the other apps open only when the person taps one, with that message and the store link, and nothing else.
- **Lock it on (optional, Windows):** Settings can download a registry file that the person opens themselves, with the Windows admin password. It sets the browser's own published policies so the browser keeps 10x Blocker installed and on, and switches off private and guest windows and new profiles, until a date they chose; an undo file is offered after that date. 10x Blocker never changes the registry itself, needs no extra permission for this, and sends nothing.
- **Support link:** if a support option is set, a plain link opens a page inside the extension that loads nothing from the network, and only a second click, on "International" or "From PK", opens a card checkout run by another company. A Raast QR, if set, is a picture shipped inside the extension; scanning it happens on the person's own phone, in their bank's app. Nothing is added to any address and nothing about them goes with it. The extension never sees card details.
- **Not sold, not used for advertising or credit decisions, not transferred to third parties.**

## Support link

Only if a support option is set. Add this to the listing description, on both stores:

> 10x Blocker is free and has no ads. An optional link lets you support the developers. Paying changes nothing in the extension. Google and Microsoft are not the fundraiser or sponsor.

- **Why the last sentence:** Edge's policy 1.8.1 asks for a clear statement that Microsoft is not the fundraiser if an extension facilitates "charitable contributions". Voluntary developer support may not count, but one sentence settles it. Don't describe support as charity or donations.
- **Chrome's trader declaration:** you self-declare trader or non-trader status for the EU. Choose non-trader if you are publishing as an independent student/individual without commercial business operations, or check what applies to you.

## Privacy policy (short form)

The full policy is on the learning server's public page: use `https://<your domain>/privacy` as the privacy policy link in the store's privacy form. The short form below is for the listing's description.

> 10x Blocker runs in your browser. It measures the layout of pages and counts of your activity (never what you type or read) to tell when a page has become an endless feed, and stores what it learns on your device. It blurs pictures on adult sites, judged in your browser from the site's own rating tags and name, without sending anything about it. It sends at most one small anonymous report a day to the 10x Blocker learning server, which helps every copy get better; this can't be switched off, and removing the extension stops it. The report has no account, no device id, no URLs and no names of sites you visited, and its model and site numbers are randomised before they leave, alongside plain counts of nudges that name no site. You can read every report in the extension, and download or delete your data from the settings page. If you type a suggestion or complaint into the popup and press send, that text goes to the 10x Blocker developer as written, with the extension's version number. If you remove it, your browser opens a goodbye page that asks why, in one optional tap. The server does not store IP addresses. A "Support" link, if shown, opens a page in the extension or a checkout page run by another company only when you click it, and sends nothing about you.
