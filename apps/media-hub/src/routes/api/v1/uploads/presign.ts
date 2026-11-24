import { createHash } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { and, eq, isNull } from "@acme/db";
import { db } from "@acme/db/client";
import { mediaImageAsset } from "@acme/db/schema";
import { deleteMediaHubObject, putMediaHubObject } from "@acme/storage";
import { MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES } from "@acme/validators";

import {
  AgentApiError,
  agentJson,
  createAgentApiCaller,
  handleAgentApiError,
  readAgentJson,
} from "~/lib/agent-api";

const presignBody = z
  .object({
    filename: z.string().trim().min(1).max(255),
    content_type: z.enum([
      "image/jpeg",
      "image/png",
      "image/webp",
      "video/mp4",
    ]),
    size_bytes: z
      .number()
      .int()
      .positive()
      .max(MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES),
    content_base64: z.string().max(66_666_668).optional(),
    register_image_asset: z.boolean().optional(),
  })
  .superRefine((input, ctx) => {
    if (input.content_type !== "video/mp4" && input.size_bytes > 5_000_000) {
      ctx.addIssue({
        code: "custom",
        path: ["size_bytes"],
        message: "Images must not exceed 5 MB",
      });
    }
    if (
      input.register_image_asset &&
      (input.content_type !== "image/png" || !input.content_base64)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["register_image_asset"],
        message: "Registering a reference requires inline PNG content",
      });
    }
  });

async function registerWhiteModelPng(
  owner: string,
  filename: string,
  content: Buffer,
) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (
    content.length < 33 ||
    !content.subarray(0, 8).equals(signature) ||
    content.toString("ascii", 12, 16) !== "IHDR"
  ) {
    throw new AgentApiError(
      400,
      "Registered white-model reference must be a PNG",
    );
  }
  const width = content.readUInt32BE(16),
    height = content.readUInt32BE(20);
  if (width < 1 || height < 1 || width > 4096 || height > 4096) {
    throw new AgentApiError(
      400,
      "PNG width and height must be between 1 and 4096 pixels",
    );
  }
  const checksum = `sha256:${createHash("sha256").update(content).digest("hex")}`;
  const existing = await db.query.mediaImageAsset.findFirst({
    where: and(
      eq(mediaImageAsset.ownerUserId, owner),
      eq(mediaImageAsset.checksum, checksum),
      eq(mediaImageAsset.contentType, "image/png"),
      eq(mediaImageAsset.origin, "upload"),
      isNull(mediaImageAsset.deletedAt),
    ),
  });
  if (existing)
    return { id: existing.id, storageKey: existing.storageKey, checksum };

  const id = crypto.randomUUID();
  const storageKey = `media-hub/image/${owner}/${id}.png`;
  await putMediaHubObject(storageKey, content, "image/png");
  try {
    await db.insert(mediaImageAsset).values({
      id,
      storageKey,
      filename,
      contentType: "image/png",
      width,
      height,
      sizeBytes: content.length,
      checksum,
      origin: "upload",
      ownerUserId: owner,
    });
  } catch (error) {
    await deleteMediaHubObject(storageKey).catch(() => undefined);
    throw error;
  }
  return { id, storageKey, checksum };
}

export async function handlePost(request: Request): Promise<Response> {
  try {
    const { actor, caller } = await createAgentApiCaller(request);
    const input = presignBody.parse(await readAgentJson(request));
    let content: Buffer | undefined;
    if (input.content_base64 !== undefined) {
      content = Buffer.from(input.content_base64, "base64");
      if (content.toString("base64") !== input.content_base64) {
        throw new AgentApiError(
          400,
          "content_base64 must be canonical base64",
          "validation_error",
        );
      }
      if (content.byteLength !== input.size_bytes) {
        throw new AgentApiError(
          400,
          "content_base64 size does not match size_bytes",
          "validation_error",
        );
      }
    }
    if (input.register_image_asset && content) {
      const asset = await registerWhiteModelPng(
        actor.id,
        input.filename,
        content,
      );
      return agentJson(
        {
          storage_key: asset.storageKey,
          upload_url: null,
          uploaded: true,
          content_type: "image/png",
          expires_in: 0,
          image_asset_id: asset.id,
          checksum: asset.checksum,
        },
        201,
      );
    }
    const result = await caller.mediaHub.upload.presign({
      kind: input.content_type === "video/mp4" ? "video" : "cover",
      filename: input.filename,
      contentType: input.content_type,
      sizeBytes: input.size_bytes,
    });
    if (content)
      await putMediaHubObject(result.key, content, result.contentType);
    return agentJson(
      {
        storage_key: result.key,
        upload_url: input.content_base64 ? null : result.url,
        uploaded: Boolean(input.content_base64),
        content_type: result.contentType,
        expires_in: result.expiresIn,
      },
      201,
    );
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export const Route = createFileRoute("/api/v1/uploads/presign")({
  server: { handlers: { POST: ({ request }) => handlePost(request) } },
});
