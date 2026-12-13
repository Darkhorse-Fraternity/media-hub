import type { TRPCRouterRecord } from "@trpc/server";
import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";

import {
  importMediaPrevisImagesSchema,
  listMediaAwThreeVideoExportsSchema,
  listMediaPrevisRenderItemsSchema,
  listMediaPrevisRendersSchema,
  listMediaPrevisRevisionsSchema,
  listMediaPrevisScenesSchema,
  mediaAwThreeVideoInputSchema,
  mediaPrevisArtifactIdSchema,
  mediaPrevisIdempotencyKeySchema,
  mediaPrevisRenderIdSchema,
  mediaPrevisRevisionIdSchema,
  mediaPrevisSceneIdSchema,
} from "@acme/validators";

import { protectedProcedure } from "../../trpc";
import {
  cancelAwThreeVideoExport,
  createAwThreeVideoExport,
  findOwnedAwThreeVideoArtifact,
  getAwThreeVideoExport,
  isAwThreeVideoEnabled,
  listAwThreeVideoExports,
  retryAwThreeVideoExport,
  startAwThreeVideoExportScheduler,
} from "./aw-three-video-export";
import { listPrevisGroups } from "./previs-group-service";
import {
  findOwnedPrevisArtifact,
  getPrevisRender,
  importPrevisImages,
  listPrevisRenderItems,
  listPrevisRenders,
} from "./previs-render-service";
import {
  getPrevisRevision,
  getPrevisScene,
  listPrevisRevisions,
  listPrevisScenes,
} from "./previs-service";

startAwThreeVideoExportScheduler();

export const mediaPrevisRouter = {
  awThreeVideoAvailable: protectedProcedure.query(isAwThreeVideoEnabled),
  awThreeVideos: protectedProcedure
    .input(listMediaAwThreeVideoExportsSchema)
    .query(({ ctx, input }) =>
      listAwThreeVideoExports(ctx.db, ctx.session.user.id, input),
    ),
  createAwThreeVideo: protectedProcedure
    .input(
      z.strictObject({
        request: mediaAwThreeVideoInputSchema,
        idempotencyKey: mediaPrevisIdempotencyKeySchema,
      }),
    )
    .mutation(({ ctx, input }) =>
      createAwThreeVideoExport(
        ctx.db,
        ctx.session.user.id,
        input.request,
        input.idempotencyKey,
      ),
    ),
  awThreeVideo: protectedProcedure
    .input(z.strictObject({ id: z.uuid() }))
    .query(({ ctx, input }) =>
      getAwThreeVideoExport(ctx.db, ctx.session.user.id, input.id),
    ),
  cancelAwThreeVideo: protectedProcedure
    .input(z.strictObject({ id: z.uuid() }))
    .mutation(({ ctx, input }) =>
      cancelAwThreeVideoExport(ctx.db, ctx.session.user.id, input.id),
    ),
  retryAwThreeVideo: protectedProcedure
    .input(
      z.strictObject({
        id: z.uuid(),
        idempotencyKey: mediaPrevisIdempotencyKeySchema,
      }),
    )
    .mutation(({ ctx, input }) =>
      retryAwThreeVideoExport(
        ctx.db,
        ctx.session.user.id,
        input.id,
        input.idempotencyKey,
      ),
    ),
  groups: protectedProcedure.query(({ ctx }) =>
    listPrevisGroups(ctx.db, ctx.session.user.id),
  ),
  list: protectedProcedure
    .input(listMediaPrevisScenesSchema)
    .query(({ ctx, input }) =>
      listPrevisScenes(ctx.db, ctx.session.user.id, input),
    ),
  get: protectedProcedure
    .input(mediaPrevisSceneIdSchema)
    .query(({ ctx, input }) =>
      getPrevisScene(ctx.db, ctx.session.user.id, input.id),
    ),
  revisions: protectedProcedure
    .input(listMediaPrevisRevisionsSchema)
    .query(({ ctx, input }) =>
      listPrevisRevisions(ctx.db, ctx.session.user.id, input),
    ),
  revision: protectedProcedure
    .input(mediaPrevisRevisionIdSchema)
    .query(({ ctx, input }) =>
      getPrevisRevision(ctx.db, ctx.session.user.id, input.revisionId),
    ),
  renders: protectedProcedure
    .input(listMediaPrevisRendersSchema)
    .query(({ ctx, input }) =>
      listPrevisRenders(ctx.db, ctx.session.user.id, input),
    ),
  render: protectedProcedure
    .input(mediaPrevisRenderIdSchema)
    .query(({ ctx, input }) =>
      getPrevisRender(ctx.db, ctx.session.user.id, input.renderId),
    ),
  renderItems: protectedProcedure
    .input(listMediaPrevisRenderItemsSchema)
    .query(({ ctx, input }) =>
      listPrevisRenderItems(ctx.db, ctx.session.user.id, input),
    ),
  importImages: protectedProcedure
    .input(importMediaPrevisImagesSchema)
    .mutation(({ ctx, input }) =>
      importPrevisImages(ctx.db, ctx.session.user.id, input),
    ),
  artifact: protectedProcedure
    .input(mediaPrevisArtifactIdSchema)
    .query(async ({ ctx, input }) => {
      const owner = ctx.session.user.id;
      const legacy = await findOwnedPrevisArtifact(
        ctx.db,
        owner,
        input.artifactId,
      );
      if (!legacy) {
        const video = await findOwnedAwThreeVideoArtifact(
          ctx.db,
          owner,
          input.artifactId,
        );
        if (!video)
          throw new TRPCError({ code: "NOT_FOUND", message: "白模资源不存在" });
        return video;
      }
      const { artifact, item, render } = legacy;
      return {
        ...artifact,
        spec: item.spec,
        sceneId: render.sceneId,
        renderId: render.id,
        url: `/api/media-hub/previs-artifacts/${artifact.id}`,
      };
    }),
} satisfies TRPCRouterRecord;
