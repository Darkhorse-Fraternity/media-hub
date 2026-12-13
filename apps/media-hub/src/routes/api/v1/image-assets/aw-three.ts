import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { mediaAwThreeCaptureSchema } from "@acme/validators";

import {
  agentJson,
  createAgentApiCaller,
  handleAgentApiError,
  readAgentJson,
} from "~/lib/agent-api";

const captureBody = z.strictObject({
  scene: z.unknown(),
  camera_id: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
  time_seconds: z.number().optional(),
});

export async function handleCapture(request: Request) {
  try {
    const { caller } = await createAgentApiCaller(request);
    const body = captureBody.parse(await readAgentJson(request));
    const input = mediaAwThreeCaptureSchema.parse({
      scene: body.scene,
      cameraId: body.camera_id,
      width: body.width,
      height: body.height,
      timeSeconds: body.time_seconds,
    });
    const { asset, source } = await caller.mediaHub.image.captureAwThree(input);
    return agentJson(
      {
        image_asset_id: asset.id,
        checksum: asset.checksum,
        source,
      },
      201,
    );
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handleSources(request: Request) {
  try {
    const { caller } = await createAgentApiCaller(request);
    const id = z
      .uuid()
      .parse(new URL(request.url).searchParams.get("asset_id"));
    return agentJson(await caller.mediaHub.image.awThreeSources({ id }));
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export const Route = createFileRoute("/api/v1/image-assets/aw-three")({
  server: {
    handlers: {
      GET: ({ request }) => handleSources(request),
      POST: ({ request }) => handleCapture(request),
    },
  },
});
