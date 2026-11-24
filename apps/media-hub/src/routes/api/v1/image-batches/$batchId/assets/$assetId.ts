import { createFileRoute } from "@tanstack/react-router";

import { handleImageBatchDownload } from "~/lib/agent-image-batch";

export const Route = createFileRoute(
  "/api/v1/image-batches/$batchId/assets/$assetId",
)({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        handleImageBatchDownload(request, params.batchId, params.assetId),
    },
  },
});
