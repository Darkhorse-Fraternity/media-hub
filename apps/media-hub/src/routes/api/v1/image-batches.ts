import { createFileRoute } from "@tanstack/react-router";

import { handleImageBatchCreate } from "~/lib/agent-image-batch";

export const Route = createFileRoute("/api/v1/image-batches")({
  server: {
    handlers: { POST: ({ request }) => handleImageBatchCreate(request) },
  },
});
