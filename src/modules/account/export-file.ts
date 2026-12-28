import { randomUUID } from "node:crypto";
import { open, rm, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

/** Text is written once this much has gathered: a file system call per recipe would be slow. */
const flushChars = 256 * 1024;

export type ExportFile = { size: number; body: ReadableStream<Uint8Array>; /** Runs once the download ends, also when it is cut off. */ onClosed: (done: () => void) => void };

/**
 * Writes the pieces to a temporary file and gives it back for reading. A file and not a direct answer: the database
 * connection is free before the download starts, however slow the phone is, and an error still gets a proper answer.
 * The file has no name from the start (removed while open), so nothing is left behind even when the process dies.
 */
export async function writeExportFile(write: (piece: (text: string) => Promise<void>) => Promise<void>): Promise<ExportFile> {
  const path = join(tmpdir(), `life-os-eksport-${randomUUID()}`);
  const file = await open(path, "wx+", 0o600);
  try {
    await rm(path);
    let size = 0;
    let waiting: string[] = [];
    let chars = 0;
    const flush = async () => {
      const bytes = Buffer.from(waiting.join(""));
      waiting = [];
      chars = 0;
      await file.writeFile(bytes);
      size += bytes.byteLength;
    };
    await write(async (text) => {
      waiting.push(text);
      chars += text.length;
      if (chars >= flushChars) await flush();
    });
    await flush();
    return readBack(file, size);
  } catch (error) {
    await file.close();
    throw error;
  }
}

function readBack(file: FileHandle, size: number): ExportFile {
  const stream = file.createReadStream({ start: 0 });
  return {
    size,
    body: Readable.toWeb(stream) as ReadableStream<Uint8Array>,
    onClosed: (done) => {
      // A phone that stopped reading must not hold the file for ever.
      const limit = setTimeout(() => stream.destroy(new Error("Export download took too long")), downloadLimitMs);
      limit.unref();
      stream.once("close", () => { clearTimeout(limit); done(); });
    },
  };
}

/** Enough for the largest file over a slow phone connection. */
const downloadLimitMs = 30 * 60_000;
