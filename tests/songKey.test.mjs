import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function load(file, dependencies = {}) {
  const code = ts.transpileModule(
    readFileSync(new URL(`../${file}`, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const loaded = { exports: {} };
  new Function("require", "module", "exports", code)(
    (name) => (name in dependencies ? dependencies[name] : require(name)),
    loaded,
    loaded.exports,
  );
  return loaded.exports;
}

const songKey = load("app/utils/songKey.ts");
const chordTransposition = load("app/utils/chordTransposition.ts");

test("parseSongKey parses major, minor, accidentals, unicode symbols and rejects invalid values", () => {
  assert.deepEqual(songKey.parseSongKey("C"), {
    pitch: 0,
    isMinor: false,
    canonicalKey: "C",
  });
  assert.deepEqual(songKey.parseSongKey(" am "), {
    pitch: 9,
    isMinor: true,
    canonicalKey: "Am",
  });
  assert.deepEqual(songKey.parseSongKey("F♯m"), {
    pitch: 6,
    isMinor: true,
    canonicalKey: "F#m",
  });
  assert.deepEqual(songKey.parseSongKey("B♭"), {
    pitch: 10,
    isMinor: false,
    canonicalKey: "Bb",
  });
  assert.deepEqual(songKey.parseSongKey("C# minor"), {
    pitch: 1,
    isMinor: true,
    canonicalKey: "C#m",
  });

  for (const invalid of [null, undefined, "", "   ", "H", "До мажор", "C7", "Amaj7"]) {
    assert.equal(songKey.parseSongKey(invalid), null);
  }
});

test("getTransposeSemitones computes signed shortest distance and guards mode mismatch", () => {
  assert.equal(songKey.getTransposeSemitones("C", "D"), 2);
  assert.equal(songKey.getTransposeSemitones("C", "B"), -1);
  assert.equal(songKey.getTransposeSemitones("G", "D"), -5);
  assert.equal(songKey.getTransposeSemitones("Am", "Cm"), 3);
  assert.equal(songKey.getTransposeSemitones("Bb", "C"), 2);
  assert.equal(songKey.getTransposeSemitones("C", "C"), 0);
  // Mode mismatch or missing keys fallback safely to 0
  assert.equal(songKey.getTransposeSemitones("C", "Am"), 0);
  assert.equal(songKey.getTransposeSemitones(null, "D"), 0);
  assert.equal(songKey.getTransposeSemitones("C", null), 0);
});

test("getTransposeSemitones + transposeContent transposes chords accurately to target key", () => {
  const semitones = songKey.getTransposeSemitones("Am", "Bm");
  assert.equal(semitones, 2);
  assert.equal(
    chordTransposition.transposeContent("[Am]Славте [F]Госпо[C]да, [G/B]Боже", semitones),
    "[Bm]Славте [G]Госпо[D]да, [A/C#]Боже",
  );
});

test("getKeyOptionsForSong generates 12 mode-matching options and resolveSelectedKeyOption handles enharmonics", () => {
  const majorOptions = songKey.getKeyOptionsForSong("Bb");
  assert.equal(majorOptions.length, 12);
  assert.deepEqual(majorOptions[10], {
    value: "Bb",
    label: "Bb (оригінал)",
    isOriginal: true,
  });
  assert.deepEqual(majorOptions[1], {
    value: "C#",
    label: "C# / Db",
    isOriginal: false,
  });

  const minorOptions = songKey.getKeyOptionsForSong("Am");
  assert.equal(minorOptions.length, 12);
  assert.equal(minorOptions[9].label, "Am (оригінал)");
  assert.equal(minorOptions[3].label, "D#m / Ebm");

  assert.equal(songKey.resolveSelectedKeyOption("C", "Bb")?.value, "A#");
  assert.equal(songKey.resolveSelectedKeyOption("C", null)?.value, "C");
});

test("PATCH /api/groups/[groupId]/lists/[listId]/songs/[songId]/key validates, persists and clears song keys", async () => {
  const savedLists = [];
  const activities = [];
  const listDoc = {
    _id: "list-1",
    name: "Неділя",
    groupId: "group-1",
    songs: [{ toString: () => "song-1" }],
    songKeys: [],
    updatedBy: null,
    async save() {
      savedLists.push(JSON.parse(JSON.stringify(this.songKeys)));
    },
  };
  const query = (result) => ({
    populate() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    },
  });

  const route = load(
    "app/api/groups/[groupId]/lists/[listId]/songs/[songId]/key/route.ts",
    {
      "next/server": {
        NextResponse: {
          json: (body, init = {}) =>
            new Response(JSON.stringify(body), {
              status: init.status ?? 200,
              headers: { "content-type": "application/json" },
            }),
        },
      },
      "@/lib/api/composeRoute": {
        chain: () => {
          const builder = {
            use() {
              return builder;
            },
            handler(fn) {
              return (req, ctx) =>
                fn(req, { ...ctx, session: { user: { id: "user-1" } } });
            },
          };
          return builder;
        },
      },
      "@/lib/api/routeGuards": { requireAuth: () => {}, requireGroupAccess: () => {} },
      "@/models/SongList": {
        SongList: {
          findOne: async () => listDoc,
          findById: () => query(listDoc),
        },
      },
      "@/utils/songKey": songKey,
      "@/lib/activity/server": {
        recordActivitySafely: async (event) => {
          activities.push(event);
        },
      },
      "@/models/Arrangement": {},
      "@/models/Song": {},
      "@/models/User": {},
    },
  );

  const params = { groupId: "group-1", listId: "list-1", songId: "song-1" };

  // Reject invalid key
  const badRes = await route.PATCH(
    new Request("http://localhost", {
      method: "PATCH",
      body: JSON.stringify({ key: "invalid-key" }),
    }),
    { params },
  );
  assert.equal(badRes.status, 400);

  // Set key to Bb -> normalized and saved
  const setRes = await route.PATCH(
    new Request("http://localhost", {
      method: "PATCH",
      body: JSON.stringify({ key: "b♭" }),
    }),
    { params },
  );
  assert.equal(setRes.status, 200);
  assert.deepEqual(listDoc.songKeys, [{ song: "song-1", key: "Bb" }]);
  assert.equal(activities[0].action, "playlist.key.updated");
  assert.deepEqual(activities[0].payload, { songId: "song-1", key: "Bb" });

  // Clear key with null
  const clearRes = await route.PATCH(
    new Request("http://localhost", {
      method: "PATCH",
      body: JSON.stringify({ key: null }),
    }),
    { params },
  );
  assert.equal(clearRes.status, 200);
  assert.deepEqual(listDoc.songKeys, []);
  assert.deepEqual(activities[1].payload, { songId: "song-1", key: null });
});
