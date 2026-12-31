// For testing only: pretends to be LIVE Quiz 1.5.0, which never closed and had no Quit.
import http from "node:http";
const state = (host) => ({ t: "state", settings: {}, quiz: {}, ...(host ? { version: "1.5.0" } : {}) });
http
  .createServer((req, res) => {
    if (!req.url.startsWith("/events")) return res.writeHead(404).end("{}");
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`retry: 1500\n\ndata: ${JSON.stringify(state(req.url.includes("role=host")))}\n\n`);
  })
  .listen(Number(process.env.QUIZ_PORT || 4848), "127.0.0.1");
