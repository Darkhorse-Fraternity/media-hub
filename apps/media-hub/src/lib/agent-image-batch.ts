import { z } from "zod/v4";

import {
  createImageBatch,
  getImageBatch,
  getImageBatchAsset,
  releaseImageBatch,
} from "@acme/api";
import { db } from "@acme/db/client";
import { getMediaHubObjectResponse } from "@acme/storage";
import {
  createMediaImageBatchSchema,
  mediaPrevisIdempotencyKeySchema,
} from "@acme/validators";

import {
  agentJson,
  createAgentApiCaller,
  handleAgentApiError,
  readAgentJson,
} from "./agent-api";

export async function handleImageBatchCreate(request: Request) {
  try {
    const { actor } = await createAgentApiCaller(request);
    const key = mediaPrevisIdempotencyKeySchema.parse(
      request.headers.get("Idempotency-Key"),
    );
    const input = createMediaImageBatchSchema.parse(
      await readAgentJson(request),
    );
    return agentJson(await createImageBatch(db, actor.id, key, input), 202);
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handleImageBatchGet(request: Request, batchId: string) {
  try {
    const { actor } = await createAgentApiCaller(request);
    return agentJson(
      await getImageBatch(db, actor.id, z.uuid().parse(batchId)),
    );
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handleImageBatchRelease(
  request: Request,
  batchId: string,
) {
  try {
    const { actor } = await createAgentApiCaller(request);
    await releaseImageBatch(db, actor.id, z.uuid().parse(batchId));
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handleImageBatchDownload(
  request: Request,
  batchId: string,
  assetId: string,
) {
  try {
    const { actor } = await createAgentApiCaller(request);
    const asset = await getImageBatchAsset(
      db,
      actor.id,
      z.uuid().parse(batchId),
      z.uuid().parse(assetId),
    );
    const object = await getMediaHubObjectResponse(asset.storageKey);
    return new Response(object.body, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": "attachment",
        "Content-Type": asset.contentType,
        "Content-Length": String(object.contentLength ?? asset.sizeBytes),
      },
    });
  } catch (error) {
    return handleAgentApiError(error);
  }
}
