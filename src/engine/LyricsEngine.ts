import type { LyricLine } from '../types/music';

const LRC_TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

export function parseLrc(lrcContent: string): LyricLine[] {
  if (!lrcContent || !lrcContent.trim()) {
    return [];
  }

  const parsedLines: LyricLine[] = [];
  const rawRows = lrcContent.split(/\r?\n/);

  for (const row of rawRows) {
    LRC_TIMESTAMP_REGEX.lastIndex = 0;
    const timestampsMs: number[] = [];
    let match: RegExpExecArray | null = LRC_TIMESTAMP_REGEX.exec(row);

    while (match !== null) {
      const minutes = Number.parseInt(match[1], 10);
      const seconds = Number.parseInt(match[2], 10);
      const fractionRaw = match[3] ?? '0';
      const millis =
        fractionRaw.length === 3
          ? Number.parseInt(fractionRaw, 10)
          : fractionRaw.length === 2
            ? Number.parseInt(fractionRaw, 10) * 10
            : Number.parseInt(fractionRaw, 10) * 100;

      if (Number.isFinite(minutes) && Number.isFinite(seconds) && Number.isFinite(millis)) {
        timestampsMs.push(minutes * 60_000 + seconds * 1_000 + millis);
      }
      match = LRC_TIMESTAMP_REGEX.exec(row);
    }

    if (timestampsMs.length === 0) {
      // Ignore metadata tags like [ar:...], [ti:...], [offset:...]
      continue;
    }

    const text = row.replace(LRC_TIMESTAMP_REGEX, '').trim();
    if (!text) {
      continue;
    }

    for (const timeMs of timestampsMs) {
      parsedLines.push({ timeMs, text });
    }
  }

  parsedLines.sort((a, b) => a.timeMs - b.timeMs);
  return parsedLines;
}

export function findActiveLineIndex(
  lines: readonly LyricLine[],
  currentTimeMs: number,
  offsetMs = 0
): number {
  if (lines.length === 0 || !Number.isFinite(currentTimeMs)) {
    return -1;
  }

  const targetMs = currentTimeMs + offsetMs;
  if (targetMs < lines[0].timeMs) {
    return -1;
  }

  let low = 0;
  let high = lines.length - 1;
  let result = -1;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (lines[mid].timeMs <= targetMs) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return result;
}

export class LyricsEngine {
  private lines: LyricLine[] = [];
  private offsetMs = 0;

  loadLrc(lrcContent: string): LyricLine[] {
    this.lines = parseLrc(lrcContent);
    return this.getLines();
  }

  setLines(lines: readonly LyricLine[]): void {
    this.lines = [...lines].sort((a, b) => a.timeMs - b.timeMs);
  }

  getLines(): LyricLine[] {
    return this.lines.map((line) => ({ ...line }));
  }

  setOffsetMs(ms: number): void {
    if (Number.isFinite(ms)) {
      this.offsetMs = Math.round(ms);
    }
  }

  adjustOffsetMs(deltaMs: number): number {
    this.setOffsetMs(this.offsetMs + deltaMs);
    return this.offsetMs;
  }

  getOffsetMs(): number {
    return this.offsetMs;
  }

  getActiveIndex(currentTimeSec: number): number {
    return findActiveLineIndex(this.lines, currentTimeSec * 1000, this.offsetMs);
  }

  getActiveLine(currentTimeSec: number): LyricLine | null {
    const index = this.getActiveIndex(currentTimeSec);
    return index >= 0 ? this.lines[index] : null;
  }

  seekTimeForLine(line: LyricLine): number {
    const adjustedMs = Math.max(0, line.timeMs - this.offsetMs);
    return adjustedMs / 1000;
  }
}

export const lyricsEngine = new LyricsEngine();
