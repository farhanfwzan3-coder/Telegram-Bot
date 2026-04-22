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

async function showMenu(ctx: MyContext, prefix = "") {
  ctx.session = initial();
  await ctx.reply(prefix + MENU_TEXT, {
    parse_mode: "Markdown",
    reply_markup: mainMenu(),
  });
}

export function setupBot(bot: Bot<MyContext>) {
  bot.use(session({ initial }));

  bot.command("start", async (ctx) => {
    await showMenu(ctx, "👋 Halo!\n\n");
  });
  bot.command("menu", async (ctx) => showMenu(ctx));
  bot.command("cancel", async (ctx) => showMenu(ctx, "Dibatalkan.\n\n"));
  bot.command("help", async (ctx) => {
    await ctx.reply(
      "Gunakan /menu untuk membuka daftar fitur.\n" +
        "Gunakan /cancel untuk membatalkan operasi.",
    );
  });

  bot.callbackQuery(/^m:(.+)$/, async (ctx) => {
    const action = ctx.match![1];
    await ctx.answerCallbackQuery();

    if (action === "cancel") {
      await showMenu(ctx, "Dibatalkan.\n\n");
      return;
    }
    if (action === "done") {
      await handleDone(ctx);
      return;
    }
    if (action === "fname_same") {
      await finalizeVcf(ctx, ctx.session.data.contactName as string);
      return;
    }
    if (action === "fname_custom") {
      ctx.session.step = 4;
      await ctx.reply("Ketik nama file (tanpa ekstensi):", {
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
      await ctx.reply("Pilih fitur dulu lewat /menu sebelum mengirim file.", {
        reply_markup: mainMenu(),
      });
      return;
    }
    await handleDocument(ctx);
  });

  bot.on("message:text", async (ctx) => {
    if (!ctx.session.mode) {
      await ctx.reply("Buka /menu untuk mulai.", { reply_markup: mainMenu() });
      return;
    }
    await handleText(ctx);
  });

  bot.catch((err) => console.error("Bot error:", err));
}

async function promptForMode(ctx: MyContext) {
  const mode = ctx.session.mode!;
  const kb = cancelKeyboard();
  switch (mode) {
    case "txt_to_vcf":
      await ctx.reply(
        "📄➡️📇 *TXT → VCF*\n\nKirim file `.txt` yang berisi nomor-nomor.",
        { parse_mode: "Markdown", reply_markup: kb },
      );
      break;
    case "text_to_vcf":
      await ctx.reply(
        "👤 *CV ADMIN*\n\nKirim teks berisi nomor-nomor (dipisah spasi/koma/baris baru).",
        { parse_mode: "Markdown", reply_markup: kb },
      );
      break;
    case "text_to_txt":
      await ctx.reply("💬➡️📄 *Teks → TXT*\n\nKirim teks berisi nomor.", {
        parse_mode: "Markdown",
        reply_markup: kb,
      });
      break;
    case "vcf_to_txt":
      await ctx.reply("📇➡️📄 *VCF → TXT*\n\nKirim file `.vcf`.", {
        parse_mode: "Markdown",
        reply_markup: kb,
      });
      break;
    case "split_vcf_files":
      await ctx.reply(
        "✂️ *Pecah VCF (jumlah file)*\n\nKirim file `.vcf` yang ingin dipecah.",
        { parse_mode: "Markdown", reply_markup: kb },
      );
      break;
    case "split_vcf_contacts":
      await ctx.reply(
        "✂️ *Pecah VCF (per kontak)*\n\nKirim file `.vcf` yang ingin dipecah.",
        { parse_mode: "Markdown", reply_markup: kb },
      );
      break;
    case "split_txt":
      await ctx.reply(
        "✂️ *Pecah TXT*\n\nKirim file `.txt` yang ingin dipecah.",
        { parse_mode: "Markdown", reply_markup: kb },
      );
      break;
    case "merge_vcf":
      await ctx.reply(
        "🔗 *Gabung VCF*\n\nKirim 2 file `.vcf` atau lebih satu per satu, lalu tekan ✅ Selesai.",
        { parse_mode: "Markdown", reply_markup: doneKeyboard() },
      );
      break;
    case "merge_txt":
      await ctx.reply(
        "🔗 *Gabung TXT*\n\nKirim 2 file `.txt` atau lebih satu per satu, lalu tekan ✅ Selesai.",
        { parse_mode: "Markdown", reply_markup: doneKeyboard() },
      );
      break;
  }
}

async function handleDocument(ctx: MyContext) {
  const mode = ctx.session.mode!;
  const content = await downloadAsText(ctx);
  if (content === null) {
    await ctx.reply("Gagal mengunduh file. Coba lagi.");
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
        await ctx.reply("Tidak ada kontak di file VCF.");
        return;
      }
      const txt = contacts.map((c) => c.tel).join("\n");
      const outName = safeFilename(fname.replace(/\.[^.]+$/, "")) + ".txt";
      await ctx.replyWithDocument(
        new InputFile(Buffer.from(txt, "utf-8"), outName),
        {
          caption: `✅ Diekstrak *${contacts.length}* nomor.`,
          parse_mode: "Markdown",
        },
      );
      await showMenu(ctx);
      return;
    }
    case "split_vcf_files": {
      const contacts = parseVcf(content);
      if (contacts.length === 0) {
        await ctx.reply("Tidak ada kontak di file VCF.");
        return;
      }
      ctx.session.data.contacts = contacts;
      ctx.session.data.sourceName = fname.replace(/\.[^.]+$/, "");
      ctx.session.step = 2;
      await ctx.reply(
        `✅ Ditemukan *${contacts.length}* kontak.\n\nMau dipecah menjadi berapa file? (kirim angka)`,
        { parse_mode: "Markdown", reply_markup: cancelKeyboard() },
      );
      return;
    }
    case "split_vcf_contacts": {
      const contacts = parseVcf(content);
      if (contacts.length === 0) {
        await ctx.reply("Tidak ada kontak di file VCF.");
        return;
      }
      ctx.session.data.contacts = contacts;
      ctx.session.data.sourceName = fname.replace(/\.[^.]+$/, "");
      ctx.session.step = 2;
      await ctx.reply(
        `✅ Ditemukan *${contacts.length}* kontak.\n\nBerapa kontak per file? (kirim angka)`,
        { parse_mode: "Markdown", reply_markup: cancelKeyboard() },
      );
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
      await ctx.reply(
        `✅ Ditemukan *${lines.length}* baris.\n\nBerapa baris per file? (kirim angka)`,
        { parse_mode: "Markdown", reply_markup: cancelKeyboard() },
      );
      return;
    }
    case "merge_vcf": {
      if (!fname.toLowerCase().endsWith(".vcf")) {
        await ctx.reply("File harus `.vcf`.");
        return;
      }
      ctx.session.buffers.push({ name: fname, content });
      await ctx.reply(
        `📥 Diterima (${ctx.session.buffers.length} file). Kirim lagi atau tekan ✅ Selesai.`,
        { reply_markup: doneKeyboard() },
      );
      return;
    }
    case "merge_txt": {
      if (!fname.toLowerCase().endsWith(".txt")) {
        await ctx.reply("File harus `.txt`.");
        return;
      }
      ctx.session.buffers.push({ name: fname, content });
      await ctx.reply(
        `📥 Diterima (${ctx.session.buffers.length} file). Kirim lagi atau tekan ✅ Selesai.`,
        { reply_markup: doneKeyboard() },
      );
      return;
    }
    default:
      await ctx.reply("Mode ini menerima teks, bukan file.");
  }
}

