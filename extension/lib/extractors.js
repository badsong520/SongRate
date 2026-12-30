/**
 * SongRate Companion — pure DOM extractors and dedupe helpers.
 * Loaded as a classic script in content pages, and as CommonJS in Node tests.
 */
(function (root) {
  "use strict";

  var CHAT_RING_LIMIT = 200;
  var CHAT_BUCKET_MS = 4000;
  var MUSIC_HEARTBEAT_MS = 1500;
  var MUSIC_SEEK_JUMP_MS = 2000;

  function normalizeText(value) {
    if (value == null) return "";
    return String(value)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function textOf(el) {
    if (!el) return "";
    return normalizeText(el.textContent || "");
  }

  function attr(el, name) {
    if (!el || !el.getAttribute) return "";
    return normalizeText(el.getAttribute(name) || "");
  }

  function classBlob(el) {
    if (!el) return "";
    var cls = el.className;
    if (cls && typeof cls !== "string") cls = cls.baseVal || "";
    return String(cls || "") + " " + attr(el, "data-e2e") + " " + attr(el, "aria-label");
  }

  function queryAll(root, selector) {
    if (!root || !root.querySelectorAll) return [];
    try {
      return Array.prototype.slice.call(root.querySelectorAll(selector));
    } catch (e) {
      return [];
    }
  }

  function queryFirst(root, selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var nodes = queryAll(root, selectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        if (nodes[j]) return nodes[j];
      }
    }
    return null;
  }

  function firstText(root, selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var nodes = queryAll(root, selectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        var t = textOf(nodes[j]);
        if (t) return t;
        var titled = attr(nodes[j], "title");
        if (titled) return titled;
      }
    }
    return "";
  }

  function firstSrc(root, selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var nodes = queryAll(root, selectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        var src = nodes[j].currentSrc || nodes[j].src || attr(nodes[j], "src") || "";
        if (/^https?:\/\//i.test(src) || src.indexOf("//") === 0 || /^data:image\//i.test(src)) {
          return src.indexOf("//") === 0 ? "https:" + src : src;
        }
      }
    }
    return "";
  }

  function uniqueElements(list) {
    var seen = [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (!el || seen.indexOf(el) !== -1) continue;
      seen.push(el);
      out.push(el);
    }
    return out;
  }

  function documentOrder(a, b) {
    if (a === b) return 0;
    var pos = a.compareDocumentPosition(b);
    if (pos & 2) return 1;
    if (pos & 4) return -1;
    return 0;
  }

  function innermost(list) {
    return list.filter(function (el) {
      for (var i = 0; i < list.length; i++) {
        var other = list[i];
        if (other !== el && el.contains && el.contains(other)) return false;
      }
      return true;
    }).sort(documentOrder);
  }

  function stripTrailingColon(name) {
    return normalizeText(name).replace(/[:：]\s*$/, "").trim();
  }

  function clockToMs(value) {
    var m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(normalizeText(value));
    if (!m) return null;
    var h = m[3] ? Number(m[1]) : 0;
    var min = m[3] ? Number(m[2]) : Number(m[1]);
    var sec = m[3] ? Number(m[3]) : Number(m[2]);
    return ((h * 60 + min) * 60 + sec) * 1000;
  }

  function readClockPair(root, selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var nodes = queryAll(root, selectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        var t = textOf(nodes[j]);
        var parts = t.split("/");
        if (parts.length >= 2) {
          return { positionMs: clockToMs(parts[0]), durationMs: clockToMs(parts[1]) };
        }
        var single = clockToMs(t);
        if (single != null) return { positionMs: single, durationMs: null };
      }
    }
    return { positionMs: null, durationMs: null };
  }

  var SYSTEM_NOTICE_RE = /(进入了?直播间|加入了直播间|来了$|来到了直播间|送出了|送出\s|为主播点赞|点赞了直播|关注了主播|分享了直播间|成为了粉丝|joined|followed the host|sent a gift|sent \d)/i;

  function looksLikeSystemNotice(text) {
    var t = normalizeText(text);
    if (!t) return true;
    return SYSTEM_NOTICE_RE.test(t);
  }

  function isSystemRow(el) {
    var blob = classBlob(el).toLowerCase();
    if (/(^|[^a-z])(gift|enter|member|like-message|follow|social|system|notice|welcome|room-message)([^a-z]|$)/.test(blob)) {
      return true;
    }
    var e2e = attr(el, "data-e2e").toLowerCase();
    if (/gift|enter|social|follow|like|member/.test(e2e) && e2e.indexOf("chat-message") === -1) return true;
    return false;
  }

  function userIdFromNode(el, username) {
    if (!el) return username || "";
    var direct = attr(el, "data-user-id") || attr(el, "data-uid") || attr(el, "data-userid");
    if (direct) return direct;
    var link = queryFirst(el, ["a[href*='/@']", "a[href*='/user/']", "[data-user-id]", "[data-uid]"]);
    if (link) {
      var nested = attr(link, "data-user-id") || attr(link, "data-uid");
      if (nested) return nested;
      var href = attr(link, "href");
      var m = href.match(/\/@([^/?#]+)/) || href.match(/\/user\/([^/?#]+)/);
      if (m && m[1]) return decodeURIComponent(m[1]);
    }
    return username || "";
  }

  function stableNodeId(el) {
    if (!el) return "";
    return attr(el, "data-id") || attr(el, "data-msg-id") || attr(el, "data-message-id") || (el.id ? String(el.id) : "");
  }

  function createChatDeduper(options) {
    var opts = options || {};
    var limit = opts.limit > 0 ? opts.limit : CHAT_RING_LIMIT;
    var bucketMs = opts.bucketMs > 0 ? opts.bucketMs : CHAT_BUCKET_MS;
    var seenNodes = typeof WeakSet === "function" ? new WeakSet() : null;
    var nodeFallback = [];
    var ring = [];
    var keys = Object.create(null);

    function nodeSeen(node) {
      if (!node) return false;
      if (seenNodes) return seenNodes.has(node);
      return nodeFallback.indexOf(node) !== -1;
    }

    function rememberNode(node) {
      if (!node) return;
      if (seenNodes) {
        seenNodes.add(node);
        return;
      }
      if (nodeFallback.indexOf(node) === -1) {
        nodeFallback.push(node);
        if (nodeFallback.length > limit * 2) nodeFallback.shift();
      }
    }

    function dedupeUser(msg) {
    if (msg && msg.platform === "bilibili") return "bilibili:" + normalizeText(msg.userId || msg.username);
    return normalizeText(msg && msg.username);
  }

  function contentKey(msg, now, node) {
      var stable = stableNodeId(node);
      if (stable) return "id:" + stable;
      var bucket = Math.floor((now || 0) / bucketMs);
      return dedupeUser(msg) + "\n" + normalizeText(msg && msg.message) + "\n" + bucket;
    }

    function rememberKey(key) {
      if (keys[key]) return;
      keys[key] = true;
      ring.push(key);
      while (ring.length > limit) {
        var old = ring.shift();
        delete keys[old];
      }
    }

    function keyKnown(msg, now, node) {
      var stable = stableNodeId(node);
      if (stable) return !!keys["id:" + stable];
      var bucket = Math.floor((now || 0) / bucketMs);
      var base = dedupeUser(msg) + "\n" + normalizeText(msg && msg.message) + "\n";
      return !!keys[base + bucket] || !!keys[base + (bucket - 1)];
    }

    function markSeen(msg, now, node) {
      rememberNode(node);
      if (!msg) return;
      rememberKey(contentKey(msg, now, node));
    }

    function accept(msg, now, node) {
      if (!msg || !normalizeText(msg.message)) return false;
      if (node && nodeSeen(node)) return false;
      if (keyKnown(msg, now, node)) {
        rememberNode(node);
        return false;
      }
      rememberNode(node);
      rememberKey(contentKey(msg, now, node));
      return true;
    }

    return {
      accept: accept,
      markSeen: markSeen,
      size: function () { return ring.length; },
      limit: limit
    };
  }

  var DOUYIN_ROW_SELECTORS = [
    '[data-e2e="chat-message"]',
    ".webcast-chatroom___item",
    '[class*="webcast-chatroom___item"]',
    '[class*="webcast-chatroom"] [class*="item"]'
  ];

  var DOUYIN_NAME_SELECTORS = [
    '[data-e2e="message-owner-name"]',
    '[class*="nickname"]',
    '[class*="Nickname"]',
    '[class*="user-name"]',
    '[class*="username"]',
    '[class*="userName"]'
  ];

  var DOUYIN_CONTENT_SELECTORS = [
    '[data-e2e="chat-message-content"]',
    '[class*="chat-content"]',
    '[class*="message-content"]',
    '[class*="content"]'
  ];

  function splitNameAndMessage(rowText) {
    var t = normalizeText(rowText);
    var m = /^(.{1,40}?)\s*[:：]\s*(.+)$/.exec(t);
    if (!m) return null;
    return { username: stripTrailingColon(m[1]), message: normalizeText(m[2]) };
  }

  function extractFromRow(row, platform, nameSelectors, contentSelectors) {
    if (!row || isSystemRow(row)) return null;
    var username = stripTrailingColon(firstText(row, nameSelectors));
    var message = "";
    var contentEl = null;
    for (var i = 0; i < contentSelectors.length; i++) {
      var nodes = queryAll(row, contentSelectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        var candidate = nodes[j];
        if (candidate === row) continue;
        var nameHit = false;
        for (var n = 0; n < nameSelectors.length; n++) {
          try {
            if (candidate.matches && candidate.matches(nameSelectors[n])) nameHit = true;
          } catch (e) {}
        }
        if (nameHit) continue;
        var t = textOf(candidate);
        if (!t) continue;
        contentEl = candidate;
        message = t;
        break;
      }
      if (message) break;
    }

    if (username && message && message.indexOf(username) === 0) {
      var rest = message.slice(username.length).replace(/^\s*[:：]\s*/, "");
      if (rest) message = normalizeText(rest);
    }

    if (!username || !message) {
      var split = splitNameAndMessage(textOf(row));
      if (split) {
        username = username || split.username;
        message = message || split.message;
      }
    }

    username = stripTrailingColon(username);
    message = normalizeText(message);
    if (!message) return null;
    if (!username) {
      if (looksLikeSystemNotice(textOf(row))) return null;
      return null;
    }
    if (looksLikeSystemNotice(username + " " + message) && /进入|来了|送出|点赞|关注|joined|followed|gift/i.test(message) && message.length < 24) {
      if (/^(进入了?直播间|来了|加入了直播间)$/.test(message)) return null;
    }
    if (/^(进入了?直播间|来了|加入了直播间|joined)$/i.test(message)) return null;

    return {
      platform: platform,
      userId: userIdFromNode(row, username),
      username: username,
      message: message,
      node: row
    };
  }

  function collectRows(root, selectors) {
    var found = [];
    for (var i = 0; i < selectors.length; i++) {
      found = found.concat(queryAll(root, selectors[i]));
    }
    return innermost(uniqueElements(found));
  }

  function extractDouyinMessages(root) {
    var scope = root || (typeof document !== "undefined" ? document : null);
    if (!scope) return [];
    var rows = collectRows(scope, DOUYIN_ROW_SELECTORS);
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var item = extractFromRow(rows[i], "douyin", DOUYIN_NAME_SELECTORS, DOUYIN_CONTENT_SELECTORS);
      if (item) out.push(item);
    }
    return out;
  }

  var TIKTOK_ROW_SELECTORS = [
    '[data-e2e="chat-message"]',
    '[class*="DivChatMessage"]',
    '[class*="chat-message"]'
  ];

  var TIKTOK_NAME_SELECTORS = [
    '[data-e2e="message-owner-name"]',
    '[data-e2e="comment-username"]',
    '[class*="username"]',
    'a[href*="/@"]'
  ];

  var TIKTOK_CONTENT_SELECTORS = [
    '[data-e2e="chat-message-content"]',
    '[class*="message-content"]',
    '[class*="DivChatContent"]'
  ];

  function extractTikTokMessages(root) {
    var scope = root || (typeof document !== "undefined" ? document : null);
    if (!scope) return [];
    var rows = collectRows(scope, TIKTOK_ROW_SELECTORS);
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (isSystemRow(row)) continue;
      var parentE2e = "";
      if (row.parentElement) parentE2e = attr(row.parentElement, "data-e2e").toLowerCase();
      if (/enter|gift|social|follow/.test(parentE2e)) continue;
      var item = extractFromRow(row, "tiktok", TIKTOK_NAME_SELECTORS, TIKTOK_CONTENT_SELECTORS);
      if (!item) continue;
      if (/^(joined|followed|shared|sent)$/i.test(item.message)) continue;
      out.push(item);
    }
    return out;
  }

  var BILIBILI_ROW_SELECTORS = [".chat-item.danmaku-item", "[data-danmaku]"];

  function isBilibiliNonChat(row) {
    var el = row;
    while (el && el.nodeType === 1) {
      var cls = el.className;
      if (cls && typeof cls !== "string") cls = cls.baseVal || "";
      var tokens = String(cls || "").toLowerCase().split(/\s+/);
      var isSpecificRow = el === row || matches(el, ".chat-item");
      for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        if (/^(?:gift|gifts|welcome|system|sys|guard|guard-buy|guardbuy|buy-guard|super-chat|superchat|sc|enter|entry|interact|interaction|like|follow|notice|announce|announcement|purchase)(?:-(?:item|msg|message|notice|notification|row|list|panel|container|card|wrapper))$/.test(t)) {
          return true;
        }
        if (isSpecificRow && /^(?:gift|welcome|system|super-chat|superchat|enter|interact|notice)$/.test(t)) return true;
      }
      if (isSpecificRow) {
        var kind = (attr(el, "data-cmd") || attr(el, "data-event") || attr(el, "data-chat-type")).toUpperCase();
        var type = attr(el, "data-type").toUpperCase();
        var blocked = /^(?:SEND_GIFT|COMBO_SEND|GIFT|INTERACT_WORD|ENTER|WELCOME|WELCOME_GUARD|SYSTEM|SYS_MSG|NOTICE_MSG|GUARD_BUY|USER_TOAST_MSG|SUPER_CHAT.*|SC|LIKE_INFO_V3_CLICK|LIKE_INFO_V3_UPDATE)$/;
        if (blocked.test(kind) || blocked.test(type)) return true;
      }
      el = el.parentElement;
    }
    return false;
  }

  function bilibiliFallbackMessage(row, username) {
    var content = firstText(row, [".danmaku-content"]);
    if (content) return content;
    var right = queryFirst(row, [".danmaku-item-right"]);
    if (!right || !right.cloneNode) return "";
    var copy = right.cloneNode(true);
    var excluded = Array.prototype.slice.call(copy.querySelectorAll(
      ".user-name, .danmaku-item-user-name, .user-name-wrapper, [class*='fans-medal'], [class*='wealth-medal'], [class*='user-title'], .admin-icon, .guard-icon, .time, .danmaku-time, img, button, script, style"
    ));
    var removedName = false;
    for (var j = 0; j < excluded.length; j++) {
      if (matches(excluded[j], ".user-name, .danmaku-item-user-name, .user-name-wrapper")) removedName = true;
      if (excluded[j].parentNode) excluded[j].parentNode.removeChild(excluded[j]);
    }
    var message = textOf(copy);
    if (!removedName && username && message.indexOf(username) === 0) {
      var rest = message.slice(username.length);
      if (/^\s*[:：]/.test(rest)) message = normalizeText(rest.replace(/^\s*[:：]\s*/, ""));
    }
    if (removedName) message = normalizeText(message.replace(/^[:：]\s*/, ""));
    return message;
  }

  function extractBilibiliMessages(root) {
    var scope = root || (typeof document !== "undefined" ? document : null);
    if (!scope) return [];
    var candidates = queryAll(scope, BILIBILI_ROW_SELECTORS.join(", "));
    var candidateSet = new Set(candidates);
    var out = [];
    for (var i = 0; i < candidates.length; i++) {
      var row = candidates[i];
      var nested = false;
      var parent = row.parentElement;
      while (parent) {
        if (candidateSet.has(parent)) { nested = true; break; }
        parent = parent.parentElement;
      }
      if (nested || isBilibiliNonChat(row)) continue;

      var dataName = attr(row, "data-uname");
      var username = stripTrailingColon(dataName || firstText(row, [".user-name", ".danmaku-item-user-name"]));
      var uid = attr(row, "data-uid");
      var userId = /^[1-9]\d*$/.test(uid) ? uid : (stripTrailingColon(dataName) || username);
      var message = attr(row, "data-danmaku");
      if (!message) {
        var inner = queryAll(row, "[data-danmaku]");
        for (var j = 0; j < inner.length && !message; j++) message = attr(inner[j], "data-danmaku");
      }
      if (!message) message = bilibiliFallbackMessage(row, username);
      if (!message || (!username && !userId)) continue;
      if (!username) username = userId;
      out.push({ platform: "bilibili", userId: userId, username: username, message: message, node: row });
    }
    return out;
  }

  function detectChatPlatform(hostname, pathname) {
    var host = String(hostname || "").toLowerCase();
    var path = String(pathname || "");
    if (host === "live.bilibili.com" && /^\/(?:blanc\/)?\d+\/?$/.test(path)) return "bilibili";
    if (host === "live.douyin.com" || host.endsWith(".live.douyin.com")) return "douyin";
    if (host === "www.tiktok.com" || host === "tiktok.com") {
      if (/\/@[^/]+\/live\/?/.test(path) || /\/live\/?/.test(path)) return "tiktok";
    }
    return "";
  }

  function detectMusicPlatform(hostname, pathname) {
    var host = String(hostname || "").toLowerCase();
    var path = String(pathname || "");
    if (host === "music.163.com" || host.endsWith(".music.163.com")) return "netease-web";
    if (host === "y.qq.com" || host.endsWith(".y.qq.com")) return "qq-web";
    if (host === "music.youtube.com") return "youtube-music";
    if (host === "www.youtube.com" || host === "youtube.com") return "youtube";
    if (host === "open.spotify.com") return "spotify-web";
    if ((host === "www.bilibili.com" || host === "bilibili.com") && path.indexOf("/video/") === 0) return "bilibili-web";
    return "";
  }

  function pickMedia(doc) {
    var list = queryAll(doc, "audio, video");
    var fallback = null;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el.paused === false && el.ended !== true) return el;
      if (!fallback && isFinite(el.duration) && el.duration > 0) fallback = el;
    }
    return fallback || list[0] || null;
  }

  function artworkUrl(metadata) {
    if (!metadata || !metadata.artwork || !metadata.artwork.length) return "";
    var best = metadata.artwork[metadata.artwork.length - 1];
    var src = best && best.src ? String(best.src) : "";
    if (src.indexOf("//") === 0) src = "https:" + src;
    return src;
  }

  function youtubeAdShowing(doc) {
    var player = queryFirst(doc, [".html5-video-player", "#movie_player"]);
    if (!player) return false;
    var cls = String(player.className || "");
    return cls.indexOf("ad-showing") !== -1;
  }

  function siteFallback(doc, platform) {
    var info = { title: "", artist: "", album: "", coverUrl: "", clock: { positionMs: null, durationMs: null } };
    if (platform === "netease-web") {
      info.title = firstText(doc, [
        "#g_player .fc1",
        "#g_player .name",
        ".m-playbar .words .name",
        ".m-playbar .name",
        "#g_player .words .name"
      ]);
      info.artist = firstText(doc, [
        "#g_player .by a",
        ".m-playbar .words .by a",
        ".m-playbar .by",
        "#g_player .by"
      ]);
      info.coverUrl = firstSrc(doc, ["#g_player img", ".m-playbar .head img", ".m-playbar img"]);
      info.clock = readClockPair(doc, ["#g_player .j-flag.time", ".m-playbar .time", ".j-flag.time"]);
    } else if (platform === "qq-web") {
      info.title = firstText(doc, [
        ".song_info__link",
        ".player_music__info .player_music__name a",
        ".player_music__name",
        ".mod_player .song_name"
      ]);
      info.artist = firstText(doc, [
        ".player_music__info .player_music__author",
        ".player_music__author",
        ".mod_player .singer_name",
        ".song_info__singer"
      ]);
      info.coverUrl = firstSrc(doc, [".player_music__cover img", ".mod_player .player_cover img"]);
      info.clock = readClockPair(doc, [".player_music__time", ".player__time"]);
    } else if (platform === "youtube") {
      info.title = firstText(doc, [
        "h1.ytd-watch-metadata",
        "h1.title yt-formatted-string",
        "#title h1"
      ]);
      info.artist = firstText(doc, [
        "ytd-watch-metadata ytd-channel-name a",
        "#owner #channel-name a",
        "ytd-channel-name #text"
      ]);
      info.coverUrl = "";
    } else if (platform === "youtube-music") {
      info.title = firstText(doc, [
        "ytmusic-player-bar .title",
        ".title.style-scope.ytmusic-player-bar",
        "ytmusic-player-bar yt-formatted-string.title"
      ]);
      info.artist = firstText(doc, [
        "ytmusic-player-bar .byline",
        ".byline.style-scope.ytmusic-player-bar"
      ]);
      info.coverUrl = firstSrc(doc, ["ytmusic-player-bar img", ".image.style-scope.ytmusic-player-bar"]);
      info.clock = readClockPair(doc, ["ytmusic-player-bar .time-info", ".time-info"]);
    } else if (platform === "spotify-web") {
      info.title = firstText(doc, [
        '[data-testid="context-item-info-title"]',
        '[data-testid="now-playing-widget"] [data-testid="context-item-info-title"]'
      ]);
      info.artist = firstText(doc, [
        '[data-testid="context-item-info-artist"]',
        '[data-testid="context-item-info-subtitles"]'
      ]);
      info.coverUrl = firstSrc(doc, [
        '[data-testid="now-playing-widget"] img',
        '[data-testid="CoverSlotCollapsed__container"] img'
      ]);
    } else if (platform === "bilibili-web") {
      info.title = firstText(doc, ["h1.video-title", ".video-title", "h1[title]"]);
      if (!info.title) {
        var h = queryFirst(doc, ["h1.video-title", "h1"]);
        info.title = attr(h, "title") || textOf(h);
      }
      info.artist = firstText(doc, [".up-name", ".username", ".up-info .name"]);
    }
    info.title = normalizeText(info.title);
    info.artist = normalizeText(info.artist);
    return info;
  }


  var PLATFORM_LABELS = {
    "douyin": "抖音直播间",
    "tiktok": "TikTok 直播间",
    "bilibili": "B 站直播间",
    "netease-web": "网易云网页版",
    "qq-web": "QQ 音乐网页版",
    "youtube": "YouTube",
    "youtube-music": "YouTube",
    "spotify-web": "Spotify",
    "bilibili-web": "B站"
  };

  var LINE_SELECTOR = "p, li, .lyrics-line, [data-time], [data-time-ms], [data-start], [data-start-time], [data-start-ms], [data-lrc-time]";
  var ACTIVE_LYRIC = '.on, .z-sel, .active, .current, .cur, .is-active, .is-current, .selected, [aria-current="true"], [data-active="true"]';
  var TRANSLATION_LYRIC = '.trans, .translation, .tlyric, .lyric-translation, .lyric__translation, .lyrics-translation';
  var LYRIC_PLACEHOLDER = /^(?:暂无歌词|暂无同步歌词|歌词加载中|歌词正在加载|正在加载歌词|歌词加载失败|加载中|纯音乐[，, ]*请欣赏|此歌曲为没有填词的纯音乐[，, ]*请欣赏|展开|收起|展开歌词|收起歌词|loading\.*|no lyrics.*|lyrics not available|lyrics aren.t available)[.。…!！]*$/i;

  var LYRIC_CONTAINERS = {
    "netease-web": [
      "#g_player .listlyric",
      "#g_player .m-lyric",
      "#g_player .lyric-list",
      "#g_player .lyric",
      "#g_player .lyrics",
      "#g_player .j-lyric",
      "#g_player .lrc",
      "#g_player",
      ".listlyric",
      ".m-lyric",
      ".lyric-list",
      "#lyric-content",
      ".j-lyric"
    ],
    "qq-web": [
      ".song_info__lyric_inner",
      ".song_info__lyric",
      ".player_music__lyric",
      ".player__lyric",
      ".mod_lyric",
      ".lyric__inner",
      ".lyric_inner",
      ".listlyric",
      "#lyric-content",
      ".lyrics-line"
    ],
    "youtube-music": [
      "ytmusic-synced-lyrics-renderer",
      "ytmusic-lyrics-renderer",
      ".lyrics-line",
      "ytmusic-description-shelf-renderer"
    ]
  };

  function matches(el, selector) {
    try { return !!(el && el.matches && el.matches(selector)); } catch (e) { return false; }
  }

  function lyricText(el) {
    if (!el) return [];
    var parts = [];
    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        parts.push(node.nodeValue || "");
        return;
      }
      if (node.nodeType !== 1) return;
      var tag = String(node.tagName || "").toLowerCase();
      if (tag === "script" || tag === "style" || tag === "button" || tag === "noscript") return;
      if (node !== el && matches(node, TRANSLATION_LYRIC)) return;
      if (tag === "br") {
        parts.push("\n");
        return;
      }
      var block = node !== el && /^(p|div|li|pre)$/.test(tag);
      if (block) parts.push("\n");
      var children = node.childNodes || [];
      for (var i = 0; i < children.length; i++) walk(children[i]);
      if (block) parts.push("\n");
    }
    if (el.nodeType === 1) walk(el);
    else parts.push(el.textContent || "");
    return parts.join("").split(/\r?\n/).map(normalizeText).filter(function (line) {
      return !!line && !LYRIC_PLACEHOLDER.test(line);
    });
  }

  function formatLrcTime(ms) {
    var t = Math.max(0, Math.min(24 * 60 * 60 * 1000, Math.round(Number(ms) || 0)));
    var minutes = Math.floor(t / 60000);
    var seconds = Math.floor((t % 60000) / 1000);
    var millis = t % 1000;
    return "[" + String(minutes).padStart(2, "0") + ":" +
      String(seconds).padStart(2, "0") + "." + String(millis).padStart(3, "0") + "]";
  }

  function splitLrcText(line) {
    var rest = String(line || "").trim();
    var times = [];
    var re = /^\[(\d{1,4}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
    var m;
    while ((m = re.exec(rest))) {
      var fraction = m[3] ? Number(m[3]) / Math.pow(10, m[3].length) * 1000 : 0;
      times.push(Math.round(Number(m[1]) * 60000 + Number(m[2]) * 1000 + fraction));
      rest = rest.slice(m[0].length).trim();
    }
    return { times: times, text: normalizeText(rest.replace(/<\d{1,4}:\d{1,2}(?:[.:]\d{1,3})?>/g, "")) };
  }

  function readLyricTime(value) {
    var v = normalizeText(value);
    if (!v) return null;
    var unit = "";
    var suffix = /^(.+?)\s*(ms|s)$/i.exec(v);
    if (suffix && /^\d+(?:\.\d+)?$/.test(suffix[1])) {
      v = suffix[1];
      unit = suffix[2].toLowerCase();
    }
    if (/^\d+(?:\.\d+)?$/.test(v)) {
      var n = Number(v);
      return isFinite(n) ? { numeric: n, unit: unit } : null;
    }
    v = v.replace(/^\[/, "").replace(/\]$/, "");
    var m = /^(?:(\d+):)?(\d+):(\d{1,2})(?:[.:](\d{1,3}))?$/.exec(v);
    if (!m) return null;
    var frac = m[4] ? Number(m[4]) / Math.pow(10, m[4].length) * 1000 : 0;
    var ms = m[1]
      ? (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000
      : (Number(m[2]) * 60 + Number(m[3])) * 1000;
    return { ms: Math.round(ms + frac) };
  }

  function elementLyricTime(el, container) {
    var attrs = [
      ["data-time-ms", "ms"],
      ["data-start-ms", "ms"],
      ["data-start-time-ms", "ms"],
      ["data-time-seconds", "s"],
      ["data-time", ""],
      ["data-start-time", ""],
      ["data-lrc-time", ""],
      ["data-start", ""],
      ["data-begin", ""]
    ];
    for (var i = 0; i < attrs.length; i++) {
      var raw = attr(el, attrs[i][0]);
      if (!raw) continue;
      var parsed = readLyricTime(raw);
      if (!parsed) continue;
      var explicit = attrs[i][1] || attr(el, "data-time-unit") || attr(container, "data-time-unit");
      if (parsed.numeric != null && !parsed.unit && explicit) {
        explicit = explicit.toLowerCase();
        if (explicit === "ms" || explicit === "milliseconds") parsed.unit = "ms";
        if (explicit === "s" || explicit === "sec" || explicit === "seconds") parsed.unit = "s";
      }
      return parsed;
    }
    return null;
  }

  function inferLyricUnit(entries, durationMs) {
    var values = [];
    for (var i = 0; i < entries.length; i++) {
      var t = entries[i].timing;
      if (t && t.numeric != null && !t.unit) values.push(t.numeric);
    }
    if (!values.length) return "s";
    var diffs = [];
    for (var j = 1; j < values.length; j++) {
      var d = Math.abs(values[j] - values[j - 1]);
      if (d > 0) diffs.push(d);
    }
    diffs.sort(function (a, b) { return a - b; });
    var max = Math.max.apply(null, values);
    if (durationMs > 0 && max > durationMs / 1000 + 30) return "ms";
    if (diffs.length) {
      var median = diffs[Math.floor(diffs.length / 2)];
      if (median >= 250) return "ms";
      return "s";
    }
    if (values.some(function (v) { return !Number.isInteger(v); }) && max < 10000) return "s";
    return max > 0 && max >= 1000 ? "ms" : "s";
  }

  function limitLrc(lines) {
    var out = [];
    var chars = 0;
    var bytes = 0;
    var encoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
    for (var i = 0; i < lines.length; i++) {
      var line = formatLrcTime(lines[i].timeMs) + String(lines[i].text || "").slice(0, 1000);
      var size = encoder ? encoder.encode(line).length : line.length * 3;
      if (chars + line.length + 1 > 200000 || bytes + size + 1 > 700000) break;
      out.push(line);
      chars += line.length + 1;
      bytes += size + 1;
    }
    return out.join("\n");
  }

  function youtubeShelfIsLyrics(el) {
    var footer = textOf(queryFirst(el, ["#footer", ".footer"]));
    var header = textOf(queryFirst(el, ["#header", ".header", "h1", "h2"]));
    if (/歌词|歌詞|歌詞|lyrics|musixmatch|lyrically|lyricfind/i.test(footer + " " + header)) return true;
    var player = el.closest && el.closest("ytmusic-player-page");
    if (player) return true;
    if (el.closest && el.closest(
      "ytmusic-two-column-browse-results-renderer, ytmusic-section-list-renderer, ytmusic-responsive-header-renderer, ytmusic-detail-header-renderer, ytmusic-album-header-renderer"
    )) return false;
    return true;
  }

  function buildLyrics(entries, selector, options) {
    if (!entries.length) return null;
    var unit = inferLyricUnit(entries, options.durationMs || 0);
    var lines = [];
    var activeIndex = -1;
    for (var i = 0; i < entries.length && i < 2000; i++) {
      var e = entries[i];
      var parsed = splitLrcText(e.text);
      var text = parsed.text;
      if (!text || LYRIC_PLACEHOLDER.test(text)) continue;
      var times = parsed.times.slice();
      if (!times.length && e.timing) {
        var t = e.timing;
        var ms = t.ms != null ? t.ms : t.numeric * ((t.unit || unit) === "ms" ? 1 : 1000);
        if (isFinite(ms) && ms >= 0 && ms <= 24 * 60 * 60 * 1000) times.push(Math.round(ms));
      }
      if (!times.length) times.push(null);
      for (var j = 0; j < times.length; j++) {
        if (e.active && activeIndex < 0) activeIndex = lines.length;
        lines.push({ timeMs: times[j], text: text.slice(0, 1000) });
      }
    }
    if (!lines.length) return null;

    var timed = lines.filter(function (l) { return l.timeMs != null; });
    timed.sort(function (a, b) { return a.timeMs - b.timeMs; });
    var status = timed.length ? "synced" : activeIndex >= 0 ? "current" : "plain";
    var currentLine = null;
    var nextLine = null;
    var currentIndex = -1;

    if (status === "synced") {
      var pos = typeof options.positionMs === "number" ? options.positionMs : null;
      if (pos != null) {
        for (var k = 0; k < timed.length; k++) {
          if (timed[k].timeMs <= pos) currentIndex = k;
          else break;
        }
        currentLine = currentIndex >= 0 ? timed[currentIndex].text : null;
        nextLine = timed[currentIndex + 1] ? timed[currentIndex + 1].text : null;
      } else if (activeIndex >= 0) {
        currentLine = lines[activeIndex].text;
        nextLine = lines[activeIndex + 1] ? lines[activeIndex + 1].text : null;
      } else {
        nextLine = timed[0].text;
      }
    } else if (status === "current") {
      currentIndex = activeIndex;
      currentLine = lines[activeIndex].text;
      nextLine = lines[activeIndex + 1] ? lines[activeIndex + 1].text : null;
    } else {
      nextLine = lines[0].text;
    }

    return {
      status: status,
      selector: selector,
      lines: status === "synced" ? timed : lines,
      lrc: status === "synced" ? limitLrc(timed) : "",
      currentLine: currentLine,
      nextLine: nextLine,
      currentIndex: currentIndex
    };
  }

  function entriesFromContainer(container, platform) {
    var target = container;
    if (platform === "youtube-music" && String(container.tagName).toLowerCase() === "ytmusic-description-shelf-renderer") {
      target = queryFirst(container, ["#description", ".description"]) || container;
    }
    var selectors = LINE_SELECTOR + ", ytmusic-synced-lyrics-line-renderer";
    var nodes = queryAll(target, selectors);
    if (matches(target, ".lyrics-line")) nodes = [target];

    // A single highlighted line may be a div rather than a paragraph.
    if (!nodes.length) {
      var active = queryAll(target, ACTIVE_LYRIC);
      if (active.length) {
        var parent = active[0].parentElement;
        if (parent && parent.children && parent.children.length) {
          nodes = Array.prototype.slice.call(parent.children);
        } else nodes = active;
      }
    }

    // Prefer outermost lyric lines: inner spans can represent individual words.
    var candidates = nodes.filter(function (node) {
      if (matches(node, TRANSLATION_LYRIC) || (node.closest && node.closest(TRANSLATION_LYRIC))) return false;
      var p = node.parentElement;
      while (p && p !== container && p !== target.parentElement) {
        if (nodes.indexOf(p) !== -1) return false;
        p = p.parentElement;
      }
      return true;
    });

    if (platform === "netease-web" && container.id === "g_player") {
      // The player bar also contains song metadata and controls.
      candidates = candidates.filter(function (node) {
        if (node.closest && node.closest(".time, .j-flag.time, [class*='comment']")) return false;
        return !!elementLyricTime(node, container) ||
          !!(node.closest && node.closest("[class*='lyric'], [class*='lrc'], .listlyric")) ||
          /^\s*\[\d{1,4}:\d{1,2}/.test(node.textContent || "");
      });
    }

    var entries = [];
    if (!candidates.length) {
      if (platform === "netease-web" && container.id === "g_player") return entries;
      if (container !== target || !(platform === "youtube-music" && String(container.tagName).toLowerCase() === "ytmusic-description-shelf-renderer")) {
        return lyricText(target).map(function (text) {
          return { text: text, timing: elementLyricTime(target, container), active: matches(target, ACTIVE_LYRIC) };
        });
      }
      // Read a shelf without a description wrapper, excluding its header and footer.
      for (var ci = 0; ci < container.childNodes.length; ci++) {
        var child = container.childNodes[ci];
        var childTexts = [];
        if (child.nodeType === 3) childTexts = String(child.nodeValue || "").split(/\r?\n/);
        else if (child.nodeType === 1 && !matches(child, "#header, .header, #footer, .footer, h1, h2")) childTexts = lyricText(child);
        for (var ct = 0; ct < childTexts.length; ct++) {
          var childText = normalizeText(childTexts[ct]);
          if (childText && !LYRIC_PLACEHOLDER.test(childText)) entries.push({ text: childText, timing: null, active: false });
        }
      }
      return entries;
    }

    for (var i = 0; i < candidates.length; i++) {
      var node = candidates[i];
      var parts = lyricText(node);
      var timing = elementLyricTime(node, container);
      var activeLine = matches(node, ACTIVE_LYRIC);
      if (!activeLine) {
        var highlighted = queryAll(node, ACTIVE_LYRIC);
        activeLine = highlighted.length > 0;
      }
      for (var j = 0; j < parts.length; j++) {
        // Multiple <br>-separated texts inside one timed line can be original + translation.
        // Preserve separate timed LRC text; keep the first text for an attribute-timed line.
        var part = parts[j];
        var lineTiming = timing;
        if (timing && j > 0 && !splitLrcText(part).times.length) continue;
        entries.push({ text: part, timing: lineTiming, active: activeLine && j === 0 });
      }
    }
    return entries;
  }

  function accessibleDocuments(doc) {
    var docs = [doc];
    for (var i = 0; i < docs.length && docs.length < 8; i++) {
      var frames = queryAll(docs[i], "iframe, frame");
      for (var j = 0; j < frames.length && docs.length < 8; j++) {
        try {
          var child = frames[j].contentDocument;
          if (child && docs.indexOf(child) === -1) docs.push(child);
        } catch (e) {}
      }
    }
    return docs;
  }

  function detailMismatch(doc, platform, title) {
    if (platform !== "netease-web" || !title) return false;
    var detail = firstText(doc, [".cnt .hd .tit em", ".cnt .hd .tit", ".n-song .tit"]);
    detail = normalizeText(detail);
    if (!detail) return false;
    return detail.toLowerCase() !== normalizeText(title).toLowerCase();
  }

  function extractWebLyrics(doc, options) {
    var opts = options || {};
    var d = doc || (typeof document !== "undefined" ? document : null);
    var empty = { status: "none", selector: "", lines: [], lrc: "", currentLine: null, nextLine: null, currentIndex: -1 };
    if (!d) return empty;
    var view = d.defaultView || null;
    var loc = opts.location || (view && view.location) || d.location || {};
    var platform = opts.platform || detectMusicPlatform(loc.hostname, loc.pathname);
    var selectors = LYRIC_CONTAINERS[platform];
    if (!selectors) return empty;

    var best = null;
    var rank = { none: 0, plain: 1, current: 2, synced: 3 };
    function consider(result) {
      if (result && (!best || rank[result.status] > rank[best.status])) best = result;
    }

    var docs = accessibleDocuments(d);
    for (var n = 0; n < docs.length; n++) {
      var currentDoc = docs[n];
      var mismatch = detailMismatch(currentDoc, platform, opts.title);
      for (var s = 0; s < selectors.length; s++) {
        var selector = selectors[s];
        var containers = queryAll(currentDoc, selector);
        if (selector === ".lyrics-line" && containers.length) {
          // Group individual lines into one lyric set per parent.
          var groups = [];
          var groupedEntries = [];
          for (var g = 0; g < containers.length; g++) {
            var lineEl = containers[g];
            if (lineEl.parentElement && lineEl.parentElement.closest && lineEl.parentElement.closest(".lyrics-line")) continue;
            groups.push(lineEl);
            groupedEntries = groupedEntries.concat(entriesFromContainer(lineEl, platform));
          }
          if (groups.length) consider(buildLyrics(groupedEntries, selector, opts));
          continue;
        }
        for (var c = 0; c < containers.length; c++) {
          var container = containers[c];
          if (platform === "youtube-music" && selector === "ytmusic-description-shelf-renderer" && !youtubeShelfIsLyrics(container)) continue;
          if (mismatch && !(container.id === "g_player" || (container.closest && container.closest("#g_player")))) continue;
          consider(buildLyrics(entriesFromContainer(container, platform), selector, opts));
          if (best && best.status === "synced") return best;
        }
      }

      if (platform === "netease-web" && !mismatch) {
        var fallbackSelectors = [
          "[class*='lyric'] [data-time]",
          "[class*='lrc'] [data-time]",
          "p[data-time]",
          "li[data-time]"
        ];
        for (var f = 0; f < fallbackSelectors.length; f++) {
          var timedNodes = innermost(queryAll(currentDoc, fallbackSelectors[f])).filter(function (el) {
            return !(el.closest && el.closest("[class*='comment'], .n-cmt, #comment-box"));
          });
          if (!timedNodes.length) continue;
          var es = [];
          for (var q = 0; q < timedNodes.length; q++) {
            var texts = lyricText(timedNodes[q]);
            if (texts.length) es.push({
              text: texts[0],
              timing: elementLyricTime(timedNodes[q], timedNodes[q].parentElement),
              active: matches(timedNodes[q], ACTIVE_LYRIC)
            });
          }
          consider(buildLyrics(es, fallbackSelectors[f], opts));
          if (best && best.status === "synced") return best;
        }
      }

      if (platform === "qq-web") {
        var on = queryAll(currentDoc, "[class*='lyric'] .on, [class*='lrc'] .on, [id*='lyric'] .on, [id*='lrc'] .on");
        if (on.length) {
          var parent = on[0].parentElement;
          var parentLooksLyric = parent && /lyric|lrc/i.test((parent.id || "") + " " + classBlob(parent));
          if (parentLooksLyric || String(on[0].tagName).toLowerCase() === "p") {
            // Bare p.on is accepted only within a lyric-related ancestor.
            var ancestor = on[0].closest && on[0].closest("[class*='lyric'], [class*='lrc'], [id*='lyric'], [id*='lrc']");
            if (parentLooksLyric || ancestor) {
              var scope = parent || ancestor;
              consider(buildLyrics(entriesFromContainer(scope, platform), ".on", opts));
            }
          }
        }
      }
      if (best && best.status === "synced") return best;
    }
    return best || empty;
  }

  function createLyricTracker() {
    var key = null;
    var history = [];
    var previousLine = null;
    var previousIndex = -1;
    var previousPosition = null;

    function reset() {
      key = null;
      history = [];
      previousLine = null;
      previousIndex = -1;
      previousPosition = null;
    }

    function apply(payload, lyrics) {
      if (!payload) return payload;
      var nextKey = [payload.source || "", payload.title || "", payload.artist || ""].join("\n");
      if (key !== nextKey) {
        reset();
        key = nextKey;
      }
      if (!lyrics || lyrics.status === "none" || lyrics.status === "plain") return payload;
      if (lyrics.status === "synced") {
        if (lyrics.lrc) payload.lyricsLrc = lyrics.lrc;
        return payload;
      }
      if (lyrics.status === "current" && lyrics.currentLine) {
        var pos = typeof payload.positionMs === "number" && isFinite(payload.positionMs) ? Math.max(0, Math.round(payload.positionMs)) : 0;
        if (previousPosition != null && pos + 2000 < previousPosition) {
          history = [];
          previousLine = null;
        }
        if (!history.length || previousLine !== lyrics.currentLine || previousIndex !== lyrics.currentIndex) {
          history = history.filter(function (line) { return line.timeMs < pos; });
          history.push({ timeMs: pos, text: lyrics.currentLine });
          if (history.length > 100) history.shift();
          previousLine = lyrics.currentLine;
          previousIndex = lyrics.currentIndex;
        }
        previousPosition = pos;
        payload.lyricsLrc = limitLrc(history);
      }
      return payload;
    }

    return { apply: apply, reset: reset };
  }

  var DOUYIN_CONTAINER_SELECTORS = [
    '[data-e2e="chat-list"]',
    '[data-e2e="chat-room"]',
    ".webcast-chatroom___list",
    '[class*="webcast-chatroom___list"]',
    ".webcast-chatroom",
    '[class*="webcast-chatroom"]'
  ];

  var TIKTOK_CONTAINER_SELECTORS = [
    '[data-e2e="chat-message-list"]',
    '[data-e2e="chat-list"]',
    '[data-e2e="live-chat"]',
    '[class*="DivChatMessageList"]',
    '[class*="ChatMessageList"]',
    '[class*="chat-message-list"]',
    '[class*="DivChatContainer"]',
    ".chat-container",
    '[class*="chatroom"]',
    '[class*="chat-room"]'
  ];

  var BILIBILI_CONTAINER_SELECTORS = ["#chat-items", ".chat-history-panel", ".chat-item-list", ".chat-items", ".chat-list", "#chat-vm"];

  function findChatSelector(doc, platform, items) {
    var containers = platform === "bilibili" ? BILIBILI_CONTAINER_SELECTORS : platform === "tiktok" ? TIKTOK_CONTAINER_SELECTORS : DOUYIN_CONTAINER_SELECTORS;
    var rows = platform === "bilibili" ? BILIBILI_ROW_SELECTORS : platform === "tiktok" ? TIKTOK_ROW_SELECTORS : DOUYIN_ROW_SELECTORS;

    function findContainer(requireMessages) {
      for (var i = 0; i < containers.length; i++) {
        var list = queryAll(doc, containers[i]);
        for (var j = 0; j < list.length; j++) {
          var el = list[j];
          var isRow = rows.some(function (sel) { return matches(el, sel); });
          if (isRow) continue;
          if (!requireMessages) return containers[i];
          for (var k = 0; k < items.length; k++) {
            if (el.contains && el.contains(items[k].node)) return containers[i];
          }
        }
      }
      return "";
    }

    var found = items.length ? findContainer(true) : "";
    if (found) return found;
    for (var r = 0; r < rows.length; r++) {
      var matchedRows = queryAll(doc, rows[r]);
      for (var m = 0; m < items.length; m++) {
        if (matchedRows.indexOf(items[m].node) !== -1 || matches(items[m].node, rows[r])) return rows[r];
      }
    }
    found = findContainer(false);
    if (found) return found;
    for (var q = 0; q < rows.length; q++) {
      if (queryAll(doc, rows[q]).length) return rows[q];
    }
    return "";
  }

  function diagnosePage(doc, options) {
    var opts = options || {};
    var view = doc && doc.defaultView;
    var loc = opts.location || (view && view.location) || (doc && doc.location) || {};
    var chat = detectChatPlatform(loc.hostname, loc.pathname);
    var music = detectMusicPlatform(loc.hostname, loc.pathname);
    var platform = chat || music;
    if (!platform) {
      return { ok: true, supported: false, kind: "unsupported", platform: "", platformLabel: "非支持页面" };
    }
    var enabled = opts.enabled !== false;
    if (chat) {
      var items = chat === "bilibili" ? extractBilibiliMessages(doc) : chat === "tiktok" ? extractTikTokMessages(doc) : extractDouyinMessages(doc);
      var selector = findChatSelector(doc, chat, items);
      var source = opts.messages && opts.messages.length ? opts.messages : items;
      // If captured history exists but the current DOM has messages, prefer history
      // maintained by the content script; it includes the current scan.
      return {
        ok: true,
        supported: true,
        kind: "chat",
        platform: chat,
        platformLabel: PLATFORM_LABELS[chat],
        selector: selector || "未命中弹幕容器",
        enabled: enabled,
        visibleCount: items.length,
        messages: source.slice(-5).map(function (item) {
          return {
            username: String(item.username || "").slice(0, 120),
            message: String(item.message || "").slice(0, 500)
          };
        })
      };
    }

    var docs = accessibleDocuments(doc);
    var snap = null;
    var selectedDoc = doc;
    for (var i = 0; i < docs.length; i++) {
      var candidate = extractWebMusic(docs[i], {
        platform: music,
        navigator: i === 0 ? opts.navigator : undefined,
        location: loc,
        includeLyrics: false
      });
      if (candidate && !snap) {
        snap = candidate;
        selectedDoc = docs[i];
      }
      if (candidate && pickMedia(docs[i])) {
        snap = candidate;
        selectedDoc = docs[i];
        if (candidate.state === "playing") break;
      }
    }
    var lyrics = extractWebLyrics(selectedDoc, {
      platform: music,
      title: snap && snap.title,
      positionMs: snap && snap.positionMs,
      durationMs: snap && snap.durationMs
    });
    if (lyrics.status === "none" && selectedDoc !== doc) {
      lyrics = extractWebLyrics(doc, {
        platform: music,
        title: snap && snap.title,
        positionMs: snap && snap.positionMs,
        durationMs: snap && snap.durationMs
      });
    }
    return {
      ok: true,
      supported: true,
      kind: "music",
      platform: music,
      platformLabel: PLATFORM_LABELS[music],
      enabled: enabled,
      ad: music === "youtube" && youtubeAdShowing(doc),
      track: snap ? {
        title: snap.title,
        artist: snap.artist || "",
        state: snap.state,
        positionMs: snap.positionMs,
        durationMs: snap.durationMs
      } : null,
      lyrics: {
        status: lyrics.status,
        selector: lyrics.selector,
        count: lyrics.lines.length,
        currentLine: lyrics.currentLine,
        nextLine: lyrics.nextLine
      }
    };
  }

  function extractWebMusic(doc, options) {
    var opts = options || {};
    var documentRef = doc || (typeof document !== "undefined" ? document : null);
    if (!documentRef) return null;
    var view = documentRef.defaultView || (typeof window !== "undefined" ? window : null);
    var nav = opts.navigator || (view && view.navigator) || null;
    var loc = opts.location || (view && view.location) || documentRef.location || {};
    var platform = opts.platform || detectMusicPlatform(loc.hostname, loc.pathname);
    if (platform === "youtube" && youtubeAdShowing(documentRef)) return null;

    var session = null;
    try {
      session = nav && nav.mediaSession ? nav.mediaSession.metadata : null;
    } catch (e) {
      session = null;
    }

    var title = normalizeText(session && session.title);
    var artist = normalizeText(session && session.artist);
    var album = normalizeText(session && session.album);
    var coverUrl = artworkUrl(session);
    var fallback = siteFallback(documentRef, platform);

    if (!title) {
      title = fallback.title;
      artist = artist || fallback.artist;
      album = album || fallback.album;
      if (!coverUrl) coverUrl = fallback.coverUrl;
    } else {
      if (!artist) artist = fallback.artist;
      if (!album) album = fallback.album;
      if (!coverUrl) coverUrl = fallback.coverUrl;
    }
    if (!title) return null;

    var media = pickMedia(documentRef);
    var positionMs = null;
    var durationMs = null;
    var state = "playing";
    if (media) {
      if (isFinite(media.currentTime)) positionMs = Math.round(media.currentTime * 1000);
      if (isFinite(media.duration) && media.duration > 0) durationMs = Math.round(media.duration * 1000);
      state = media.paused || media.ended ? "paused" : "playing";
      if (media.ended) state = "stopped";
    }
    if (positionMs == null && fallback.clock && fallback.clock.positionMs != null) positionMs = fallback.clock.positionMs;
    if (durationMs == null && fallback.clock && fallback.clock.durationMs) durationMs = fallback.clock.durationMs;
    try {
      if (!media && nav && nav.mediaSession && nav.mediaSession.playbackState === "paused") state = "paused";
    } catch (e) {}

    var payload = {
      title: title,
      artist: artist || "",
      state: state,
      source: platform || "web"
    };
    if (album) payload.album = album;
    if (coverUrl) payload.coverUrl = coverUrl;
    if (positionMs != null) payload.positionMs = positionMs;
    if (durationMs != null) payload.durationMs = durationMs;
    if (opts.includeLyrics !== false) {
      try {
        var lyrics = extractWebLyrics(documentRef, {
          platform: platform,
          title: title,
          positionMs: positionMs,
          durationMs: durationMs
        });
        if (opts.lyricTracker) opts.lyricTracker.apply(payload, lyrics);
        else if (lyrics.status === "synced" && lyrics.lrc) payload.lyricsLrc = lyrics.lrc;
        else if (lyrics.status === "current" && lyrics.currentLine) {
          payload.lyricsLrc = formatLrcTime(positionMs || 0) + lyrics.currentLine;
        }
      } catch (e) {
        // Lyric extraction must never prevent track and progress synchronization.
      }
    }
    return payload;
  }

  function createMusicPushGate(options) {
    var opts = options || {};
    var heartbeatMs = opts.heartbeatMs > 0 ? opts.heartbeatMs : MUSIC_HEARTBEAT_MS;
    var seekJumpMs = opts.seekJumpMs > 0 ? opts.seekJumpMs : MUSIC_SEEK_JUMP_MS;
    var last = null;

    function shouldPush(snapshot, now) {
      if (!snapshot || !normalizeText(snapshot.title)) return false;
      var t = typeof now === "number" ? now : Date.now();
      if (!last) {
        last = copy(snapshot, t);
        return true;
      }
      var trackChanged = snapshot.title !== last.title || (snapshot.artist || "") !== (last.artist || "");
      var stateChanged = snapshot.state !== last.state;
      var elapsed = last.state === "playing" ? Math.max(0, t - last.at) : 0;
      var expected = (last.positionMs || 0) + elapsed;
      var current = snapshot.positionMs == null ? expected : snapshot.positionMs;
      var seek = Math.abs(current - expected) > seekJumpMs;
      var heartbeat = snapshot.state === "playing" && t - last.at >= heartbeatMs;
      var lyricsChanged = !!snapshot.lyricsLrc && snapshot.lyricsLrc !== last.lyricsLrc;
      var push = trackChanged || stateChanged || seek || heartbeat || lyricsChanged;
      if (push) last = copy(snapshot, t);
      return push;
    }

    function copy(snapshot, t) {
      return {
        title: snapshot.title,
        artist: snapshot.artist || "",
        state: snapshot.state,
        positionMs: snapshot.positionMs || 0,
        lyricsLrc: snapshot.lyricsLrc || "",
        at: t
      };
    }

    function reset() {
      last = null;
    }

    return { shouldPush: shouldPush, reset: reset };
  }

  var api = {
    CHAT_RING_LIMIT: CHAT_RING_LIMIT,
    CHAT_BUCKET_MS: CHAT_BUCKET_MS,
    MUSIC_HEARTBEAT_MS: MUSIC_HEARTBEAT_MS,
    MUSIC_SEEK_JUMP_MS: MUSIC_SEEK_JUMP_MS,
    normalizeText: normalizeText,
    clockToMs: clockToMs,
    createChatDeduper: createChatDeduper,
    extractDouyinMessages: extractDouyinMessages,
    extractTikTokMessages: extractTikTokMessages,
    extractBilibiliMessages: extractBilibiliMessages,
    detectChatPlatform: detectChatPlatform,
    detectMusicPlatform: detectMusicPlatform,
    extractWebMusic: extractWebMusic,
    extractWebLyrics: extractWebLyrics,
    createLyricTracker: createLyricTracker,
    diagnosePage: diagnosePage,
    createMusicPushGate: createMusicPushGate
  };

  root.SongRateExtractors = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
