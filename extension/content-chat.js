/* Bilibili / Douyin / TikTok live chat content script. */
(function () {
  "use strict";

  var X = globalThis.SongRateExtractors;
  if (!X) return;

  var platform = X.detectChatPlatform(location.hostname, location.pathname);
  var recentMessages = [];
  var recentSeen = new WeakMap();
  var recentPath = location.pathname;

  function rememberRecent(items) {
    if (recentPath !== location.pathname) {
      recentMessages = [];
      recentSeen = new WeakMap();
      recentPath = location.pathname;
    }
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var key = JSON.stringify([item.username, item.message]);
      if (item.node && recentSeen.get(item.node) === key) continue;
      if (item.node) recentSeen.set(item.node, key);
      recentMessages.push({ username: item.username, message: item.message });
      if (recentMessages.length > 5) recentMessages.shift();
    }
  }

  var chatEnabled = false;
  var enabled = false;
  var observer = null;
  var deduper = X.createChatDeduper();
  var primed = false;
  var primeTimer = null;
  var scanTimer = null;
  var navTimer = null;
  var capturePath = location.pathname;
  var currentHref = location.href;

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg || msg.type !== "SONGRATE_DIAGNOSE") return false;
    var report;
    try {
      var currentPlatform = X.detectChatPlatform(location.hostname, location.pathname);
      if (currentPlatform) {
        var items = currentPlatform === "bilibili" ? X.extractBilibiliMessages(document) : currentPlatform === "tiktok" ? X.extractTikTokMessages(document) : X.extractDouyinMessages(document);
        rememberRecent(items);
      }
      report = X.diagnosePage(document, {
        location: location,
        enabled: enabled,
        messages: recentMessages
      });
      if (currentPlatform && currentPlatform !== platform) report.captureInactive = true;
    } catch (e) {
      report = { ok: false, supported: !!platform, kind: "error", platform: platform, error: "读取当前页面失败，请刷新页面后重试" };
    }
    report.topFrame = true;
    if (msg.collect && msg.requestId) {
      try {
        chrome.runtime.sendMessage({ type: "songrate:diagnostic-report", requestId: msg.requestId, report: report }).catch(function () {});
      } catch (e) {}
    }
    sendResponse(report);
    return false;
  });

  function extract() {
    if (!platform) return [];
    return platform === "bilibili" ? X.extractBilibiliMessages(document) : platform === "tiktok" ? X.extractTikTokMessages(document) : X.extractDouyinMessages(document);
  }

  function send(item) {
    try {
      chrome.runtime.sendMessage({
        type: "songrate:chat",
        payload: {
          platform: item.platform,
          userId: item.userId,
          username: item.username,
          message: item.message,
          timestamp: Date.now()
        }
      }).catch(function () {});
    } catch (e) {}
  }

  function scan(emitNew) {
    if (capturePath !== location.pathname || currentHref !== location.href) {
      checkNavigation();
      return;
    }
    if (!platform || !X.detectChatPlatform(location.hostname, location.pathname)) return;
    var items = extract();
    rememberRecent(items);
    var now = Date.now();
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!primed || !emitNew) {
        deduper.markSeen(item, now, item.node);
        continue;
      }
      if (deduper.accept(item, now, item.node)) send(item);
    }
    if (platform === "bilibili" && (!primed || !emitNew)) {
      var captured = new Set(items.map(function (item) { return item.node; }));
      var initialRows = document.querySelectorAll(".chat-item.danmaku-item, [data-danmaku]");
      for (var r = 0; r < initialRows.length; r++) {
        if (!captured.has(initialRows[r])) deduper.markSeen(null, now, initialRows[r]);
      }
    }
    if (!primed && items.length) primed = true;
  }

  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      if (enabled) scan(true);
    }, 80);
  }

  function start() {
    platform = X.detectChatPlatform(location.hostname, location.pathname);
    capturePath = location.pathname;
    currentHref = location.href;
    if (!platform) {
      enabled = false;
      return;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (primeTimer) {
      clearTimeout(primeTimer);
      primeTimer = null;
    }
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
    enabled = true;
    primed = false;
    deduper = X.createChatDeduper();
    scan(false);
    if (!primed) {
      primeTimer = setTimeout(function () {
        primed = true;
        primeTimer = null;
      }, 2500);
    }
    observer = new MutationObserver(function () {
      scheduleScan();
    });
    var observerOptions = {
      childList: true,
      subtree: true,
      characterData: true
    };
    if (platform === "bilibili") {
      observerOptions.attributes = true;
      observerOptions.attributeFilter = ["data-uid", "data-uname", "data-danmaku", "class"];
    }
    observer.observe(document.documentElement || document.body, observerOptions);
  }

  function stop() {
    enabled = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (primeTimer) {
      clearTimeout(primeTimer);
      primeTimer = null;
    }
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
  }

  function checkNavigation() {
    var nextPlatform = X.detectChatPlatform(location.hostname, location.pathname);
    var locationChanged = location.pathname !== capturePath || location.href !== currentHref;
    if (!nextPlatform) {
      platform = null;
      capturePath = location.pathname;
      currentHref = location.href;
      if (enabled) stop();
      return;
    }
    if (nextPlatform !== platform || locationChanged) {
      platform = nextPlatform;
      capturePath = location.pathname;
      currentHref = location.href;
      if (chatEnabled) {
        stop();
        start();
      }
      return;
    }
    if (chatEnabled && !enabled) {
      platform = nextPlatform;
      start();
    }
  }

  function startNavigationWatcher() {
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("popstate", checkNavigation);
    }
    if (!navTimer) {
      navTimer = setInterval(checkNavigation, 1000);
    }
  }

  function apply(nextEnabled) {
    chatEnabled = !!nextEnabled;
    if (chatEnabled) {
      checkNavigation();
      if (platform && !enabled) start();
    } else {
      stop();
    }
  }

  startNavigationWatcher();

  chrome.storage.local.get({ chatEnabled: true }, function (stored) {
    apply(stored.chatEnabled !== false);
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "local" || !changes.chatEnabled) return;
    apply(changes.chatEnabled.newValue !== false);
  });
})();