async function handleText(ctx: MyContext) {
  const mode = ctx.session.mode!;
  const text = ctx.message!.text!;

  // Handle the shared "ask file name (custom)" step for VCF outputs
  if (ctx.session.step === 4) {
    const customName = text.trim() || (ctx.session.data.contactName as string);
    await finalizeVcf(ctx, customName);
    return;
  }

  switch (mode) {
    case "txt_to_vcf": {
      if (ctx.session.step !== 2) {
        await ctx.reply("Kirim file `.txt` terlebih dahulu.");
        return;
      }
      const contactName = text.trim() || "Contact";
      ctx.session.data.contactName = contactName;
      const groups = ctx.session.data.groups as NumberGroup[] | undefined;
      if (groups) {
        ctx.session.data.groups = groups.map((g) => ({
          name: contactName,
          numbers: g.numbers,
        }));
      }
      ctx.session.step = 3;
      await ctx.reply(
        `📁 Masukan *nama file*.\n\nNama kontak: *${contactName}*`,
        {
          parse_mode: "Markdown",
          reply_markup: filenameChoiceKeyboard(),
        },
      );
      return;
    }

    case "text_to_vcf": {
      if (ctx.session.step === 1) {
        await processVcfInput(ctx, text);
        return;
      }
      if (ctx.session.step === 2) {
        const contactName = text.trim() || "Contact";
        ctx.session.data.contactName = contactName;
        const groups = ctx.session.data.groups as NumberGroup[] | undefined;
        if (groups) {
          ctx.session.data.groups = groups.map((g) => ({
            name: contactName,
            numbers: g.numbers,
          }));
        }
        ctx.session.step = 3;
        await ctx.reply(
          `📁 Masukan *nama file*.\n\nNama kontak: *${contactName}*`,
          {
            parse_mode: "Markdown",
            reply_markup: filenameChoiceKeyboard(),
          },
        );
        return;
      }
      return;
    }

    case "text_to_txt": {
      const numbers = extractNumbers(text);
      if (numbers.length === 0) {
        await ctx.reply("Tidak ada nomor valid. Coba lagi.");
        return;
      }
      const txt = numbers.join("\n");
      await ctx.replyWithDocument(
        new InputFile(Buffer.from(txt, "utf-8"), "numbers.txt"),
        {
          caption: `✅ Disimpan *${numbers.length}* nomor.`,
          parse_mode: "Markdown",
        },
      );
      await showMenu(ctx);
      return;
    }

    case "split_vcf_files": {
      if (ctx.session.step !== 2) {
        await ctx.reply("Kirim file `.vcf` terlebih dahulu.");
        return;
      }
      const n = parseInt(text.trim(), 10);
      if (!Number.isFinite(n) || n < 1) {
        await ctx.reply("Kirim angka yang valid.");
        return;
      }
      const contacts = ctx.session.data.contacts as {
        name: string;
        tel: string;
      }[];
      const baseName = (ctx.session.data.sourceName as string) || "split";
      const chunks = splitIntoNFiles(contacts, n);
      for (let i = 0; i < chunks.length; i++) {
        await ctx.replyWithDocument(
          new InputFile(
            Buffer.from(buildVcf(chunks[i]), "utf-8"),
            `${safeFilename(baseName)}_${i + 1}.vcf`,
          ),
          {
            caption: `Bagian ${i + 1}/${chunks.length} (${chunks[i].length} kontak)`,
          },
        );
      }
      await showMenu(ctx, `✅ Dipecah menjadi ${chunks.length} file.\n\n`);
      return;
    }

    case "split_vcf_contacts": {
      if (ctx.session.step !== 2) {
        await ctx.reply("Kirim file `.vcf` terlebih dahulu.");
        return;
      }
      const per = parseInt(text.trim(), 10);
      if (!Number.isFinite(per) || per < 1) {
        await ctx.reply("Kirim angka yang valid.");
        return;
      }
      const contacts = ctx.session.data.contacts as {
        name: string;
        tel: string;
      }[];
      const baseName = (ctx.session.data.sourceName as string) || "split";
      const chunks = splitVcfByCount(contacts, per);
      for (let i = 0; i < chunks.length; i++) {
        await ctx.replyWithDocument(
          new InputFile(
            Buffer.from(buildVcf(chunks[i]), "utf-8"),
            `${safeFilename(baseName)}_${i + 1}.vcf`,
          ),
          {
            caption: `Bagian ${i + 1}/${chunks.length} (${chunks[i].length} kontak)`,
          },
        );
      }
      await showMenu(ctx, `✅ Dipecah menjadi ${chunks.length} file.\n\n`);
      return;
    }

    case "split_txt": {
      if (ctx.session.step !== 2) {
        await ctx.reply("Kirim file `.txt` terlebih dahulu.");
        return;
      }
      const per = parseInt(text.trim(), 10);
      if (!Number.isFinite(per) || per < 1) {
        await ctx.reply("Kirim angka yang valid.");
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
          {
            caption: `Bagian ${i + 1}/${chunks.length} (${chunks[i].length} baris)`,
          },
        );
      }
      await showMenu(ctx, `✅ Dipecah menjadi ${chunks.length} file.\n\n`);
      return;
    }

    case "merge_vcf":
    case "merge_txt": {
      await ctx.reply(
        "Mode gabung menerima file. Kirim file atau tekan ✅ Selesai.",
        { reply_markup: doneKeyboard() },
      );
      return;
    }
  }
}

