import { InlineKeyboard } from "grammy";

export const MENU_TEXT = "Pilih menu:";

export function mainMenu(): InlineKeyboard {
  return new InlineKeyboard()
    .text("TXT → VCF", "m:txt_to_vcf")
    .text("CV ADMIN", "m:text_to_vcf")
    .row()
    .text("Teks → TXT", "m:text_to_txt")
    .text("VCF → TXT", "m:vcf_to_txt")
    .row()
    .text("Pecah VCF (file)", "m:split_vcf_files")
    .text("Pecah VCF (ctc)", "m:split_vcf_contacts")
    .row()
    .text("Pecah TXT", "m:split_txt")
    .row()
    .text("Gabung VCF", "m:merge_vcf")
    .text("Gabung TXT", "m:merge_txt")
    .row()
    .text("List GC", "m:list_gc")
    .text("Rekap GC (AI)", "m:rekap_gc");
}

export function cancelKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("Batal", "m:cancel");
}

export function doneKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Selesai", "m:done")
    .text("Batal", "m:cancel");
}

export function yesNoSplitKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Ya", "m:pecah_yes")
    .text("Tidak", "m:pecah_no")
    .row()
    .text("Batal", "m:cancel");
}

export function splitCountKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("50", "m:split_50")
    .text("100", "m:split_100")
    .text("Custom", "m:split_custom")
    .row()
    .text("Batal", "m:cancel");
}

export function filenameChoiceKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Pakai nama kontak", "m:fname_same")
    .text("Custom", "m:fname_custom")
    .row()
    .text("Batal", "m:cancel");
}
