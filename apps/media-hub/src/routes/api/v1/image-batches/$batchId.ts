import { createFileRoute } from "@tanstack/react-router";

import {
  handleImageBatchGet,
  handleImageBatchRelease,
} from "~/lib/agent-image-batch";

export const Route = createFileRoute("/api/v1/image-batches/$batchId")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        handleImageBatchGet(request, params.batchId),
      DELETE: ({ request, params }) =>
        handleImageBatchRelease(request, params.batchId),
    },
  },
});
