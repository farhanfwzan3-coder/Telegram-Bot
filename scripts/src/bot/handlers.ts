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
  expandListPattern,
} from "./utils.js";
import {
  cancelKeyboard,
  doneKeyboard,
  mainMenu,
  MENU_TEXT,
  splitCountKeyboard,
  yesNoSplitKeyboard,
} from "./menu.js";
import {
  findUser,
  getAllStats,
  getTotals,
  isBlockedById,
  listBlocked,
  recordOp,
  setBlocked,
  UserStat,
} from "./stats.js";

const ADMIN_USERNAME = "babewX";

function isAdmin(ctx: MyContext): boolean {
  return (ctx.from?.username || "").toLowerCase() === ADMIN_USERNAME.toLowerCase();
}

async function track(ctx: MyContext, op: string) {
  await recordOp(ctx.from, op);
}

type Mode =
  | "txt_to_vcf"
  | "text_to_vcf"
  | "text_to_txt"
  | "vcf_to_txt"
  | "split_vcf_files"
  | "split_vcf_contacts"
  | "split_txt"
  | "merge_vcf"
  | "merge_txt"
  | "list_gc"
  | "rekap_gc";

// Steps:
// 1 = await initial input (file/text)
// 2 = await nama kontak (VCF gen) | await jumlah (split) | await nama file (txt out / merge)
// 3 = await nama file (after nama kontak) | await custom jumlah (split_vcf_contacts)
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

  bot.use(async (ctx, next) => {
    if (ctx.from && !isAdmin(ctx) && (await isBlockedById(ctx.from.id))) {
      if (ctx.message || ctx.callbackQuery) {
        try {
          await ctx.reply("Anda diblokir oleh admin.");
        } catch {
          /* ignore */
        }
      }
      return;
    }
    await next();
  });

  bot.command("start", (ctx) => showMenu(ctx));
  bot.command("menu", (ctx) => showMenu(ctx));
  bot.command("cancel", async (ctx) => {
    resetSession(ctx);
    await ctx.reply("Dibatalkan.");
  });
  bot.command("help", (ctx) => ctx.reply("/menu — buka menu\n/cancel — batal"));
  bot.command("admin", async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply("Akses ditolak.");
      return;
    }
    await sendAdminStats(ctx);
  });

  bot.command("adminhelp", async (ctx) => {
    if (!isAdmin(ctx)) return;
    await ctx.reply(
      "Admin:\n" +
        "/admin — statistik\n" +
        "/user <@username|id> — info pengguna\n" +
        "/users [n] — daftar n pengguna terbaru (default 30)\n" +
        "/block <@username|id> — blokir\n" +
        "/unblock <@username|id> — buka blokir\n" +
        "/blocked — daftar yang diblokir\n" +
        "/broadcast <pesan> — kirim ke semua\n" +
        "/ai <prompt> — chat AI",
    );
  });

  bot.command("user", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const arg = (ctx.match || "").trim();
    if (!arg) {
      await ctx.reply("Pakai: /user <@username|id>");
      return;
    }
    const u = await findUser(arg);
    if (!u) {
      await ctx.reply("Tidak ditemukan.");
      return;
    }
    await ctx.reply(formatUser(u));
  });

  bot.command("users", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const n = Math.max(1, Math.min(100, parseInt((ctx.match || "30").trim(), 10) || 30));
    const stats = await getAllStats();
    const sorted = [...stats].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)).slice(0, n);
    if (sorted.length === 0) {
      await ctx.reply("Belum ada pengguna.");
      return;
    }
    const lines = sorted.map((s, i) => {
      const tag = s.username ? `@${s.username}` : s.firstName || `id${s.id}`;
      const flag = s.blocked ? " [BLOK]" : "";
      return `${i + 1}. ${tag} (${s.total})${flag}`;
    });
    await ctx.reply(lines.join("\n"));
  });

  bot.command("block", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const arg = (ctx.match || "").trim();
    if (!arg) {
      await ctx.reply("Pakai: /block <@username|id>");
      return;
    }
    const u = await setBlocked(arg, true);
    await ctx.reply(u ? `Diblokir: ${u.username ? "@" + u.username : "id" + u.id}` : "Tidak ditemukan.");
  });

  bot.command("unblock", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const arg = (ctx.match || "").trim();
    if (!arg) {
      await ctx.reply("Pakai: /unblock <@username|id>");
      return;
    }
    const u = await setBlocked(arg, false);
    await ctx.reply(u ? `Dibuka: ${u.username ? "@" + u.username : "id" + u.id}` : "Tidak ditemukan.");
  });

  bot.command("blocked", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const list = await listBlocked();
    if (list.length === 0) {
      await ctx.reply("Tidak ada yang diblokir.");
      return;
    }
    const lines = list.map((s, i) => {
      const tag = s.username ? `@${s.username}` : s.firstName || `id${s.id}`;
      return `${i + 1}. ${tag} (id${s.id})`;
    });
    await ctx.reply(`${list.length} diblokir:\n${lines.join("\n")}`);
  });

  bot.command("broadcast", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const msg = (ctx.match || "").trim();
    if (!msg) {
      await ctx.reply("Pakai: /broadcast <pesan>");
      return;
    }
    const stats = await getAllStats();
    let ok = 0;
    let fail = 0;
    for (const u of stats) {
      if (u.blocked) continue;
      try {
        await ctx.api.sendMessage(u.id, msg);
        ok++;
      } catch {
        fail++;
      }
    }
    await ctx.reply(`Terkirim: ${ok}, gagal: ${fail}`);
  });

  bot.command("ai", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const prompt = (ctx.match || "").trim();
    if (!prompt) {
      await ctx.reply("Pakai: /ai <pertanyaan>");
      return;
    }
    try {
      const { chatWithAI } = await import("./ai.js");
      const reply = await chatWithAI(prompt);
      await ctx.reply(reply.slice(0, 4000));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await ctx.reply(`AI error: ${msg.slice(0, 200)}`);
    }
  });

  bot.callbackQuery(/^m:(.+)$/, async (ctx) => {
    const action = ctx.match![1];
    await ctx.answerCallbackQuery();

    if (action === "cancel") {
      resetSession(ctx);
      await ctx.reply("Dibatalkan.");
      return;
    }
    if (action === "done") return handleDone(ctx);
    if (action === "pecah_yes") {
      ctx.session.step = 5;
      await ctx.reply("Pecah berapa kontak per file?", {
        reply_markup: splitCountKeyboard(),
      });
      return;
    }
    if (action === "pecah_no") {
      await finalizeVcf(ctx, 0);
      return;
    }
    if (action === "split_50" || action === "split_100") {
      await runSplitForMode(ctx, action === "split_50" ? 50 : 100);
      return;
    }
    if (action === "split_custom") {
      ctx.session.step = 6;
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

  const seenUpdates = new Set<number>();
  bot.on("message:photo", async (ctx) => {
    if (ctx.session.mode !== "rekap_gc") {
      await ctx.reply("Pilih 'Rekap GC (AI)' di /menu untuk kirim foto.");
      return;
    }
    if (seenUpdates.has(ctx.update.update_id)) return;
    seenUpdates.add(ctx.update.update_id);
    if (seenUpdates.size > 500) {
      const first = seenUpdates.values().next().value;
      if (first !== undefined) seenUpdates.delete(first);
    }
    await handleRekapPhoto(ctx);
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
    list_gc: "Kirim pola, contoh: grupopo1-20\nBisa juga: grupopo5-50, grup 1-10",
    rekap_gc: "Kirim foto info grup (bisa banyak), lalu Selesai.",
  };
  const mode = ctx.session.mode!;
  const useDone = mode === "merge_vcf" || mode === "merge_txt" || mode === "rekap_gc";
  await ctx.reply(prompts[mode], {
    reply_markup: useDone ? doneKeyboard() : cancelKeyboard(),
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
      ctx.session.data.numbers = contacts.map((c) => c.tel);
      ctx.session.step = 2;
      await ctx.reply(`${contacts.length} nomor. Nama file?`, {
        reply_markup: cancelKeyboard(),
      });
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

  switch (mode) {
    case "txt_to_vcf": {
      if (ctx.session.step === 2) return applyContactName(ctx, text);
      if (ctx.session.step === 3) return askPecah(ctx, text);
      if (ctx.session.step === 6) return finalizeVcfFromText(ctx, text);
      await ctx.reply("Kirim file .txt dulu.");
      return;
    }

    case "text_to_vcf": {
      if (ctx.session.step === 1) return processVcfInput(ctx, text);
      if (ctx.session.step === 2) return applyContactName(ctx, text);
      if (ctx.session.step === 3) return askPecah(ctx, text);
      if (ctx.session.step === 6) return finalizeVcfFromText(ctx, text);
      return;
    }

    case "text_to_txt": {
      if (ctx.session.step === 1) {
        const numbers = extractNumbers(text);
        if (numbers.length === 0) {
          await ctx.reply("Tidak ada nomor.");
          return;
        }
        ctx.session.data.numbers = numbers;
        ctx.session.step = 2;
        await ctx.reply(`${numbers.length} nomor. Nama file?`, {
          reply_markup: cancelKeyboard(),
        });
        return;
      }
      if (ctx.session.step === 2) return finalizeTxt(ctx, text);
      return;
    }

    case "vcf_to_txt": {
      if (ctx.session.step === 2) return finalizeTxt(ctx, text);
      await ctx.reply("Kirim file .vcf dulu.");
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
      await sendVcfChunks(ctx, splitIntoNFiles(contacts, n), baseName);
      await track(ctx, "split_vcf_files");
      resetSession(ctx);
      return;
    }

    case "split_vcf_contacts": {
      if (ctx.session.step !== 6) {
        await ctx.reply("Pilih jumlah lewat tombol.");
        return;
      }
      const n = parseInt(text.trim(), 10);
      if (!Number.isFinite(n) || n < 1) {
        await ctx.reply("Angka tidak valid.");
        return;
      }
      await runSplitForMode(ctx, n);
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
      await track(ctx, "split_txt");
      resetSession(ctx);
      return;
    }

    case "merge_vcf":
    case "merge_txt": {
      if (ctx.session.step === 2) {
        await finalizeMerge(ctx, text);
        return;
      }
      await ctx.reply("Kirim file, lalu Selesai.", {
        reply_markup: doneKeyboard(),
      });
      return;
    }

    case "list_gc": {
      const names = expandListPattern(text);
      if (names.length === 0) {
        await ctx.reply("Format salah. Contoh: grupopo1-20");
        return;
      }
      await ctx.reply(names.join("\n"));
      await track(ctx, "list_gc");
      resetSession(ctx);
      return;
    }

    case "rekap_gc": {
      await ctx.reply("Kirim foto, lalu tekan Selesai.", {
        reply_markup: doneKeyboard(),
      });
      return;
    }
  }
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
    ctx.session.step = 3;
    const summary = groups.map((g) => `${g.name}: ${g.numbers.length}`).join(", ");
    await ctx.reply(`${total} nomor (${summary}). Nama file?`, {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  ctx.session.step = 2;
  await ctx.reply(`${total} nomor. Nama kontak?`, {
    reply_markup: cancelKeyboard(),
  });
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
  ctx.session.step = 3;
  await ctx.reply("Nama file?", { reply_markup: cancelKeyboard() });
}

async function askPecah(ctx: MyContext, fileBaseName: string) {
  const contactName = ctx.session.data.contactName as string;
  ctx.session.data.fileBaseName =
    fileBaseName.trim() || contactName || "contacts";
  ctx.session.step = 4;
  await ctx.reply("Pecah jadi banyak file?", {
    reply_markup: yesNoSplitKeyboard(),
  });
}

function buildContactsFromGroups(ctx: MyContext): {
  name: string;
  tel: string;
}[] {
  const groups = ctx.session.data.groups as NumberGroup[] | undefined;
  const contactName = ctx.session.data.contactName as string;
  if (!groups) return [];
  const contacts: { name: string; tel: string }[] = [];
  for (const g of groups) {
    const baseName = g.name || contactName || "Contact";
    g.numbers.forEach((tel, i) => {
      contacts.push({ name: `${baseName} ${i + 1}`, tel });
    });
  }
  return contacts;
}

async function finalizeVcf(ctx: MyContext, perFile: number) {
  const contacts = buildContactsFromGroups(ctx);
  if (contacts.length === 0) {
    resetSession(ctx);
    return;
  }
  const base = safeFilename(
    (ctx.session.data.fileBaseName as string) || "contacts",
  );
  if (perFile > 0 && contacts.length > perFile) {
    await sendVcfChunks(ctx, splitVcfByCount(contacts, perFile), base);
  } else {
    await ctx.replyWithDocument(
      new InputFile(Buffer.from(buildVcf(contacts), "utf-8"), `${base}.vcf`),
      { caption: `${contacts.length} kontak` },
    );
  }
  await track(ctx, ctx.session.mode || "vcf");
  resetSession(ctx);
}

async function finalizeVcfFromText(ctx: MyContext, text: string) {
  const n = parseInt(text.trim(), 10);
  if (!Number.isFinite(n) || n < 1) {
    await ctx.reply("Angka tidak valid.");
    return;
  }
  await finalizeVcf(ctx, n);
}

async function finalizeTxt(ctx: MyContext, fileBaseName: string) {
  const numbers = ctx.session.data.numbers as string[] | undefined;
  if (!numbers || numbers.length === 0) {
    resetSession(ctx);
    return;
  }
  const base = safeFilename(fileBaseName.trim() || "numbers");
  await ctx.replyWithDocument(
    new InputFile(Buffer.from(numbers.join("\n"), "utf-8"), `${base}.txt`),
    { caption: `${numbers.length} nomor` },
  );
  await track(ctx, ctx.session.mode || "txt");
  resetSession(ctx);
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

async function runSplitForMode(ctx: MyContext, n: number) {
  const mode = ctx.session.mode;
  if (mode === "txt_to_vcf" || mode === "text_to_vcf") {
    await finalizeVcf(ctx, n);
    return;
  }
  // split_vcf_contacts
  const contacts = ctx.session.data.contacts as
    | { name: string; tel: string }[]
    | undefined;
  if (!contacts || contacts.length === 0) {
    await ctx.reply("Sesi habis. /menu");
    resetSession(ctx);
    return;
  }
  const baseName = (ctx.session.data.sourceName as string) || "split";
  await sendVcfChunks(ctx, splitVcfByCount(contacts, n), baseName);
  await track(ctx, "split_vcf_contacts");
  resetSession(ctx);
}

function formatUser(u: UserStat): string {
  const tag = u.username ? `@${u.username}` : u.firstName || `id${u.id}`;
  const opsList = Object.entries(u.ops)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `  ${k}: ${v}`)
    .join("\n");
  return (
    `${tag}\n` +
    `id: ${u.id}\n` +
    `nama: ${u.firstName || "-"}\n` +
    `total: ${u.total}\n` +
    `status: ${u.blocked ? "DIBLOKIR" : "aktif"}\n` +
    `pertama: ${u.firstSeen.slice(0, 10)}\n` +
    `terakhir: ${u.lastSeen.slice(0, 10)}\n` +
    (opsList ? `ops:\n${opsList}` : "")
  );
}

async function sendAdminStats(ctx: MyContext) {
  const totals = await getTotals();
  const stats = await getAllStats();
  const opsBreakdown = Object.entries(totals.perOp)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
  const top = stats
    .slice(0, 20)
    .map((s, i) => {
      const tag = s.username ? `@${s.username}` : s.firstName || `id${s.id}`;
      return `${i + 1}. ${tag} — ${s.total}`;
    })
    .join("\n");
  const msg =
    `Admin\n` +
    `Pengguna: ${totals.users}\n` +
    `Total operasi: ${totals.ops}\n\n` +
    `Per fitur:\n${opsBreakdown || "-"}\n\n` +
    `Top user:\n${top || "-"}`;
  await ctx.reply(msg);
}

async function handleDone(ctx: MyContext) {
  const mode = ctx.session.mode;
  if (mode === "merge_vcf" || mode === "merge_txt") {
    if (ctx.session.buffers.length < 2) {
      await ctx.reply("Minimal 2 file.");
      return;
    }
    ctx.session.step = 2;
    await ctx.reply("Nama file?", { reply_markup: cancelKeyboard() });
    return;
  }
  if (mode === "rekap_gc") {
    await finalizeRekap(ctx);
    return;
  }
  resetSession(ctx);
}

async function handleRekapPhoto(ctx: MyContext) {
  const photos = ctx.message?.photo;
  if (!photos || photos.length === 0) return;
  const largest = photos[photos.length - 1];
  const ids = (ctx.session.data.fileIds as string[] | undefined) || [];
  ids.push(largest.file_id);
  ctx.session.data.fileIds = ids;
}

async function finalizeRekap(ctx: MyContext) {
  const ids = (ctx.session.data.fileIds as string[] | undefined) || [];
  if (ids.length === 0) {
    await ctx.reply("Belum ada foto.");
    return;
  }
  await ctx.reply(`Memproses ${ids.length} foto...`);
  const token = process.env.TELEGRAM_BOT_TOKEN!;
  const { analyzeGroupImage } = await import("./ai.js");
  const results: { name: string; count: number }[] = [];
  for (const id of ids) {
    try {
      const file = await ctx.api.getFile(id);
      const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`);
      if (!res.ok) {
        results.push({ name: "?", count: 0 });
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const info = await analyzeGroupImage(buf, "image/jpeg");
      results.push(info);
    } catch (err) {
      console.error("AI error:", err);
      results.push({ name: "?", count: 0 });
    }
  }
  const total = results.reduce((s, r) => s + r.count, 0);
  const lines = results.map((r) => `${r.name}: ${r.count}`).join("\n");
  await ctx.reply(`${lines}\n\nTotal: ${total}`);
  await track(ctx, "rekap_gc");
  resetSession(ctx);
}

async function finalizeMerge(ctx: MyContext, fileBaseName: string) {
  const mode = ctx.session.mode!;
  const buffers = ctx.session.buffers;
  const base = safeFilename(fileBaseName.trim() || "merged");
  if (mode === "merge_vcf") {
    const all = buffers.flatMap((b) => parseVcf(b.content));
    await ctx.replyWithDocument(
      new InputFile(Buffer.from(buildVcf(all), "utf-8"), `${base}.vcf`),
      { caption: `${all.length} kontak` },
    );
  } else {
    const merged = buffers
      .map((b) => b.content.trim())
      .filter(Boolean)
      .join("\n");
    const total = merged.split(/\r?\n/).filter(Boolean).length;
    await ctx.replyWithDocument(
      new InputFile(Buffer.from(merged, "utf-8"), `${base}.txt`),
      { caption: `${total} baris` },
    );
  }
  await track(ctx, mode);
  resetSession(ctx);
}
