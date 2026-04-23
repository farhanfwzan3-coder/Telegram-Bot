import { Bot, Context, SessionFlavor, webhookCallback } from "grammy";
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
    const secretPath = `/tg/${token}`;
    const handler = webhookCallback(bot, "http");

    const baseUrl = process.env.REPLIT_DEPLOYMENT_URL || process.env.PUBLIC_URL;
    if (baseUrl) {
      try {
        await bot.api.setWebhook(`${baseUrl}${secretPath}`, {
          drop_pending_updates: false,
        });
        console.log(`Webhook set to ${baseUrl}${secretPath}`);
      } catch (err) {
        console.error("Failed to set webhook:", err);
      }
    }

    http
      .createServer(async (req, res) => {
        if (req.url === "/" || req.url === "/healthz") {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end("ok");
          return;
        }
        if (req.method === "POST" && req.url === secretPath) {
          try {
            await handler(req, res);
          } catch (err) {
            console.error("Webhook error:", err);
            if (!res.headersSent) {
              res.writeHead(500);
              res.end();
            }
          }
          return;
        }
        res.writeHead(404);
        res.end();
      })
      .listen(port, () => console.log(`Listening on :${port}`));
  } else {
    await bot.start();
  }
}

main().catch((err) => {
  console.error("Failed to start bot:", err);
  process.exit(1);
});
