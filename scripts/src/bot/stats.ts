import { promises as fs } from "node:fs";
import path from "node:path";

export interface UserStat {
  id: number;
  username: string;
  firstName: string;
  ops: Record<string, number>;
  total: number;
  firstSeen: string;
  lastSeen: string;
}

const FILE = path.resolve(process.cwd(), "scripts/data/stats.json");

let cache: Record<string, UserStat> | null = null;
let saveTimer: NodeJS.Timeout | null = null;

async function load(): Promise<Record<string, UserStat>> {
  if (cache) return cache;
  try {
    const raw = await fs.readFile(FILE, "utf-8");
    cache = JSON.parse(raw);
  } catch {
    cache = {};
  }
  return cache!;
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    if (!cache) return;
    try {
      await fs.mkdir(path.dirname(FILE), { recursive: true });
      await fs.writeFile(FILE, JSON.stringify(cache, null, 2));
    } catch (err) {
      console.error("stats save failed:", err);
    }
  }, 1000);
}

export async function recordOp(
  user: { id: number; username?: string; first_name?: string } | undefined,
  op: string,
) {
  if (!user) return;
  const data = await load();
  const key = String(user.id);
  const now = new Date().toISOString();
  const existing = data[key];
  if (existing) {
    existing.username = user.username || existing.username;
    existing.firstName = user.first_name || existing.firstName;
    existing.ops[op] = (existing.ops[op] || 0) + 1;
    existing.total += 1;
    existing.lastSeen = now;
  } else {
    data[key] = {
      id: user.id,
      username: user.username || "",
      firstName: user.first_name || "",
      ops: { [op]: 1 },
      total: 1,
      firstSeen: now,
      lastSeen: now,
    };
  }
  scheduleSave();
}

export async function getAllStats(): Promise<UserStat[]> {
  const data = await load();
  return Object.values(data).sort((a, b) => b.total - a.total);
}

export async function getTotals(): Promise<{
  users: number;
  ops: number;
  perOp: Record<string, number>;
}> {
  const stats = await getAllStats();
  const perOp: Record<string, number> = {};
  let ops = 0;
  for (const s of stats) {
    ops += s.total;
    for (const [k, v] of Object.entries(s.ops)) {
      perOp[k] = (perOp[k] || 0) + v;
    }
  }
  return { users: stats.length, ops, perOp };
}
