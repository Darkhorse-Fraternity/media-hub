import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import {
  listMediaAwThreeVideoExportsSchema,
  mediaAwThreeVideoInputSchema,
  mediaPrevisIdempotencyKeySchema,
} from "@acme/validators";

import {
  agentJson,
  createAgentApiCaller,
  handleAgentApiError,
  readAgentJson,
} from "~/lib/agent-api";

const exportBody = z.strictObject({
  scene: z.unknown(),
  camera_id: z.string(),
  start_seconds: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
});

export async function handleAwThreeVideoCreate(request: Request) {
  try {
    const { caller } = await createAgentApiCaller(request);
    const input = exportBody.parse(await readAgentJson(request));
    const result = await caller.mediaHub.previs.createAwThreeVideo({
      request: mediaAwThreeVideoInputSchema.parse({
        scene: input.scene,
        cameraId: input.camera_id,
        startSeconds: input.start_seconds,
        width: input.width,
        height: input.height,
      }),
      idempotencyKey: mediaPrevisIdempotencyKeySchema.parse(
        request.headers.get("Idempotency-Key"),
      ),
    });
    return agentJson(result, 202);
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handleAwThreeVideoList(request: Request) {
  try {
    const { caller } = await createAgentApiCaller(request);
    const query = new URL(request.url).searchParams;
    const status = listMediaAwThreeVideoExportsSchema.shape.status.parse(
      query.get("status") ?? undefined,
    );
    return agentJson(
      await caller.mediaHub.previs.awThreeVideos({
        page: Number(query.get("page") ?? 1),
        pageSize: Number(query.get("page_size") ?? 20),
        status,
      }),
    );
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export const Route = createFileRoute("/api/v1/aw-three-video-exports")({
  server: {
    handlers: {
      GET: ({ request }) => handleAwThreeVideoList(request),
      POST: ({ request }) => handleAwThreeVideoCreate(request),
    },
  },
});
