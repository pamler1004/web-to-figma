const ENGINE_FILES = ["capture.js", "runner.js"];
const CONCURRENCY_KEY = "proxyFetchConcurrency";
const DEFAULT_CONCURRENCY = 8;
const CONCURRENCY_OPTIONS = new Set([4, 6, 8, 10, 12, 16, 20]);
const FETCH_TIMEOUT_MS = 8000;
const MAX_ASSET_BYTES = 24 * 1024 * 1024;
const MAX_CACHE_CHARS = 12 * 1024 * 1024;

const queue = [];
const inFlight = new Map();
const cache = new Map();
let cacheChars = 0;
let active = 0;
let concurrency = DEFAULT_CONCURRENCY;

async function openToolbar(tabId, mode) {
  const [{ documentId }] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "ISOLATED",
    files: [...ENGINE_FILES, "inpage-toolbar.js"],
  });
  await chrome.scripting.executeScript({
    target: { tabId, documentIds: [documentId] },
    args: [mode ?? null],
    func: (mode) => { window.webToFigmaOpenToolbar(mode); },
  });
}

async function prepareElementFrames(tabId, origin) {
  const frames = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    args: [origin],
    func: (origin) => {
      if (window === top || location.origin !== origin) return false;
      const iframe = window.frameElement;
      return Boolean(iframe?.clientWidth && iframe.clientHeight);
    },
  });
  const documents = frames.filter(({ result }) => result);
  // Pin injection to the discovered document if a frame navigates in the meantime.
  await Promise.allSettled(documents.map(({ documentId }) => chrome.scripting.executeScript({
    target: { tabId, documentIds: [documentId] },
    files: ENGINE_FILES,
  })));
}

function setConcurrency(value) {
  const numeric = value === "infinite" || value === "∞" ? 20 : Number(value);
  concurrency = CONCURRENCY_OPTIONS.has(numeric) ? numeric : DEFAULT_CONCURRENCY;
  pumpQueue();
}

let concurrencyChanged = false;
const configurationReady = chrome.storage.local.get({
  [CONCURRENCY_KEY]: DEFAULT_CONCURRENCY,
}).then((settings) => {
  if (!concurrencyChanged) setConcurrency(settings[CONCURRENCY_KEY]);
}).catch(() => {});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[CONCURRENCY_KEY]) return;
  concurrencyChanged = true;
  setConcurrency(changes[CONCURRENCY_KEY].newValue);
});

function pumpQueue() {
  while (active < concurrency && queue.length) {
    const { url, resolve } = queue.shift();
    active++;
    fetchAsset(url).then(resolve).finally(() => {
      active--;
      pumpQueue();
    });
  }
}

