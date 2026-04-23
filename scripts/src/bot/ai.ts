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

export interface GroupInfo {
  name: string;
  count: number;
}

export async function analyzeGroupImage(
  imageBytes: Buffer,
  mimeType: string,
): Promise<GroupInfo> {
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
              "Ini screenshot info grup chat (WhatsApp/Telegram). Ambil NAMA GRUP dan JUMLAH ANGGOTA. Bisa lebih dari satu grup dalam satu gambar. Balas HANYA JSON array, tanpa markdown, format: [{\"name\":\"Nama Grup\",\"count\":123}]. Jika tidak ada, balas [].",
          },
        ],
      },
    ],
    config: { maxOutputTokens: 8192, responseMimeType: "application/json" },
  });
  const text = (res.text || "").trim();
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const total = parsed.reduce((s: number, p: { count?: number }) => s + (Number(p.count) || 0), 0);
      const names = parsed.map((p: { name?: string }) => p.name || "?").join(" + ");
      return { name: names, count: total };
    }
  } catch {
    // fallback below
  }
  const match = text.match(/\d[\d.,]*/);
  const n = match ? parseInt(match[0].replace(/[.,]/g, ""), 10) : 0;
  return { name: "?", count: Number.isFinite(n) ? n : 0 };
}

export async function chatWithAI(prompt: string): Promise<string> {
  const ai = getClient();
  const res = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    config: { maxOutputTokens: 8192 },
  });
  return (res.text || "").trim() || "(kosong)";
}
