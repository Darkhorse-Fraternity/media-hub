import type { z } from "zod/v4";
import { TRPCError } from "@trpc/server";

import type { db as applicationDb } from "@acme/db/client";
import type {
  listMediaPrevisRevisionsSchema,
  listMediaPrevisScenesSchema,
} from "@acme/validators";
import { and, count, desc, eq, isNull, like, lte, or } from "@acme/db";
import { mediaPrevisRevision, mediaPrevisScene } from "@acme/db/schema";

type Database = typeof applicationDb;
type Reader = Pick<Database, "select">;
type Scene = typeof mediaPrevisScene.$inferSelect;
type Revision = typeof mediaPrevisRevision.$inferSelect;
async function requireScene(database: Reader, userId: string, id: string) {
  const [scene] = await database
    .select()
    .from(mediaPrevisScene)
    .where(
      and(
        eq(mediaPrevisScene.id, id),
        eq(mediaPrevisScene.ownerUserId, userId),
      ),
    )
    .limit(1);
  if (!scene)
    throw new TRPCError({ code: "NOT_FOUND", message: "白模场景不存在" });
  return scene;
}

async function requireRevision(
  database: Reader,
  userId: string,
  revisionId: string,
  sceneId?: string,
) {
  const [row] = await database
    .select({ revision: mediaPrevisRevision })
    .from(mediaPrevisRevision)
    .innerJoin(
      mediaPrevisScene,
      eq(mediaPrevisRevision.sceneId, mediaPrevisScene.id),
    )
    .where(
      and(
        eq(mediaPrevisRevision.id, revisionId),
        eq(mediaPrevisScene.ownerUserId, userId),
        sceneId === undefined
          ? undefined
          : eq(mediaPrevisRevision.sceneId, sceneId),
      ),
    )
    .limit(1);
  if (!row)
    throw new TRPCError({ code: "NOT_FOUND", message: "白模版本不存在" });
  return row.revision;
}

export async function listPrevisScenes(
  database: Database,
  userId: string,
  input: z.infer<typeof listMediaPrevisScenesSchema>,
) {
  // Treat search text literally; '%' and '_' must not become wildcard queries.
  const escaped = input.search.replace(/[\\%_]/g, "\\$&");
  const where = and(
    eq(mediaPrevisScene.ownerUserId, userId),
    input.groupId === undefined
      ? undefined
      : input.groupId === null
        ? isNull(mediaPrevisScene.groupId)
        : eq(mediaPrevisScene.groupId, input.groupId),
    input.status === "active"
      ? isNull(mediaPrevisScene.archivedAt)
      : input.status === "archived"
        ? eq(isNull(mediaPrevisScene.archivedAt), false)
        : undefined,
    input.search
      ? or(
          like(mediaPrevisScene.title, `%${escaped}%`),
          like(mediaPrevisScene.description, `%${escaped}%`),
        )
      : undefined,
  );
  const [items, totals] = await Promise.all([
    database
      .select()
      .from(mediaPrevisScene)
      .where(where)
      .orderBy(desc(mediaPrevisScene.updatedAt), desc(mediaPrevisScene.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize),
    database.select({ total: count() }).from(mediaPrevisScene).where(where),
  ]);
  return {
    items,
    total: totals[0]?.total ?? 0,
    page: input.page,
    pageSize: input.pageSize,
  };
}

export async function getPrevisScene(
  database: Database,
  userId: string,
  id: string,
) {
  const scene = await requireScene(database, userId, id);
  if (!scene.headRevisionId) throw new Error("白模场景没有初始版本");
  return {
    scene,
    revision: await requireRevision(database, userId, scene.headRevisionId, id),
  };
}

export async function getPrevisRevision(
  database: Database,
  userId: string,
  revisionId: string,
) {
  const revision = await requireRevision(database, userId, revisionId);
  return {
    scene: await requireScene(database, userId, revision.sceneId),
    revision,
  };
}

export async function listPrevisRevisions(
  database: Database,
  userId: string,
  input: z.infer<typeof listMediaPrevisRevisionsSchema>,
) {
  const scene = await requireScene(database, userId, input.id);
  const items = await database
    .select({
      id: mediaPrevisRevision.id,
      sceneId: mediaPrevisRevision.sceneId,
      parentRevisionId: mediaPrevisRevision.parentRevisionId,
      revisionNumber: mediaPrevisRevision.revisionNumber,
      checksum: mediaPrevisRevision.checksum,
      engineVersion: mediaPrevisRevision.engineVersion,
      schemaVersion: mediaPrevisRevision.schemaVersion,
      message: mediaPrevisRevision.message,
      createdAt: mediaPrevisRevision.createdAt,
    })
    .from(mediaPrevisRevision)
    .where(
      and(
        eq(mediaPrevisRevision.sceneId, scene.id),
        lte(mediaPrevisRevision.revisionNumber, scene.revisionCount),
      ),
    )
    .orderBy(desc(mediaPrevisRevision.revisionNumber))
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize);
  return {
    items,
    total: scene.revisionCount,
    headRevisionId: scene.headRevisionId,
    page: input.page,
    pageSize: input.pageSize,
  };
}

export type { Scene as MediaPrevisScene, Revision as MediaPrevisRevision };
