export function extractNumbers(text: string): string[] {
  const tokens = text.split(/[\s,;|]+/);
  const numbers: string[] = [];
  for (const t of tokens) {
    const cleaned = t.replace(/[^\d+]/g, "");
    if (!cleaned) continue;
    const digits = cleaned.replace(/\+/g, "");
    if (digits.length < 7 || digits.length > 15) continue;
    numbers.push("+" + digits);
  }
  return numbers;
}

export function buildVcf(
  contacts: { name: string; tel: string }[],
): string {
  return contacts
    .map(
      (c) =>
        `BEGIN:VCARD\nVERSION:3.0\nFN:${escapeVcf(c.name)}\nTEL;TYPE=CELL:${c.tel}\nEND:VCARD`,
    )
    .join("\n");
}

function escapeVcf(s: string): string {
  return s.replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
}

export function parseVcf(
  content: string,
): { name: string; tel: string }[] {
  const cards = content.split(/END:VCARD/i);
  const result: { name: string; tel: string }[] = [];
  for (const card of cards) {
    const trimmed = card.trim();
    if (!trimmed) continue;
    const fnMatch = trimmed.match(/FN[^:]*:(.+)/i);
    const telMatches = [...trimmed.matchAll(/TEL[^:]*:(.+)/gi)];
    const name = fnMatch ? fnMatch[1].trim() : "";
    if (telMatches.length === 0) continue;
    for (const m of telMatches) {
      const tel = m[1].trim().replace(/[^\d+]/g, "");
      if (!tel) continue;
      result.push({ name, tel });
    }
  }
  return result;
}

export function splitVcfByCount(
  contacts: { name: string; tel: string }[],
  perFile: number,
): { name: string; tel: string }[][] {
  const chunks: { name: string; tel: string }[][] = [];
  for (let i = 0; i < contacts.length; i += perFile) {
    chunks.push(contacts.slice(i, i + perFile));
  }
  return chunks;
}

export function splitIntoNFiles<T>(items: T[], n: number): T[][] {
  if (n <= 1) return [items];
  const size = Math.ceil(items.length / n);
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export function safeFilename(name: string): string {
  return name.replace(/[^\w.\-]+/g, "_").slice(0, 60) || "file";
}
