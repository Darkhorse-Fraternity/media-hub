import { createFileRoute } from "@tanstack/react-router";

import { handleRetiredPrevisWrite } from "~/lib/agent-previs";
import { handlePrevisRenderList } from "~/lib/agent-previs-render";

export const Route = createFileRoute("/api/v1/previs/$sceneId/renders")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        handlePrevisRenderList(request, params.sceneId),
      POST: handleRetiredPrevisWrite,
    },
  },
});
