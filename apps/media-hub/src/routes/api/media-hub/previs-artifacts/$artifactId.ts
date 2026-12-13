import { createFileRoute } from "@tanstack/react-router";

import { findOwnedPrevisDownload } from "@acme/api";
import { db } from "@acme/db/client";

import { auth } from "~/auth/server";
import { previsArtifactResponse } from "~/lib/agent-previs-render";

export const Route = createFileRoute(
  "/api/media-hub/previs-artifacts/$artifactId",
)({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const session = await auth.api.getSession({ headers: request.headers });
        if (!session) return new Response("Unauthorized", { status: 401 });
        const artifact = await findOwnedPrevisDownload(
          db,
          session.user.id,
          params.artifactId,
        );
        if (!artifact) return new Response("Not found", { status: 404 });
        return previsArtifactResponse(
          request,
          artifact,
          new URL(request.url).searchParams.get("download") === "1",
        );
      },
    },
  },
});
