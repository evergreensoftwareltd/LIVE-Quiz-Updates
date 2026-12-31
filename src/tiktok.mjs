// Reads TikTok LIVE chat for one username with the open-source, UNOFFICIAL `tiktok-live-connector`
// library (not a TikTok API: it may stop working when TikTok changes things). Read-only — it never
// posts anything to TikTok and needs no TikTok login.
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from "tiktok-live-connector";

export class TikTokChat {
  constructor({ onChat, onStatus }) {
    this.onChat = onChat;
    this.onStatus = onStatus;
    this.username = "";
    this.signKey = "";
    this.conn = null;
    this.stopping = true;
    this.attempt = 0;
    this.timer = null;
    this.status = { state: "off", message: "Not connected", viewers: null };
  }

  setStatus(state, message, extra = {}) {
    this.status = { ...this.status, state, message, ...extra };
    this.onStatus?.(this.status);
  }

  start(username, signKey = "") {
    this.stop();
    this.username = String(username || "").replace(/^@/, "").trim();
    this.signKey = String(signKey || "").trim();
    if (!this.username) {
      this.setStatus("error", "Type your TikTok username first.");
      return;
    }
    this.stopping = false;
    this.attempt = 0;
    void this.connect();
  }

  stop() {
    this.stopping = true;
    clearTimeout(this.timer);
    try {
      this.conn?.removeAllListeners?.();
      this.conn?.disconnect?.();
    } catch {
      /* ignore */
    }
    this.conn = null;
    this.setStatus("off", "Not connected", { viewers: null });
  }

  schedule(ms) {
    if (this.stopping) return;
    this.attempt++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.connect(), ms ?? Math.min(60000, 3000 * this.attempt));
  }

  async connect() {
    if (this.stopping) return;
    try {
      this.conn?.removeAllListeners?.();
      this.conn?.disconnect?.();
    } catch {
      /* ignore */
    }
    this.setStatus("connecting", `Connecting to @${this.username}'s LIVE chat…`);
    const c = new TikTokLiveConnection(this.username, {
      signApiKey: this.signKey || undefined,
      processInitialData: false,
    });
    this.conn = c;
    const who = (u) => ({
      // userId never changes; displayId is the @username; nickname is the display name.
      id: String(u?.id || u?.userId || u?.displayId || u?.uniqueId || u?.secUid || u?.nickname || ""),
      name: u?.nickname || u?.displayId || u?.uniqueId || "Someone",
      avatar: u?.avatarThumb?.urlList?.[0] || null,
    });
    c.on(WebcastEvent.CHAT, (m) => {
      const u = who(m.user);
      this.onChat?.({ ...u, text: m.content ?? m.comment ?? "" });
    });
    c.on(WebcastEvent.ROOM_USER, (m) => {
      const n = Number(m.total ?? m.viewerCount ?? 0);
      if (n > 0) this.setStatus("connected", "Reading your LIVE chat", { viewers: n });
    });
    c.on(WebcastEvent.STREAM_END, () => {
      this.setStatus("waiting", "Your TikTok LIVE ended. Waiting for you to go live again…", { viewers: null });
      this.schedule(20000);
    });
    c.on(ControlEvent.DISCONNECTED, () => {
      if (this.stopping || this.conn !== c) return;
      this.setStatus("connecting", "Chat connection dropped — reconnecting…");
      this.schedule();
    });
    try {
      await c.connect();
      if (this.conn !== c) return;
      this.attempt = 0;
      this.setStatus("connected", "Reading your LIVE chat");
    } catch (e) {
      if (this.conn !== c) return;
      const text = String(e?.message || e);
      if (/offline|not live|isn't live|UserOffline/i.test(text) || e?.constructor?.name === "UserOfflineError") {
        this.setStatus("waiting", `@${this.username} isn't LIVE yet — it connects by itself once you go live.`, { viewers: null });
        this.schedule(15000);
      } else if (/rate|limit|429/i.test(text)) {
        this.setStatus("error", "TikTok's chat service is busy (rate limit). Trying again in a minute. A free Euler Stream key (Settings) raises the limit.");
        this.schedule(60000);
      } else if (/not found|user.*exist/i.test(text)) {
        this.setStatus("error", `TikTok user @${this.username} wasn't found. Check the username (no @ needed).`);
        this.schedule(60000);
      } else {
        this.setStatus("error", `Couldn't read the chat: ${text.slice(0, 200)}`);
        this.schedule();
      }
    }
  }
}
