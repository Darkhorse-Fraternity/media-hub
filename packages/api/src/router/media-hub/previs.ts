import type { TRPCRouterRecord } from "@trpc/server";
import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";

import {
  changeMediaPrevisRenderSchema,
  createMediaPrevisGroupSchema,
  createMediaPrevisRenderSchema,
  createMediaPrevisRevisionSchema,
  createMediaPrevisSceneSchema,
  deleteMediaPrevisGroupSchema,
  forkMediaPrevisSceneSchema,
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
  updateMediaPrevisGroupSchema,
  updateMediaPrevisSceneSchema,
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
import {
  createPrevisGroup,
  deletePrevisGroup,
  listPrevisGroups,
  updatePrevisGroup,
} from "./previs-group-service";
import {
  assertPrevisEnabled,
  changePrevisRender,
  createPrevisRender,
  findOwnedPrevisArtifact,
  getPrevisRender,
  importPrevisImages,
  isLegacyPrevisWritable,
  listPrevisRenderItems,
  listPrevisRenders,
  requestPrevisThumbnail,
} from "./previs-render-service";
import { startPrevisScheduler } from "./previs-render-worker";
import {
  createPrevisRevision,
  createPrevisScene,
  forkPrevisScene,
  getPrevisRevision,
  getPrevisScene,
  listPrevisRevisions,
  listPrevisScenes,
  updatePrevisScene,
} from "./previs-service";

startPrevisScheduler();
startAwThreeVideoExportScheduler();
const previsProcedure = protectedProcedure.use(({ next }) => {
  assertPrevisEnabled();
  return next();
});
const legacyWriteProcedure = previsProcedure.use(({ next }) => {
  if (!isLegacyPrevisWritable())
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "旧白模场景已切为只读。新建铁路参考请使用 AW Three。",
    });
  return next();
});

export const mediaPrevisRouter = {
  legacyWritable: previsProcedure.query(isLegacyPrevisWritable),
  awThreeVideoAvailable: previsProcedure.query(isAwThreeVideoEnabled),
  awThreeVideos: previsProcedure
    .input(listMediaAwThreeVideoExportsSchema)
    .query(({ ctx, input }) =>
      listAwThreeVideoExports(ctx.db, ctx.session.user.id, input),
    ),
  createAwThreeVideo: previsProcedure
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
  awThreeVideo: previsProcedure
    .input(z.strictObject({ id: z.uuid() }))
    .query(({ ctx, input }) =>
      getAwThreeVideoExport(ctx.db, ctx.session.user.id, input.id),
    ),
  cancelAwThreeVideo: previsProcedure
    .input(z.strictObject({ id: z.uuid() }))
    .mutation(({ ctx, input }) =>
      cancelAwThreeVideoExport(ctx.db, ctx.session.user.id, input.id),
    ),
  retryAwThreeVideo: previsProcedure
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
  groups: previsProcedure.query(({ ctx }) =>
    listPrevisGroups(ctx.db, ctx.session.user.id),
  ),
  createGroup: legacyWriteProcedure
    .input(createMediaPrevisGroupSchema)
    .mutation(({ ctx, input }) =>
      createPrevisGroup(ctx.db, ctx.session.user.id, input),
    ),
  updateGroup: legacyWriteProcedure
    .input(updateMediaPrevisGroupSchema)
    .mutation(({ ctx, input }) =>
      updatePrevisGroup(ctx.db, ctx.session.user.id, input),
    ),
  deleteGroup: legacyWriteProcedure
    .input(deleteMediaPrevisGroupSchema)
    .mutation(({ ctx, input }) =>
      deletePrevisGroup(ctx.db, ctx.session.user.id, input),
    ),
  thumbnail: legacyWriteProcedure
    .input(mediaPrevisSceneIdSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await requestPrevisThumbnail(
        ctx.db,
        ctx.session.user.id,
        input.id,
        true,
      );
      startPrevisScheduler();
      return result;
    }),
  create: legacyWriteProcedure
    .input(createMediaPrevisSceneSchema)
    .mutation(({ ctx, input }) =>
      createPrevisScene(ctx.db, ctx.session.user.id, input),
    ),
  list: previsProcedure
    .input(listMediaPrevisScenesSchema)
    .query(({ ctx, input }) =>
      listPrevisScenes(ctx.db, ctx.session.user.id, input),
    ),
  get: previsProcedure
    .input(mediaPrevisSceneIdSchema)
    .query(({ ctx, input }) =>
      getPrevisScene(ctx.db, ctx.session.user.id, input.id),
    ),
  update: legacyWriteProcedure
    .input(updateMediaPrevisSceneSchema)
    .mutation(({ ctx, input }) =>
      updatePrevisScene(ctx.db, ctx.session.user.id, input),
    ),
  createRevision: legacyWriteProcedure
    .input(createMediaPrevisRevisionSchema)
    .mutation(({ ctx, input }) =>
      createPrevisRevision(ctx.db, ctx.session.user.id, input),
    ),
  revisions: previsProcedure
    .input(listMediaPrevisRevisionsSchema)
    .query(({ ctx, input }) =>
      listPrevisRevisions(ctx.db, ctx.session.user.id, input),
    ),
  revision: previsProcedure
    .input(mediaPrevisRevisionIdSchema)
    .query(({ ctx, input }) =>
      getPrevisRevision(ctx.db, ctx.session.user.id, input.revisionId),
    ),
  fork: legacyWriteProcedure
    .input(forkMediaPrevisSceneSchema)
    .mutation(({ ctx, input }) =>
      forkPrevisScene(ctx.db, ctx.session.user.id, input),
    ),
  createRender: legacyWriteProcedure
    .input(createMediaPrevisRenderSchema)
    .mutation(async ({ ctx, input }) => {
      const render = await createPrevisRender(
        ctx.db,
        ctx.session.user.id,
        input,
      );
      startPrevisScheduler();
      return getPrevisRender(ctx.db, ctx.session.user.id, render.id);
    }),
  renders: previsProcedure
    .input(listMediaPrevisRendersSchema)
    .query(({ ctx, input }) =>
      listPrevisRenders(ctx.db, ctx.session.user.id, input),
    ),
  render: previsProcedure
    .input(mediaPrevisRenderIdSchema)
    .query(({ ctx, input }) =>
      getPrevisRender(ctx.db, ctx.session.user.id, input.renderId),
    ),
  renderItems: previsProcedure
    .input(listMediaPrevisRenderItemsSchema)
    .query(({ ctx, input }) =>
      listPrevisRenderItems(ctx.db, ctx.session.user.id, input),
    ),
  cancelRender: previsProcedure
    .input(changeMediaPrevisRenderSchema)
    .mutation(({ ctx, input }) =>
      changePrevisRender(ctx.db, ctx.session.user.id, input, "cancel"),
    ),
  retryRender: legacyWriteProcedure
    .input(changeMediaPrevisRenderSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await changePrevisRender(
        ctx.db,
        ctx.session.user.id,
        input,
        "retry",
      );
      startPrevisScheduler();
      return result;
    }),
  importImages: previsProcedure
    .input(importMediaPrevisImagesSchema)
    .mutation(({ ctx, input }) =>
      importPrevisImages(ctx.db, ctx.session.user.id, input),
    ),
  artifact: previsProcedure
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
