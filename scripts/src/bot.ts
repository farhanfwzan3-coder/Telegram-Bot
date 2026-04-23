import { Bot, Context, SessionFlavor } from "grammy";
import http from "node:http";
import { setupBot } from "./bot/handlers.js";

interface SessionData {
  mode: string | null;
  step: number;
  data: Record<string, unknown>;
  buffers: { name: string; content: string }[];
}

type MyContext = Context & SessionFlavor<SessionData>;

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error("TELEGRAM_BOT_TOKEN is not set");
  process.exit(1);
}

const bot = new Bot<MyContext>(token);

setupBot(bot as never);

async function main() {
  await bot.api.setMyCommands([
    { command: "start", description: "Mulai / buka menu" },
    { command: "menu", description: "Tampilkan menu fitur" },
    { command: "cancel", description: "Batalkan operasi" },
    { command: "help", description: "Bantuan" },
  ]);
  const me = await bot.api.getMe();
  console.log(`Bot @${me.username} started`);

  if (process.env.NODE_ENV === "production") {
    const port = parseInt(process.env.PORT || "8080", 10);
    http
      .createServer((req, res) => {
        if (req.url === "/" || req.url === "/healthz") {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end("ok");
        } else {
          res.writeHead(404);
          res.end();
        }
      })
      .listen(port, () => console.log(`Health server on :${port}`));
  }

  await bot.start();
}

main().catch((err) => {
  console.error("Failed to start bot:", err);
  process.exit(1);
});
