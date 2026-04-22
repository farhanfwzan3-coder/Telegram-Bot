import { InlineKeyboard } from "grammy";

export const MENU_TEXT =
  "🤖 *Bot Konversi Kontak*\n\n" +
  "Pilih fitur yang ingin digunakan:\n\n" +
  "📥 *Konversi*\n" +
  "• TXT → VCF\n" +
  "• CV ADMIN (Teks → VCF)\n" +
  "• Teks → TXT\n" +
  "• VCF → TXT\n\n" +
  "✂️ *Pecah File*\n" +
  "• Pecah file VCF (jumlah file)\n" +
  "• Pecah kontak VCF (per jumlah kontak)\n" +
  "• Pecah file TXT\n\n" +
  "🔗 *Gabung File*\n" +
  "• Gabung VCF\n" +
  "• Gabung TXT\n\n" +
  "Mendukung nomor dari semua negara 🌍";

export function mainMenu(): InlineKeyboard {
  return new InlineKeyboard()
    .text("TXT → VCF", "m:txt_to_vcf")
    .text("CV ADMIN", "m:text_to_vcf")
    .row()
    .text("Teks → TXT", "m:text_to_txt")
    .text("VCF → TXT", "m:vcf_to_txt")
    .row()
    .text("Pecah VCF (jml file)", "m:split_vcf_files")
    .text("Pecah VCF (per ctc)", "m:split_vcf_contacts")
    .row()
    .text("Pecah TXT", "m:split_txt")
    .row()
    .text("Gabung VCF", "m:merge_vcf")
    .text("Gabung TXT", "m:merge_txt");
}

export function cancelKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("❌ Batal / Menu", "m:cancel");
}

export function doneKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Selesai", "m:done")
    .text("❌ Batal", "m:cancel");
}

export function filenameChoiceKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("📋 Pakai nama kontak", "m:fname_same")
    .row()
    .text("✏️ Nama baru (custom)", "m:fname_custom")
    .row()
    .text("❌ Batal", "m:cancel");
}
