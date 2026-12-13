import { createFileRoute } from "@tanstack/react-router";

import { handlePrevisList, handleRetiredPrevisWrite } from "~/lib/agent-previs";

export const Route = createFileRoute("/api/v1/previs")({
  server: {
    handlers: {
      GET: ({ request }) => handlePrevisList(request),
      POST: handleRetiredPrevisWrite,
    },
  },
});
