import { Bot, Context, InputFile, session, SessionFlavor } from "grammy";
import {
  buildVcf,
  extractNumbers,
  NumberGroup,
  parseGroupedNumbers,
  parseVcf,
  safeFilename,
  splitIntoNFiles,
  splitVcfByCount,
} from "./utils.js";
import {
  cancelKeyboard,
  doneKeyboard,
  filenameChoiceKeyboard,
  mainMenu,
  MENU_TEXT,
  splitCountKeyboard,
} from "./menu.js";

type Mode =
  | "txt_to_vcf"
  | "text_to_vcf"
  | "text_to_txt"
  | "vcf_to_txt"
  | "split_vcf_files"
  | "split_vcf_contacts"
  | "split_txt"
  | "merge_vcf"
  | "merge_txt";

interface SessionData {
  mode: Mode | null;
  step: number;
  data: Record<string, unknown>;
  buffers: { name: string; content: string }[];
}

type MyContext = Context & SessionFlavor<SessionData>;

function initial(): SessionData {
  return { mode: null, step: 0, data: {}, buffers: [] };
}

async function downloadAsText(ctx: MyContext): Promise<string | null> {
  const doc = ctx.message?.document;
  if (!doc) return null;
  const file = await ctx.getFile();
  const token = process.env.TELEGRAM_BOT_TOKEN!;
  const url = `https://api.telegram.org/file/bot${token}/${file.file_path}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  return await res.text();
}

function getDocName(ctx: MyContext): string {
  return ctx.message?.document?.file_name || "file";
}

async function showMenu(ctx: MyContext) {
  ctx.session = initial();
  await ctx.reply(MENU_TEXT, { reply_markup: mainMenu() });
}

function resetSession(ctx: MyContext) {
  ctx.session = initial();
}

export function setupBot(bot: Bot<MyContext>) {
  bot.use(session({ initial }));

  bot.command("start", (ctx) => showMenu(ctx));
  bot.command("menu", (ctx) => showMenu(ctx));
  bot.command("cancel", async (ctx) => {
    resetSession(ctx);
    await ctx.reply("Dibatalkan.");
  });
  bot.command("help", (ctx) => ctx.reply("/menu — buka menu\n/cancel — batal"));

  bot.callbackQuery(/^m:(.+)$/, async (ctx) => {
    const action = ctx.match![1];
    await ctx.answerCallbackQuery();

    if (action === "cancel") {
      resetSession(ctx);
      await ctx.reply("Dibatalkan.");
      return;
    }
    if (action === "done") return handleDone(ctx);
    if (action === "fname_same")
      return finalizeVcf(ctx, ctx.session.data.contactName as string);
    if (action === "fname_custom") {
      ctx.session.step = 5;
      await ctx.reply("Nama file?", { reply_markup: cancelKeyboard() });
      return;
    }
    if (action === "split_50" || action === "split_100") {
      const n = action === "split_50" ? 50 : 100;
      await runSplitVcfContacts(ctx, n);
      return;
    }
    if (action === "split_custom") {
      ctx.session.step = 3;
      await ctx.reply("Berapa kontak per file?", {
        reply_markup: cancelKeyboard(),
      });
      return;
    }

    ctx.session = initial();
    ctx.session.mode = action as Mode;
    ctx.session.step = 1;
    await promptForMode(ctx);
  });

  bot.on("message:document", async (ctx) => {
    if (!ctx.session.mode) {
      await ctx.reply("Pilih menu dulu. /menu");
      return;
    }
    await handleDocument(ctx);
  });

  bot.on("message:text", async (ctx) => {
    if (!ctx.session.mode) {
      await ctx.reply("Pilih menu dulu. /menu");
      return;
    }
    await handleText(ctx);
  });

  bot.catch((err) => console.error("Bot error:", err));
}

async function promptForMode(ctx: MyContext) {
  const kb = cancelKeyboard();
  const prompts: Record<Mode, string> = {
    txt_to_vcf: "Kirim file .txt",
    text_to_vcf: "Kirim daftar nomor",
    text_to_txt: "Kirim daftar nomor",
    vcf_to_txt: "Kirim file .vcf",
    split_vcf_files: "Kirim file .vcf",
    split_vcf_contacts: "Kirim file .vcf",
    split_txt: "Kirim file .txt",
    merge_vcf: "Kirim file .vcf (≥2), lalu Selesai",
    merge_txt: "Kirim file .txt (≥2), lalu Selesai",
  };
  const mode = ctx.session.mode!;
  const useDoneKb = mode === "merge_vcf" || mode === "merge_txt";
  await ctx.reply(prompts[mode], {
    reply_markup: useDoneKb ? doneKeyboard() : kb,
  });
}

async function handleDocument(ctx: MyContext) {
  const mode = ctx.session.mode!;
  const content = await downloadAsText(ctx);
  if (content === null) {
    await ctx.reply("Gagal unduh file.");
    return;
  }
  const fname = getDocName(ctx);

  switch (mode) {
    case "txt_to_vcf": {
      ctx.session.data.sourceName = fname.replace(/\.[^.]+$/, "");
      await processVcfInput(ctx, content);
      return;
    }
    case "vcf_to_txt": {
      const contacts = parseVcf(content);
      if (contacts.length === 0) {
        await ctx.reply("VCF kosong.");
        return;
      }
      const txt = contacts.map((c) => c.tel).join("\n");
      const outName = safeFilename(fname.replace(/\.[^.]+$/, "")) + ".txt";
      await ctx.replyWithDocument(
        new InputFile(Buffer.from(txt, "utf-8"), outName),
        { caption: `${contacts.length} nomor` },
      );
      resetSession(ctx);
      return;
    }
    case "split_vcf_files": {
      const contacts = parseVcf(content);
      if (contacts.length === 0) {
        await ctx.reply("VCF kosong.");
        return;
      }
      ctx.session.data.contacts = contacts;
      ctx.session.data.sourceName = fname.replace(/\.[^.]+$/, "");
      ctx.session.step = 2;
      await ctx.reply(`${contacts.length} kontak. Berapa file?`, {
        reply_markup: cancelKeyboard(),
      });
      return;
    }
    case "split_vcf_contacts": {
      const contacts = parseVcf(content);
      if (contacts.length === 0) {
        await ctx.reply("VCF kosong.");
        return;
      }
      ctx.session.data.contacts = contacts;
      ctx.session.data.sourceName = fname.replace(/\.[^.]+$/, "");
      ctx.session.step = 2;
      await ctx.reply(`${contacts.length} kontak. Pilih:`, {
        reply_markup: splitCountKeyboard(),
      });
      return;
    }
    case "split_txt": {
      const lines = content
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        await ctx.reply("File kosong.");
        return;
      }
      ctx.session.data.lines = lines;
      ctx.session.data.sourceName = fname.replace(/\.[^.]+$/, "");
      ctx.session.step = 2;
      await ctx.reply(`${lines.length} baris. Berapa baris per file?`, {
        reply_markup: cancelKeyboard(),
      });
      return;
    }
    case "merge_vcf": {
      if (!fname.toLowerCase().endsWith(".vcf")) {
        await ctx.reply("Harus .vcf");
        return;
      }
      ctx.session.buffers.push({ name: fname, content });
      await ctx.reply(`OK (${ctx.session.buffers.length})`, {
        reply_markup: doneKeyboard(),
      });
      return;
    }
    case "merge_txt": {
      if (!fname.toLowerCase().endsWith(".txt")) {
        await ctx.reply("Harus .txt");
        return;
      }
      ctx.session.buffers.push({ name: fname, content });
      await ctx.reply(`OK (${ctx.session.buffers.length})`, {
        reply_markup: doneKeyboard(),
      });
      return;
    }
    default:
      await ctx.reply("Mode ini bukan untuk file.");
  }
}

async function handleText(ctx: MyContext) {
  const mode = ctx.session.mode!;
  const text = ctx.message!.text!;

  if (ctx.session.step === 5) {
    await finalizeVcf(
      ctx,
      text.trim() || (ctx.session.data.contactName as string),
    );
    return;
  }

  switch (mode) {
    case "txt_to_vcf": {
      if (ctx.session.step === 2) {
        await applyContactName(ctx, text);
        return;
      }
      if (ctx.session.step === 3) {
        await applyLimit(ctx, text);
        return;
      }
      await ctx.reply("Kirim file .txt dulu.");
      return;
    }

    case "text_to_vcf": {
      if (ctx.session.step === 1) {
        await processVcfInput(ctx, text);
        return;
      }
      if (ctx.session.step === 2) {
        await applyContactName(ctx, text);
        return;
      }
      if (ctx.session.step === 3) {
        await applyLimit(ctx, text);
        return;
      }
      return;
    }

    case "text_to_txt": {
      const numbers = extractNumbers(text);
      if (numbers.length === 0) {
        await ctx.reply("Tidak ada nomor.");
        return;
      }
      await ctx.replyWithDocument(
        new InputFile(Buffer.from(numbers.join("\n"), "utf-8"), "numbers.txt"),
        { caption: `${numbers.length} nomor` },
      );
      resetSession(ctx);
      return;
    }

    case "split_vcf_files": {
      if (ctx.session.step !== 2) {
        await ctx.reply("Kirim file .vcf dulu.");
        return;
      }
      const n = parseInt(text.trim(), 10);
      if (!Number.isFinite(n) || n < 1) {
        await ctx.reply("Angka tidak valid.");
        return;
      }
      const contacts = ctx.session.data.contacts as {
        name: string;
        tel: string;
      }[];
      const baseName = (ctx.session.data.sourceName as string) || "split";
      const chunks = splitIntoNFiles(contacts, n);
      await sendVcfChunks(ctx, chunks, baseName);
      resetSession(ctx);
      return;
    }

    case "split_vcf_contacts": {
      if (ctx.session.step !== 3) {
        await ctx.reply("Pilih jumlah lewat tombol.");
        return;
      }
      const n = parseInt(text.trim(), 10);
      if (!Number.isFinite(n) || n < 1) {
        await ctx.reply("Angka tidak valid.");
        return;
      }
      await runSplitVcfContacts(ctx, n);
      return;
    }

    case "split_txt": {
      if (ctx.session.step !== 2) {
        await ctx.reply("Kirim file .txt dulu.");
        return;
      }
      const per = parseInt(text.trim(), 10);
      if (!Number.isFinite(per) || per < 1) {
        await ctx.reply("Angka tidak valid.");
        return;
      }
      const lines = ctx.session.data.lines as string[];
      const baseName = (ctx.session.data.sourceName as string) || "split";
      const chunks: string[][] = [];
      for (let i = 0; i < lines.length; i += per) {
        chunks.push(lines.slice(i, i + per));
      }
      for (let i = 0; i < chunks.length; i++) {
        await ctx.replyWithDocument(
          new InputFile(
            Buffer.from(chunks[i].join("\n"), "utf-8"),
            `${safeFilename(baseName)}_${i + 1}.txt`,
          ),
          { caption: `${i + 1}/${chunks.length} (${chunks[i].length})` },
        );
      }
      resetSession(ctx);
      return;
    }

    case "merge_vcf":
    case "merge_txt":
      await ctx.reply("Kirim file, lalu Selesai.", {
        reply_markup: doneKeyboard(),
      });
      return;
  }
}

async function sendVcfChunks(
  ctx: MyContext,
  chunks: { name: string; tel: string }[][],
  baseName: string,
) {
  const safe = safeFilename(baseName);
  for (let i = 0; i < chunks.length; i++) {
    await ctx.replyWithDocument(
      new InputFile(
        Buffer.from(buildVcf(chunks[i]), "utf-8"),
        `${safe}_${i + 1}.vcf`,
      ),
      { caption: `${i + 1}/${chunks.length} (${chunks[i].length})` },
    );
  }
}

async function runSplitVcfContacts(ctx: MyContext, n: number) {
  const contacts = ctx.session.data.contacts as
    | { name: string; tel: string }[]
    | undefined;
  if (!contacts || contacts.length === 0) {
    await ctx.reply("Sesi habis. /menu");
    resetSession(ctx);
    return;
  }
  const baseName = (ctx.session.data.sourceName as string) || "split";
  const chunks = splitVcfByCount(contacts, n);
  await sendVcfChunks(ctx, chunks, baseName);
  resetSession(ctx);
}

async function applyContactName(ctx: MyContext, text: string) {
  const contactName = text.trim() || "Contact";
  ctx.session.data.contactName = contactName;
  const groups = ctx.session.data.groups as NumberGroup[] | undefined;
  if (groups) {
    ctx.session.data.groups = groups.map((g) => ({
      name: contactName,
      numbers: g.numbers,
    }));
  }
  await askLimit(ctx);
}

async function askLimit(ctx: MyContext) {
  ctx.session.step = 3;
  await ctx.reply("Max kontak per file? (kirim 0 = tanpa batas)", {
    reply_markup: cancelKeyboard(),
  });
}

async function applyLimit(ctx: MyContext, text: string) {
  const n = parseInt(text.trim(), 10);
  if (!Number.isFinite(n) || n < 0) {
    await ctx.reply("Angka tidak valid.");
    return;
  }
  ctx.session.data.maxPerFile = n;
  ctx.session.step = 4;
  await ctx.reply("Nama file?", { reply_markup: filenameChoiceKeyboard() });
}

async function processVcfInput(ctx: MyContext, content: string) {
  const groups = parseGroupedNumbers(content);
  const total = groups.reduce((s, g) => s + g.numbers.length, 0);
  if (total === 0) {
    await ctx.reply("Tidak ada nomor.");
    return;
  }
  ctx.session.data.groups = groups;
  const allNamed = groups.every((g) => g.name);

  if (allNamed) {
    ctx.session.data.contactName = groups[0].name;
    const summary = groups.map((g) => `${g.name}: ${g.numbers.length}`).join(", ");
    await ctx.reply(`${total} nomor (${summary}).`);
    await askLimit(ctx);
    return;
  }

  ctx.session.step = 2;
  await ctx.reply(`${total} nomor. Nama kontak?`, {
    reply_markup: cancelKeyboard(),
  });
}

async function finalizeVcf(ctx: MyContext, fileBaseName: string) {
  const groups = ctx.session.data.groups as NumberGroup[] | undefined;
  const contactName = ctx.session.data.contactName as string;
  const maxPerFile = (ctx.session.data.maxPerFile as number) || 0;
  if (!groups || groups.length === 0) {
    resetSession(ctx);
    return;
  }
  const contacts: { name: string; tel: string }[] = [];
  for (const g of groups) {
    const baseName = g.name || contactName || "Contact";
    g.numbers.forEach((tel, i) => {
      contacts.push({ name: `${baseName} ${i + 1}`, tel });
    });
  }
  const base = safeFilename(fileBaseName || contactName || "contacts");

  if (maxPerFile > 0 && contacts.length > maxPerFile) {
    const chunks = splitVcfByCount(contacts, maxPerFile);
    for (let i = 0; i < chunks.length; i++) {
      await ctx.replyWithDocument(
        new InputFile(
          Buffer.from(buildVcf(chunks[i]), "utf-8"),
          `${base}_${i + 1}.vcf`,
        ),
        { caption: `${i + 1}/${chunks.length} (${chunks[i].length})` },
      );
    }
  } else {
    await ctx.replyWithDocument(
      new InputFile(Buffer.from(buildVcf(contacts), "utf-8"), `${base}.vcf`),
      { caption: `${contacts.length} kontak` },
    );
  }
  resetSession(ctx);
}

async function handleDone(ctx: MyContext) {
  const mode = ctx.session.mode;
  const buffers = ctx.session.buffers;
  if (mode === "merge_vcf") {
    if (buffers.length < 2) {
      await ctx.reply("Minimal 2 file.");
      return;
    }
    const all = buffers.flatMap((b) => parseVcf(b.content));
    await ctx.replyWithDocument(
      new InputFile(Buffer.from(buildVcf(all), "utf-8"), "merged.vcf"),
      { caption: `${all.length} kontak` },
    );
    resetSession(ctx);
    return;
  }
  if (mode === "merge_txt") {
    if (buffers.length < 2) {
      await ctx.reply("Minimal 2 file.");
      return;
    }
    const merged = buffers
      .map((b) => b.content.trim())
      .filter(Boolean)
      .join("\n");
    const total = merged.split(/\r?\n/).filter(Boolean).length;
    await ctx.replyWithDocument(
      new InputFile(Buffer.from(merged, "utf-8"), "merged.txt"),
      { caption: `${total} baris` },
    );
    resetSession(ctx);
    return;
  }
  resetSession(ctx);
}