async function readLimitedBody(response) {
  if (!response.body || Number(response.headers.get("content-length")) > MAX_ASSET_BYTES) {
    await response.body?.cancel();
    throw new Error("图片超出大小限制或内容为空");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_ASSET_BYTES) {
        await reader.cancel();
        throw new Error("图片超出大小限制");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!length) throw new Error("图片内容为空");
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

function toBase64(bytes) {
  let binary = "";
  const chunk = 32768;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function remember(url, result) {
  const size = result.base64.length;
  if (size > MAX_CACHE_CHARS) return;
  while (cacheChars + size > MAX_CACHE_CHARS) {
    const [oldest, oldResult] = cache.entries().next().value;
    cache.delete(oldest);
    cacheChars -= oldResult.base64.length;
  }
  cache.set(url, result);
  cacheChars += size;
}

async function fetchAsset(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { credentials: "omit", signal: controller.signal });
    const { status } = response;
    if (!response.ok) {
      await response.body?.cancel();
      return { ok: false, status, error: `HTTP_${status}` };
    }

    const contentType = response.headers.get("content-type") || "application/octet-stream";
    if (!/^image\//i.test(contentType) && !/^(application\/octet-stream|binary\/octet-stream)(;|$)/i.test(contentType)) {
      await response.body?.cancel();
      return { ok: false, status, error: "响应不是图片" };
    }
    const base64 = toBase64(await readLimitedBody(response));
    const result = { ok: true, status, contentType, base64, cacheHit: "miss" };
    remember(url, result);
    return result;
  } catch (error) {
    return { ok: false, status: 0, error: String(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function proxyFetchAsset(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
      throw new Error("不支持此图片地址");
    }
  } catch {
    return { ok: false, error: "不支持此图片地址" };
  }
  await configurationReady;

  const key = url.href;
  if (cache.has(key)) {
    const result = cache.get(key);
    cache.delete(key);
    cache.set(key, result);
    return { ...result, cacheHit: "memory" };
  }
  if (inFlight.has(key)) return inFlight.get(key);

  const task = new Promise((resolve) => queue.push({ url: key, resolve })).finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  pumpQueue();
  return task;
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;
  try {
    await openToolbar(tab.id);
  } catch (error) {
    console.error("Toolbar injection failed:", error);
  }
});

async function handleCaptureCommand(command, tab) {
  if (!tab?.id) return;
  const mode = command === "capture-element" ? "element" : "screen";
  try {
    await openToolbar(tab.id, mode);
  } catch (error) {
    console.error("Keyboard capture failed:", error);
  }
}

chrome.commands.onCommand.addListener(handleCaptureCommand);

let tabActivation = 0;
let nextPreviewTime = 0;
chrome.tabs.onActivated.addListener(() => { tabActivation++; });

async function captureVisiblePage({ id, windowId, url }, options) {
  const activation = tabActivation;
  const now = Date.now();
  const turn = Math.max(now, nextPreviewTime);
  nextPreviewTime = turn + 520; // Chrome allows two visible-tab captures per second.
  if (turn > now) await new Promise((resolve) => setTimeout(resolve, turn - now));
  if (activation !== tabActivation) return null;
  const before = await chrome.tabs.get(id);
  if (!before.active || before.windowId !== windowId || before.url !== url || before.pendingUrl) return null;
  const image = await chrome.tabs.captureVisibleTab(windowId, options);
  const after = await chrome.tabs.get(id);
  return after.active && after.windowId === windowId && after.url === url
    && !after.pendingUrl && activation === tabActivation ? image : null;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "FIGMA_PREPARE_ELEMENT_FRAMES" && sender.tab?.id && sender.frameId === 0) {
    prepareElementFrames(sender.tab.id, sender.origin).then(sendResponse, () => sendResponse(null));
    return true;
  }
  if (message?.type === "FIGMA_CAPTURE_SHORTCUTS" && sender.tab?.id && sender.frameId === 0) {
    chrome.commands.getAll().then(sendResponse, () => sendResponse([]));
    return true;
  }
  const preview = message?.type === "FIGMA_CAPTURE_PREVIEW";
  if ((preview || message?.type === "FIGMA_CAPTURE_SCREENSHOT") && sender.tab?.id && sender.frameId === 0) {
    const options = preview ? { format: "jpeg", quality: 65 } : { format: "png" };
    captureVisiblePage({ ...sender.tab, url: sender.url }, options).then(sendResponse, () => sendResponse(null));
    return true;
  }
  if (message?.type === "FIGMA_CAPTURE_FETCH_ASSET" && sender.tab
    && (sender.frameId === 0 || sender.tab.url && sender.origin === new URL(sender.tab.url).origin)) {
    proxyFetchAsset(message.url).then(sendResponse);
    return true;
  }
  if (message?.type === "FIGMA_CAPTURE_START" && sender.url === chrome.runtime.getURL("popup.html")) {
    chrome.tabs.query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (!tab?.id) throw new Error("没有可采集的标签页");
        return openToolbar(tab.id);
      })
      .then(() => sendResponse({ ok: true }), (error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
});
