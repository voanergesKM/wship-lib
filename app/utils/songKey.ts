const CHROMATIC_SHARP = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

const CHROMATIC_LABELS = [
  "C",
  "C# / Db",
  "D",
  "D# / Eb",
  "E",
  "F",
  "F# / Gb",
  "G",
  "G# / Ab",
  "A",
  "A# / Bb",
  "B",
] as const;

const ROOT_TO_PITCH: Record<string, number> = {
  C: 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  "E#": 5,
  F: 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
  Cb: 11,
  "B#": 0,
};

const VALID_SUFFIXES = new Set(["", "m", "min", "minor", "maj", "major"]);
const MINOR_SUFFIXES = new Set(["m", "min", "minor"]);

export interface ParsedSongKey {
  pitch: number;
  isMinor: boolean;
  canonicalKey: string;
}

export interface SongKeyOption {
  value: string;
  label: string;
  isOriginal: boolean;
}

/**
 * Parses a song key string (e.g. "C", "Am", "F#m", "Bb") into pitch class and mode.
 */
export function parseSongKey(rawKey?: string | null): ParsedSongKey | null {
  if (!rawKey) return null;

  const normalized = rawKey
    .trim()
    .replaceAll("♯", "#")
    .replaceAll("♭", "b");

  const match = /^([A-Ga-g])([#b]?)\s*([a-zA-Z]*)$/.exec(normalized);
  if (!match) return null;

  const suffix = match[3].toLowerCase();
  if (!VALID_SUFFIXES.has(suffix)) return null;

  const root = `${match[1].toUpperCase()}${match[2]}`;
  const pitch = ROOT_TO_PITCH[root];
  if (pitch === undefined) return null;

  const isMinor = MINOR_SUFFIXES.has(suffix);
  return {
    pitch,
    isMinor,
    canonicalKey: `${root}${isMinor ? "m" : ""}`,
  };
}

/**
 * Computes signed shortest semitone delta in [-5, +6] from sourceKey to targetKey.
 */
export function getTransposeSemitones(
  sourceKey?: string | null,
  targetKey?: string | null,
): number {
  const source = parseSongKey(sourceKey);
  const target = parseSongKey(targetKey);
  if (!source || !target || source.isMinor !== target.isMinor) return 0;

  let diff = (((target.pitch - source.pitch) % 12) + 12) % 12;
  if (diff > 6) diff -= 12;
  return diff;
}

/**
 * Generates the 12 chromatic key options matching the song's base mode (major or minor).
 */
export function getKeyOptionsForSong(
  baseKey?: string | null,
): SongKeyOption[] {
  const parsed = parseSongKey(baseKey);
  if (!parsed) return [];

  return CHROMATIC_SHARP.map((sharpRoot, pitch) => {
    const isOriginal = pitch === parsed.pitch;
    const value = isOriginal
      ? parsed.canonicalKey
      : `${sharpRoot}${parsed.isMinor ? "m" : ""}`;

    const baseLabel = isOriginal
      ? parsed.canonicalKey
      : parsed.isMinor
        ? CHROMATIC_LABELS[pitch]
            .split(" / ")
            .map((note) => `${note}m`)
            .join(" / ")
        : CHROMATIC_LABELS[pitch];

    return {
      value,
      label: isOriginal ? `${baseLabel} (оригінал)` : baseLabel,
      isOriginal,
    };
  });
}

/**
 * Resolves the dropdown option value for a song's baseKey and optional playlist override.
 */
export function resolveSelectedKeyOption(
  baseKey: string,
  assignedKey?: string | null,
): SongKeyOption | undefined {
  const options = getKeyOptionsForSong(baseKey);
  if (options.length === 0) return undefined;

  const baseParsed = parseSongKey(baseKey);
  const targetParsed = parseSongKey(assignedKey);

  if (
    baseParsed &&
    targetParsed &&
    baseParsed.isMinor === targetParsed.isMinor
  ) {
    return options[targetParsed.pitch];
  }

  return options.find((opt) => opt.isOriginal);
}
