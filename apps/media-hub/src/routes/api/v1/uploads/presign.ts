import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { registerWhiteModelPng } from "@acme/api";
import { db } from "@acme/db/client";
import { putMediaHubObject } from "@acme/storage";
import {
  MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES,
  WHITE_MODEL_PNG_MAX_BYTES,
} from "@acme/validators";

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
    if (
      input.content_type !== "video/mp4" &&
      input.size_bytes > WHITE_MODEL_PNG_MAX_BYTES
    ) {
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
      const asset = await registerWhiteModelPng({
        database: db,
        owner: actor.id,
        filename: input.filename,
        content,
      });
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
