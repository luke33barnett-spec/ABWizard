/**
 * Backup file: gzip of one JSON line (manifest + user data) followed by the
 * dataset snapshot CSV. Self-contained, produced and read locally.
 */
import type { FileReport } from "@/lib/ingest";
import { gunzip, gzip } from "@/lib/persistence";
import { parseUserData, type UserData } from "@/lib/userdata";

const MAGIC = "abwizard-backup";
export interface BackupContents {
  createdAt: string;
  pitches: number;
  reports: FileReport[];
  userData: UserData;
  csv: Uint8Array;
}

export async function buildBackup(c: BackupContents): Promise<Blob> {
  const head = new TextEncoder().encode(`${JSON.stringify({ kind: MAGIC, format: 1, createdAt: c.createdAt, pitches: c.pitches, reports: c.reports, userData: c.userData })}\n`);
  const all = new Uint8Array(head.length + c.csv.length);
  all.set(head);
  all.set(c.csv, head.length);
  return new Blob([(await gzip(all)).data as BlobPart], { type: "application/gzip" });
}

export async function readBackup(bytes: Uint8Array): Promise<BackupContents> {
  let raw = bytes;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    raw = await gunzip(bytes).catch(() => {
      throw new Error("The backup file is damaged or incomplete.");
    });
  }
  const nl = raw.indexOf(10);
  let m: Record<string, unknown> | null = null;
  try {
    m = nl > 0 ? (JSON.parse(new TextDecoder().decode(raw.subarray(0, nl))) as Record<string, unknown>) : null;
  } catch {
    /* handled below */
  }
  if (!m || m.kind !== MAGIC) throw new Error("This is not an ABWizard backup file.");
  if (Number(m.format) > 1) throw new Error("This backup was made by a newer version of ABWizard.");
  return { createdAt: String(m.createdAt), pitches: Number(m.pitches) || 0, reports: Array.isArray(m.reports) ? (m.reports as FileReport[]) : [], userData: parseUserData(m.userData), csv: raw.subarray(nl + 1) };
}
