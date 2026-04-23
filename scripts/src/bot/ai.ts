import { GoogleGenAI } from "@google/genai";

const baseURL = process.env.AI_INTEGRATIONS_GEMINI_BASE_URL;
const apiKey = process.env.AI_INTEGRATIONS_GEMINI_API_KEY;

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!baseURL || !apiKey) {
    throw new Error("Gemini integration not configured");
  }
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: "", baseUrl: baseURL },
    });
  }
  return client;
}

export async function countMembersInImage(
  imageBytes: Buffer,
  mimeType: string,
): Promise<number> {
  const ai = getClient();
  const res = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              data: imageBytes.toString("base64"),
              mimeType,
            },
          },
          {
            text:
              "Ini screenshot info grup chat (WhatsApp/Telegram). Cari teks jumlah anggota grup (contoh: '142 anggota', '142 members', '142 participants'). Balas HANYA satu angka (jumlah anggota). Jika tidak yakin, balas 0.",
          },
        ],
      },
    ],
    config: { maxOutputTokens: 8192 },
  });
  const text = (res.text || "").trim();
  const match = text.match(/\d[\d.,]*/);
  if (!match) return 0;
  const n = parseInt(match[0].replace(/[.,]/g, ""), 10);
  return Number.isFinite(n) ? n : 0;
}