async function processVcfInput(ctx: MyContext, content: string) {
  const groups = parseGroupedNumbers(content);
  const totalNumbers = groups.reduce((s, g) => s + g.numbers.length, 0);
  if (totalNumbers === 0) {
    await ctx.reply("Tidak ada nomor valid ditemukan.");
    return;
  }
  ctx.session.data.groups = groups;

  const namedGroups = groups.filter((g) => g.name);
  if (namedGroups.length > 0 && namedGroups.length === groups.length) {
    // Use names from input directly, skip the "nama kontak" step
    const summary = groups
      .map((g) => `• *${g.name}* — ${g.numbers.length} nomor`)
      .join("\n");
    ctx.session.data.contactName = groups[0].name;
    ctx.session.step = 3;
    await ctx.reply(
      `✅ Terdeteksi *${groups.length}* grup, total *${totalNumbers}* nomor:\n${summary}\n\n📁 Masukan *nama file*:`,
      { parse_mode: "Markdown", reply_markup: filenameChoiceKeyboard() },
    );
    return;
  }

  // No name labels in input → ask for a single contact name
  ctx.session.step = 2;
  await ctx.reply(
    `✅ Ditemukan *${totalNumbers}* nomor.\n\n👤 Masukan *nama kontak* (contoh: \`Admin\`).\nKontak akan dinamai *Admin 1*, *Admin 2*, dst.`,
    { parse_mode: "Markdown", reply_markup: cancelKeyboard() },
  );
}

