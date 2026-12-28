// Dependency-free, versioned iframe bridge. This file runs in the host page.
(() => {
  const script = document.currentScript;
  if (!script?.src) return;
  const origin = new URL(script.src).origin;
  if (window.AnveioCalendar) {
    if (window.AnveioCalendar.origin === origin) window.AnveioCalendar.scan();
    return;
  }
  const channel = "anveio.calendar/v1";
  const instances = new WeakMap();
  const descriptions = new Map();
  let instructions;
  function describe(url, count) {
    // Strip query strings and fragments. Only publish the booking URL already
    // embedded on this page. A repeated widget gets a single entry.
    const key = url.origin + url.pathname;
    const total = (descriptions.get(key) || 0) + count;
    if (total > 0) descriptions.set(key, total);
    else descriptions.delete(key);
    if (!descriptions.size) {
      instructions?.remove();
      return;
    }
    if (!instructions) {
      instructions = document.createElement("script");
      instructions.id = "anveio-calendar-instructions";
      instructions.type = "text/markdown";
    }
    instructions.textContent = [
      "# Book on Anveio Calendar",
      ...(descriptions.size > 1 ? ["Ask the visitor which meeting to use."] : []),
      "Confirm the visitor’s choice and answers before making a booking.",
      ...Array.from(descriptions.keys(), (link) => "- " + link + ".md"),
    ].join("\n");
    if (!instructions.isConnected) document.head.append(instructions);
  }
  const emit = (element, name) =>
    element.dispatchEvent(new CustomEvent("anveio:" + name, { bubbles: true }));
  const contrast = (hex) => {
    const n = Number.parseInt(hex.slice(1), 16);
    const light = [n >> 16, (n >> 8) & 255, n & 255]
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return light[0] * 0.2126 + light[1] * 0.7152 + light[2] * 0.0722 > 0.179 ? "#000" : "#fff";
  };
  function mount(element, options = {}) {
    if (!(element instanceof HTMLElement))
      throw new TypeError("Supply an element for the calendar.");
    if (instances.has(element)) return instances.get(element);
    const cfg = Object.assign(Object.create(null), element.dataset, options);
    const url = new URL(cfg.url || cfg.anveioCalendar, origin);
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      url.hash ||
      !/^\/calendar\/(?:p\/[a-z0-9-]+\/[a-z0-9-]+|i\/[a-f0-9-]+)$/.test(url.pathname)
    )
      throw new Error("Only Anveio booking links can be embedded.");
    if (!["https:", "http:"].includes(location.protocol))
      throw new Error("Serve this page over HTTP or HTTPS.");
    const mode = cfg.display || "inline";
    if (!["inline", "floating", "click"].includes(mode)) throw new Error("Unsupported display.");
    const accent = /^#[a-f0-9]{6}$/i.test(cfg.accent) ? cfg.accent : "#0c604e";
    const params = url.searchParams;
    params.set("embed", "1");
    params.set("parentOrigin", location.origin);
    params.set("accent", accent);
    if (["light", "dark", "system"].includes(cfg.theme)) params.set("theme", cfg.theme);
    if (["month", "column", "week"].includes(cfg.layout)) params.set("layout", cfg.layout);
    const frame = document.createElement("iframe");
    frame.title = cfg.label || "Book a meeting";
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.style.cssText =
      "display:block;width:100%;height:680px;border:0;border-radius:12px;color-scheme:auto";
    const signal = new AbortController();
    const listen = (target, event, handler) =>
      target.addEventListener(event, handler, { signal: signal.signal });
    let dialog,
      trigger,
      started = false;
    function start() {
      if (started) return;
      started = true;
      frame.src = url.href;
    }
    function open(event) {
      event?.preventDefault();
      if (!element.isConnected || signal.signal.aborted) return;
      start();
      if (dialog && !dialog.open) {
        dialog.showModal();
        emit(element, "opened");
      }
    }
    function close() {
      dialog?.close();
    }
    function destroy() {
      if (signal.signal.aborted) return;
      describe(url, -1);
      signal.abort();
      frame.remove();
      dialog?.remove();
      if (mode === "floating") trigger.remove();
      instances.delete(element);
    }
    listen(window, "message", (e) => {
      if (
        e.origin !== origin ||
        !frame.contentWindow ||
        e.source !== frame.contentWindow ||
        e.data?.channel !== channel
      )
        return;
      const { event, height } = e.data;
      if (event === "resize" && Number.isFinite(height)) {
        frame.style.height = Math.min(Math.max(Math.ceil(height), 220), 4500) + "px";
      } else if (event === "ready") {
        if (cfg.prefill && typeof cfg.prefill === "object") {
          const { name, email } = cfg.prefill;
          frame.contentWindow.postMessage({ channel, event: "prefill", name, email }, origin);
        }
        emit(element, "ready");
      } else if (event === "close") close();
      else if (["selected", "confirmed", "requested", "rescheduled", "cancelled"].includes(event))
        emit(element, event);
    });
    if (mode === "inline") {
      element.append(frame);
      start();
    } else {
      dialog = document.createElement("dialog");
      dialog.setAttribute("aria-label", frame.title);
      dialog.style.cssText =
        "padding:0;border:0;border-radius:16px;margin:auto;width:min(1120px,96vw);max-width:96vw;max-height:94dvh;background:#f5f6f6;box-shadow:0 20px 90px #0004,0 0 0 100vmax #0007";
      const x = document.createElement("button");
      x.type = "button";
      x.textContent = "×";
      x.setAttribute("aria-label", "Close calendar");
      x.style.cssText =
        "display:block;position:sticky;top:4px;margin:4px 6px 4px auto;width:32px;height:32px;border:1px solid #ddd;border-radius:50%;cursor:pointer;background:white;color:#151515;font:24px/1 sans-serif;z-index:1";
      dialog.append(x, frame);
      document.body.append(dialog);
      listen(x, "click", close);
      listen(dialog, "close", () => emit(element, "closed"));
      trigger = element;
      if (mode === "floating") {
        trigger = document.createElement("button");
        trigger.type = "button";
        trigger.textContent = frame.title;
        trigger.style.cssText =
          "position:fixed;bottom:20px;" +
          (cfg.side === "left" ? "left" : "right") +
          ":20px;padding:14px 20px;border:0;border-radius:28px;box-shadow:0 5px 25px #0003;cursor:pointer;z-index:2147483600;max-width:calc(100vw - 40px);font:600 15px/1.3 system-ui;background:" +
          accent +
          ";color:" +
          contrast(accent);
        element.append(trigger);
      }
      listen(trigger, "click", open);
    }
    const api = { open, close, destroy };
    instances.set(element, api);
    describe(url, 1);
    return api;
  }
  function scan() {
    for (const node of document.querySelectorAll("[data-anveio-calendar]")) {
      try {
        mount(node);
      } catch {
        emit(node, "error");
      }
    }
  }
  window.AnveioCalendar = Object.freeze({ origin, mount, scan });
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", scan, { once: true });
  else scan();
})();
