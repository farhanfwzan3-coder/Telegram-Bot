import { Bot } from "grammy";

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error("TELEGRAM_BOT_TOKEN is not set");
  process.exit(1);
}

const bot = new Bot(token);

bot.command("start", (ctx) =>
  ctx.reply("Hello! I'm a simple echo bot. Send me any message and I'll repeat it back."),
);

bot.command("help", (ctx) =>
  ctx.reply("Commands:\n/start - greet\n/help - show help\n/ping - test\n\nOr send any text and I'll echo it."),
);

bot.command("ping", (ctx) => ctx.reply("pong"));

bot.on("message:text", (ctx) => ctx.reply(ctx.message.text));

bot.catch((err) => {
  console.error("Bot error:", err);
});

async function main() {
  const me = await bot.api.getMe();
  console.log(`Bot @${me.username} started`);
  await bot.start();
}

main().catch((err) => {
  console.error("Failed to start bot:", err);
  process.exit(1);
});
