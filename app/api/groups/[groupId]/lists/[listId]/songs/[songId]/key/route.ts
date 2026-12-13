import { recordActivitySafely } from "@/lib/activity/server";
import { NextResponse } from "next/server";
import { chain } from "@/lib/api/composeRoute";
import { requireAuth, requireGroupAccess } from "@/lib/api/routeGuards";
import { SongList } from "@/models/SongList";
import { parseSongKey } from "@/utils/songKey";
import "@/models/Arrangement";
import "@/models/Song";
import "@/models/User";

type SongKeyRouteParams = {
  groupId: string;
  listId: string;
  songId: string;
};

export const PATCH = chain<SongKeyRouteParams>()
  .use(requireAuth)
  .use(requireGroupAccess)
  .handler(async (request, { params, session }) => {
    try {
      const { groupId, listId, songId } = params;
      const body = await request.json();
      const rawKey = body?.key;

      let normalizedKey: string | null = null;
      if (rawKey !== null && rawKey !== undefined && rawKey !== "") {
        if (typeof rawKey !== "string") {
          return NextResponse.json(
            { message: "Некоректний формат тональності" },
            { status: 400 },
          );
        }
        const parsed = parseSongKey(rawKey);
        if (!parsed) {
          return NextResponse.json(
            { message: "Некоректний формат тональності" },
            { status: 400 },
          );
        }
        normalizedKey = parsed.canonicalKey;
      }

      const list = await SongList.findOne({ _id: listId, groupId });
      if (!list) {
        return NextResponse.json(
          { message: "Список пісень не знайдено" },
          { status: 404 },
        );
      }

      const songInList = list.songs?.some(
        (song: { toString(): string }) => song.toString() === songId,
      );
      if (!songInList) {
        return NextResponse.json(
          { message: "Пісню не знайдено у списку" },
          { status: 404 },
        );
      }

      if (!list.songKeys) {
        list.songKeys = [];
      }

      list.songKeys = list.songKeys.filter(
        (sk: { song: { toString(): string } }) => sk.song.toString() !== songId,
      );

      if (normalizedKey) {
        list.songKeys.push({
          song: songId,
          key: normalizedKey,
        });
      }

      list.updatedBy = session.user.id;
      await list.save();

      await recordActivitySafely({
        action: "playlist.key.updated",
        actorId: session.user.id,
        targetId: String(listId),
        targetLabel: String(list.name).slice(0, 200),
        groupId: String(groupId),
        payload: {
          songId,
          key: normalizedKey,
        },
      });

      const updatedList = await SongList.findById(list._id)
        .populate("songs")
        .populate("songArrangements.arrangement")
        .populate("createdBy", "firstName username")
        .populate("updatedBy", "firstName username");

      return NextResponse.json({
        success: true,
        message: "Тональність для пісні оновлено",
        list: updatedList,
      });
    } catch (error) {
      console.error("Error setting song key in list:", error);
      return NextResponse.json({ message: "Помилка сервера" }, { status: 500 });
    }
  });
