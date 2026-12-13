import { createFileRoute } from "@tanstack/react-router";

import { mediaPrevisIdempotencyKeySchema } from "@acme/validators";

import {
  agentJson,
  createAgentApiCaller,
  handleAgentApiError,
} from "~/lib/agent-api";

export async function handleAwThreeVideoRetry(request: Request, id: string) {
  try {
    const { caller } = await createAgentApiCaller(request);
    const idempotencyKey = mediaPrevisIdempotencyKeySchema.parse(
      request.headers.get("Idempotency-Key"),
    );
    return agentJson(
      await caller.mediaHub.previs.retryAwThreeVideo({ id, idempotencyKey }),
      202,
    );
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export const Route = createFileRoute(
  "/api/v1/aw-three-video-exports/$exportId/retry",
)({
  server: {
    handlers: {
      POST: ({ request, params }) =>
        handleAwThreeVideoRetry(request, params.exportId),
    },
  },
});
