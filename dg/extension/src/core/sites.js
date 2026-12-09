/* 10x Blocker core: the public list of sites that population priors exist for, and the day-one priors.
 *
 * The server can learn "people mostly drift on this site" only for sites on this fixed list, and only through
 * randomised responses (privacy.js): each day a device reports about FIVE sites picked uniformly at random from the
 * whole list, visited or not, and the answer is randomised. Sites that are not on the list are never reported.
 * Sensitive categories (health, religion, politics-only, dating, adult) are deliberately left out.
 * Append only: the position in this list is the site's id.
 *
 * DAY_ONE gives every listed site a small starting lean (logit scale) so 10x Blocker is useful before anyone has
 * answered anything: feeds lean towards "drift", work tools, references and AI assistants lean towards "on purpose".
 * They fade as your own answers about a site build up, and the network's learned priors replace them. A few host
 * patterns (university and course sites, documentation) get the same treatment locally; those are never reported. */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory();
  if (isNode) module.exports = api; else { root.DG = root.DG || {}; root.DG.Sites = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const VERSION = 2;
  const LIST = [
    // v1: feeds and social
    'reddit.com', 'youtube.com', 'x.com', 'twitter.com', 'instagram.com', 'facebook.com', 'tiktok.com', 'threads.net',
    'linkedin.com', 'pinterest.com', 'tumblr.com', '9gag.com', 'imgur.com', 'quora.com', 'snapchat.com', 'twitch.tv',
    'discord.com', 'telegram.org', 'whatsapp.com', 'vk.com', 'weibo.com', 'bilibili.com', 'kick.com', 'bsky.app',
    'mastodon.social', 'ycombinator.com', 'medium.com', 'substack.com', 'lemmy.world',
    // v1: news and sport
    'cnn.com', 'bbc.com', 'bbc.co.uk', 'nytimes.com', 'theguardian.com', 'foxnews.com', 'aljazeera.com', 'dawn.com',
    'geo.tv', 'thenews.com.pk', 'tribune.com.pk', 'arynews.tv', 'reuters.com', 'apnews.com', 'washingtonpost.com',
    'bloomberg.com', 'forbes.com', 'buzzfeed.com', 'dailymail.co.uk', 'indiatimes.com', 'ndtv.com', 'hindustantimes.com',
    'espn.com', 'cricbuzz.com', 'espncricinfo.com', 'yahoo.com', 'msn.com', 'news.google.com',
    // v1: video, music, shopping
    'netflix.com', 'primevideo.com', 'hotstar.com', 'disneyplus.com', 'dailymotion.com', 'vimeo.com', 'spotify.com',
    'soundcloud.com', 'crunchyroll.com', 'amazon.com', 'daraz.pk', 'aliexpress.com', 'ebay.com', 'etsy.com', 'temu.com',
    'shein.com',
    // v1: search, work, learning, reference
    'google.com', 'bing.com', 'duckduckgo.com', 'wikipedia.org', 'stackoverflow.com', 'stackexchange.com', 'github.com',
    'gitlab.com', 'notion.so', 'chatgpt.com', 'openai.com', 'claude.ai', 'kaggle.com', 'overleaf.com', 'arxiv.org',
    'researchgate.net', 'coursera.org', 'udemy.com', 'edx.org', 'khanacademy.org', 'w3schools.com', 'geeksforgeeks.org',
    'mozilla.org', 'microsoft.com', 'office.com', 'live.com', 'canva.com', 'figma.com', 'trello.com', 'slack.com',
    'zoom.us', 'leetcode.com', 'hackerrank.com', 'codeforces.com', 'dev.to', 'perplexity.ai', 'gemini.google.com',
    // v1: games
    'chess.com', 'lichess.org', 'roblox.com', 'steampowered.com', 'epicgames.com', 'poki.com', 'crazygames.com',
    // v2: products that are not "google.com", AI assistants, research and study tools, more video
    'colab.research.google.com', 'scholar.google.com', 'mail.google.com', 'docs.google.com', 'drive.google.com',
    'notebooklm.google.com', 'classroom.google.com', 'meet.google.com', 'calendar.google.com', 'translate.google.com',
    'deepseek.com', 'copilot.microsoft.com', 'grok.com', 'character.ai', 'huggingface.co', 'replit.com', 'pypi.org',
    'npmjs.com', 'python.org', 'sciencedirect.com', 'springer.com', 'nature.com', 'ieee.org', 'acm.org', 'jstor.org',
    'semanticscholar.org', 'plos.org', 'quizlet.com', 'duolingo.com', 'archive.org', 'imdb.com', 'goodreads.com'
  ];
  const INDEX = {};
  LIST.forEach((s, i) => { INDEX[s] = i; });

  // Day-one leanings, logit scale. Positive = tends to become a feed, negative = usually on purpose. Unlisted sites: 0.
  const DAY_ONE = {
    'reddit.com': 0.8, 'x.com': 0.8, 'twitter.com': 0.8, 'instagram.com': 0.8, 'facebook.com': 0.8, 'tiktok.com': 1.0,
    'threads.net': 0.8, 'pinterest.com': 0.6, 'tumblr.com': 0.8, '9gag.com': 1.0, 'imgur.com': 0.8, 'snapchat.com': 0.8,
    'bsky.app': 0.6, 'vk.com': 0.6, 'weibo.com': 0.6, 'kick.com': 0.5, 'twitch.tv': 0.4, 'bilibili.com': 0.4,
    'youtube.com': 0.3, 'linkedin.com': 0.3, 'quora.com': 0.4, 'ycombinator.com': 0.3, 'lemmy.world': 0.5, 'mastodon.social': 0.5,
    'cnn.com': 0.4, 'bbc.com': 0.3, 'bbc.co.uk': 0.3, 'nytimes.com': 0.3, 'theguardian.com': 0.3, 'foxnews.com': 0.4,
    'aljazeera.com': 0.3, 'dawn.com': 0.4, 'geo.tv': 0.4, 'thenews.com.pk': 0.3, 'tribune.com.pk': 0.3, 'arynews.tv': 0.4,
    'buzzfeed.com': 0.6, 'dailymail.co.uk': 0.6, 'indiatimes.com': 0.4, 'ndtv.com': 0.3, 'hindustantimes.com': 0.3,
    'espn.com': 0.4, 'cricbuzz.com': 0.4, 'espncricinfo.com': 0.4, 'yahoo.com': 0.3, 'msn.com': 0.5, 'news.google.com': 0.5,
    'dailymotion.com': 0.4, 'imdb.com': 0.3, 'daraz.pk': 0.6, 'aliexpress.com': 0.6, 'temu.com': 0.8, 'shein.com': 0.8,
    'amazon.com': 0.2, 'ebay.com': 0.3, 'etsy.com': 0.4, 'poki.com': 0.5, 'crazygames.com': 0.5, 'roblox.com': 0.3,
    'character.ai': 0.5,
    'spotify.com': -0.5, 'music.youtube.com': -0.5, 'whatsapp.com': -0.5, 'archive.org': -1.5, 'dev.to': -0.5, 'maps.google.com': -0.5,
    'wikipedia.org': -1.5, 'openai.com': -1.5, 'kaggle.com': -1.5, 'researchgate.net': -1.5, 'microsoft.com': -1.0,
    'live.com': -1.0, 'canva.com': -1.5, 'slack.com': -1.5, 'huggingface.co': -1.5, 'nature.com': -1.5, 'quizlet.com': -1.5,
    'translate.google.com': -1.5, 'grok.com': -0.5, 'poe.com': -0.5, 'you.com': -0.5, 'aistudio.google.com': -1.5,
    'mistral.ai': -1.5, 'qwen.ai': -1.5, 'kimi.com': -1.5, 'phind.com': -1.5, 'cloud.microsoft': -1.5,
    'studytogether.com': -1.5, 'focusmate.com': -1.5, 'duolingo.com': -0.5,
    'stackoverflow.com': -1.5, 'stackexchange.com': -1.5, 'github.com': -1.5, 'gitlab.com': -1.5, 'notion.so': -1.5,
    'chatgpt.com': -1.5, 'claude.ai': -1.5, 'gemini.google.com': -1.5, 'perplexity.ai': -1.5, 'deepseek.com': -1.5,
    'copilot.microsoft.com': -1.5, 'arxiv.org': -1.5, 'coursera.org': -1.5, 'udemy.com': -1.5, 'edx.org': -1.5,
    'khanacademy.org': -1.5, 'w3schools.com': -1.5, 'geeksforgeeks.org': -1.2, 'mozilla.org': -1.5, 'office.com': -1.5,
    'figma.com': -1.5, 'trello.com': -1.5, 'zoom.us': -1.5, 'leetcode.com': -1.5, 'hackerrank.com': -1.5,
    'codeforces.com': -1.5, 'scholar.google.com': -1.5, 'mail.google.com': -1.5, 'drive.google.com': -1.5,
    'meet.google.com': -1.5, 'calendar.google.com': -1.5, 'replit.com': -1.5, 'pypi.org': -1.5, 'npmjs.com': -1.5,
    'python.org': -1.5, 'sciencedirect.com': -1.5, 'springer.com': -1.5, 'ieee.org': -1.5, 'acm.org': -1.5,
    'jstor.org': -1.5, 'semanticscholar.org': -1.5, 'plos.org': -1.5,
    // design tools, online readers, files and research: picture-heavy work that looks like a feed. Not on the public list,
    // so these are local starting leanings only.
    'miro.com': -1.5, 'excalidraw.com': -1.5, 'tldraw.com': -1.5, 'diagrams.net': -1.5, 'draw.io': -1.5, 'lucid.app': -1.5, 'lucidchart.com': -1.5,
    'whimsical.com': -1.5, 'framer.com': -1.5, 'penpot.app': -1.5, 'photopea.com': -1.5, 'pixlr.com': -1.5, 'adobe.com': -1.5, 'biorender.com': -1.5,
    'desmos.com': -1.5, 'geogebra.org': -1.5, 'wolframalpha.com': -1.5, 'scribd.com': -1.5, 'academia.edu': -1.5, 'books.google.com': -1.5,
    'read.amazon.com': -1.5, 'gutenberg.org': -1.5, 'openlibrary.org': -1.5, 'ilovepdf.com': -1.5, 'smallpdf.com': -1.5, 'sejda.com': -1.5,
    'nih.gov': -1.5, 'biorxiv.org': -1.5, 'medrxiv.org': -1.5, 'ssrn.com': -1.5, 'wiley.com': -1.5, 'tandfonline.com': -1.5, 'sagepub.com': -1.5,
    'mdpi.com': -1.5, 'frontiersin.org': -1.5, 'oup.com': -1.5, 'cambridge.org': -1.5, 'zotero.org': -1.5, 'mendeley.com': -1.5, 'wikimedia.org': -1.5,
    'britannica.com': -1.5, 'dropbox.com': -1.5, 'sharepoint.com': -1.5, 'box.com': -1.5, 'airtable.com': -1.5, 'asana.com': -1.5, 'clickup.com': -1.5,
    'atlassian.net': -1.5, 'linear.app': -1.5, 'aws.amazon.com': -1.5, 'vscode.dev': -1.5, 'github.dev': -1.5,
    'codesandbox.io': -1.5, 'stackblitz.com': -1.5, 'gitpod.io': -1.5, 'idx.google.com': -1.5,
    'superuser.com': -1.5, 'serverfault.com': -1.5, 'askubuntu.com': -1.5, 'mathoverflow.net': -1.5,
    'readthedocs.io': -1.5, 'readthedocs.org': -1.5, 'devdocs.io': -1.5, 'cppreference.com': -1.5, 'pkg.go.dev': -1.5,
    'kubernetes.io': -1.5, 'pytorch.org': -1.5, 'tensorflow.org': -1.5, 'postgresql.org': -1.5,
    // PDF previews and notebooks render as a run of similar picture-like blocks, which looks like a feed to page shape
    'studio.youtube.com': -1.5, 'overleaf.com': -2.0, 'colab.research.google.com': -2.0, 'docs.google.com': -2.0, 'notebooklm.google.com': -2.0,
    'notebook.google.com': -2.0, 'classroom.google.com': -2.0
  };
  // Local-only patterns (never reported): course sites, university sites, cloud consoles, localhost/LAN, documentation.
  const PATTERNS = [
    [/(^|\.)(lms|moodle|canvas|blackboard|elearning|learn|portal|classroom|courses?|panopto|echo360|kaltura|mediasite|yuja)\./, -1.5],
    [/\.(edu|ac)(\.[a-z]{2})?$/, -1.5],
    [/(^|\.)(aws|console\.aws)\.amazon\.com$/, -1.5],
    [/^localhost$|\.(local|localhost|internal|lan)$/, -1.5],
    [/(^|\.)(docs|developer|developers|devdocs|api)\./, -1.0]
  ];

  // Sites that start out "might turn into a feed", used to decide where to offer the one-tap intent question.
  const FEEDY = new Set(Object.keys(DAY_ONE).filter((s) => DAY_ONE[s] >= 0.4));

  function idOf(host, site) {
    if (host && INDEX[host] !== undefined) return INDEX[host];
    const h = host ? String(host).replace(/^www\./, '') : '';
    if (h && INDEX[h] !== undefined) return INDEX[h];
    if (site && INDEX[site] !== undefined) return INDEX[site];
    return -1;
  }
  // The day-one leaning for a page: exact host leaning, else a matching local pattern's, else the site's, else 0.
  function dayOne(host, site) {
    const h = host ? String(host).toLowerCase().replace(/^www\./, '') : '';
    if (h && DAY_ONE[h] !== undefined) return DAY_ONE[h];
    for (const [re, v] of PATTERNS) if (re.test(h)) return v;
    if (site && DAY_ONE[site] !== undefined) return DAY_ONE[site];
    return 0;
  }
  return { VERSION, LIST, INDEX, DAY_ONE, PATTERNS, FEEDY, idOf, dayOne };
});
