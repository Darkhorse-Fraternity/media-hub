import type { db as applicationDb } from "@acme/db/client";
import { and, asc, count, eq } from "@acme/db";
import { mediaPrevisGroup, mediaPrevisScene } from "@acme/db/schema";

type Database = typeof applicationDb;

export async function listPrevisGroups(database: Database, owner: string) {
  const items = await database
    .select({
      id: mediaPrevisGroup.id,
      name: mediaPrevisGroup.name,
      version: mediaPrevisGroup.version,
      createdAt: mediaPrevisGroup.createdAt,
      updatedAt: mediaPrevisGroup.updatedAt,
      sceneCount: count(mediaPrevisScene.id),
    })
    .from(mediaPrevisGroup)
    .leftJoin(
      mediaPrevisScene,
      and(
        eq(mediaPrevisScene.groupId, mediaPrevisGroup.id),
        eq(mediaPrevisScene.ownerUserId, owner),
      ),
    )
    .where(eq(mediaPrevisGroup.ownerUserId, owner))
    .groupBy(mediaPrevisGroup.id)
    .orderBy(asc(mediaPrevisGroup.name), asc(mediaPrevisGroup.id));
  return { items };
}
