import { createFileRoute } from "@tanstack/react-router";

import {
  agentJson,
  createAgentApiCaller,
  handleAgentApiError,
} from "~/lib/agent-api";

export async function handleAwThreeVideoStatus(
  request: Request,
  id: string,
  cancel = false,
) {
  try {
    const { caller } = await createAgentApiCaller(request);
    const result = await caller.mediaHub.previs[
      cancel ? "cancelAwThreeVideo" : "awThreeVideo"
    ]({ id });
    return agentJson(result, cancel ? 202 : 200);
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export const Route = createFileRoute(
  "/api/v1/aw-three-video-exports/$exportId",
)({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        handleAwThreeVideoStatus(request, params.exportId),
      DELETE: ({ request, params }) =>
        handleAwThreeVideoStatus(request, params.exportId, true),
    },
  },
});
