import { Bot, Context, SessionFlavor } from "grammy";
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
  await bot.start();
}

main().catch((err) => {
  console.error("Failed to start bot:", err);
  process.exit(1);
});
