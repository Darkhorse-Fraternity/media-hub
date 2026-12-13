import type { TRPCRouterRecord } from "@trpc/server";
import { TRPCError } from "@trpc/server";

import { and, desc, eq, inArray, isNull, ne } from "@acme/db";
import {
  mediaImageAsset,
  mediaImageJob,
  mediaPrevisArtifact,
} from "@acme/db/schema";
import {
  createMediaImageJobSchema,
  mediaAwThreeCaptureSchema,
  mediaImageIdSchema,
  mediaImageListSchema,
  prepareMediaImageVideoInputsSchema,
} from "@acme/validators";

import { protectedProcedure } from "../../trpc";
import {
  captureAwThree,
  getAwThreeStudio,
  listAwThreeSources,
} from "./aw-three";
import { requireOwnedImageAssets } from "./image-access";
import {
  cancelMediaImageJob,
  getMediaImageProviderHealth,
  scheduleMediaImageJob,
  startMediaImageScheduler,
} from "./image-generation";
import { queueMediaImageJob } from "./image-job-service";

startMediaImageScheduler();

export const mediaImageRouter = {
  providerHealth: protectedProcedure.query(() => getMediaImageProviderHealth()),

  awThreeStudio: protectedProcedure.query(() => getAwThreeStudio()),

  captureAwThree: protectedProcedure
    .input(mediaAwThreeCaptureSchema)
    .mutation(({ ctx, input }) =>
      captureAwThree(ctx.db, ctx.session.user.id, input),
    ),

  awThreeSources: protectedProcedure
    .input(mediaImageIdSchema)
    .query(({ ctx, input }) =>
      listAwThreeSources(ctx.db, ctx.session.user.id, input.id),
    ),

  create: protectedProcedure
    .input(createMediaImageJobSchema)
    .mutation(async ({ ctx, input }) => {
      startMediaImageScheduler();
      const assets = await requireOwnedImageAssets(
        ctx.db,
        ctx.session.user.id,
        input.inputAssetIds,
      );
      return queueMediaImageJob({
        db: ctx.db,
        userId: ctx.session.user.id,
        ...input,
        inputAssetIds: assets.map((asset) => asset.id),
      });
    }),

  list: protectedProcedure
    .input(mediaImageListSchema)
    .query(async ({ ctx, input }) => {
      const [jobs, assets] = await Promise.all([
        ctx.db.query.mediaImageJob.findMany({
          where: and(
            eq(mediaImageJob.createdBy, ctx.session.user.id),
            ne(mediaImageJob.purpose, "image-batch"),
          ),
          orderBy: desc(mediaImageJob.createdAt),
          limit: input.limit,
        }),
        ctx.db.query.mediaImageAsset.findMany({
          where: and(
            eq(mediaImageAsset.ownerUserId, ctx.session.user.id),
            isNull(mediaImageAsset.deletedAt),
          ),
          orderBy: desc(mediaImageAsset.createdAt),
          limit: input.limit,
        }),
      ]);
      const previsIds = assets
        .filter((asset) => asset.origin === "previs")
        .map((asset) => asset.id);
      const sources = previsIds.length
        ? await ctx.db
            .select({
              assetId: mediaPrevisArtifact.imageAssetId,
              artifactId: mediaPrevisArtifact.id,
              revisionId: mediaPrevisArtifact.revisionId,
              itemId: mediaPrevisArtifact.itemId,
              attemptId: mediaPrevisArtifact.attemptId,
            })
            .from(mediaPrevisArtifact)
            .where(inArray(mediaPrevisArtifact.imageAssetId, previsIds))
        : [];
      const sourceByAsset = new Map(
        sources.map((source) => [source.assetId, source]),
      );
      return {
        jobs,
        assets: assets.map((asset) => ({
          ...asset,
          url: `/api/media-hub/images/${encodeURIComponent(asset.id)}`,
          previsSource: sourceByAsset.get(asset.id) ?? null,
        })),
      };
    }),

  prepareVideoInputs: protectedProcedure
    .input(prepareMediaImageVideoInputsSchema)
    .query(async ({ ctx, input }) => {
      const assets = await requireOwnedImageAssets(
        ctx.db,
        ctx.session.user.id,
        input.assetIds,
      );
      return assets.map((asset) => ({
        id: asset.id,
        name: asset.filename,
        contentType: asset.contentType as
          | "image/jpeg"
          | "image/png"
          | "image/webp",
        sizeBytes: asset.sizeBytes,
        url: `/api/media-hub/images/${encodeURIComponent(asset.id)}`,
      }));
    }),

  retry: protectedProcedure
    .input(mediaImageIdSchema)
    .mutation(async ({ ctx, input }) => {
      const [updated] = await ctx.db
        .update(mediaImageJob)
        .set({
          status: "queued",
          providerJobId: null,
          errorMessage: null,
          startedAt: null,
          finishedAt: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(mediaImageJob.id, input.id),
            eq(mediaImageJob.createdBy, ctx.session.user.id),
            eq(mediaImageJob.status, "failed"),
            ne(mediaImageJob.purpose, "image-batch"),
          ),
        )
        .returning({ id: mediaImageJob.id });
      if (!updated) {
        throw new TRPCError({ code: "NOT_FOUND", message: "失败任务不存在" });
      }
      scheduleMediaImageJob(updated.id);
      return { ok: true };
    }),

  cancel: protectedProcedure
    .input(mediaImageIdSchema)
    .mutation(async ({ ctx, input }) => {
      const job = await ctx.db.query.mediaImageJob.findFirst({
        where: and(
          eq(mediaImageJob.id, input.id),
          eq(mediaImageJob.createdBy, ctx.session.user.id),
          ne(mediaImageJob.purpose, "image-batch"),
        ),
      });
      if (!job) {
        throw new TRPCError({ code: "NOT_FOUND", message: "图片任务不存在" });
      }
      if (!["queued", "running"].includes(job.status)) {
        throw new TRPCError({ code: "CONFLICT", message: "任务当前不可取消" });
      }
      await cancelMediaImageJob(job.id);
      return { ok: true };
    }),

  deleteAsset: protectedProcedure
    .input(mediaImageIdSchema)
    .mutation(async ({ ctx, input }) => {
      const [asset] = await ctx.db
        .update(mediaImageAsset)
        .set({ deletedAt: new Date() })
        .where(
          and(
            eq(mediaImageAsset.id, input.id),
            eq(mediaImageAsset.ownerUserId, ctx.session.user.id),
            isNull(mediaImageAsset.deletedAt),
          ),
        )
        .returning({ id: mediaImageAsset.id });
      if (!asset) {
        throw new TRPCError({ code: "NOT_FOUND", message: "图片素材不存在" });
      }
      return { ok: true };
    }),
} satisfies TRPCRouterRecord;