async function finalizeVcf(ctx: MyContext, fileBaseName: string) {
  const groups = ctx.session.data.groups as NumberGroup[] | undefined;
  const contactName = ctx.session.data.contactName as string;
  if (!groups || groups.length === 0) {
    await showMenu(ctx, "Sesi sudah berakhir.\n\n");
    return;
  }
  const contacts: { name: string; tel: string }[] = [];
  for (const g of groups) {
    const baseName = g.name || contactName || "Contact";
    g.numbers.forEach((tel, i) => {
      contacts.push({ name: `${baseName} ${i + 1}`, tel });
    });
  }
  const vcf = buildVcf(contacts);
  const outName = safeFilename(fileBaseName || contactName || "contacts") + ".vcf";
  const groupSummary =
    groups.length > 1
      ? "\n" + groups.map((g) => `• ${g.name || contactName}: ${g.numbers.length}`).join("\n")
      : "";
  await ctx.replyWithDocument(
    new InputFile(Buffer.from(vcf, "utf-8"), outName),
    {
      caption: `✅ Dibuat *${contacts.length}* kontak.\nFile: \`${outName}\`${groupSummary}`,
      parse_mode: "Markdown",
    },
  );
  await showMenu(ctx);
}

async function handleDone(ctx: MyContext) {
  const mode = ctx.session.mode;
  if (mode === "merge_vcf") {
    const buffers = ctx.session.buffers;
    if (buffers.length < 2) {
      await ctx.reply("Kirim minimal 2 file VCF dulu.");
      return;
    }
    const allContacts = buffers.flatMap((b) => parseVcf(b.content));
    const merged = buildVcf(allContacts);
    await ctx.replyWithDocument(
      new InputFile(Buffer.from(merged, "utf-8"), "merged.vcf"),
      {
        caption: `✅ Digabung *${buffers.length}* file → *${allContacts.length}* kontak.`,
        parse_mode: "Markdown",
      },
    );
    await showMenu(ctx);
    return;
  }
  if (mode === "merge_txt") {
    const buffers = ctx.session.buffers;
    if (buffers.length < 2) {
      await ctx.reply("Kirim minimal 2 file TXT dulu.");
      return;
    }
    const merged = buffers
      .map((b) => b.content.trim())
      .filter(Boolean)
      .join("\n");
    const totalLines = merged.split(/\r?\n/).filter(Boolean).length;
    await ctx.replyWithDocument(
      new InputFile(Buffer.from(merged, "utf-8"), "merged.txt"),
      {
        caption: `✅ Digabung *${buffers.length}* file → *${totalLines}* baris.`,
        parse_mode: "Markdown",
      },
    );
    await showMenu(ctx);
    return;
  }
  await showMenu(ctx);
}
