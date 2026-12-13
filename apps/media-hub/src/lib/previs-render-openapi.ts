export const previsRenderOpenApiSchemas = {
  PrevisImportImages: {
    type: "object",
    additionalProperties: false,
    required: ["artifact_ids"],
    properties: {
      artifact_ids: {
        type: "array",
        minItems: 1,
        maxItems: 64,
        items: { type: "string", format: "uuid" },
      },
    },
    description:
      "Owned successful PNGs in this batch. Repeated imports reuse the same image asset ID, restoring a hidden asset if necessary; never create an AI image job.",
  },
  AwThreeCreateVideoExport: {
    type: "object",
    additionalProperties: false,
    required: ["scene", "camera_id"],
    properties: {
      scene: {
        type: "object",
        description: "AW Three SceneConfig exported by the workbench",
      },
      camera_id: { type: "string" },
      start_seconds: { type: "number", minimum: 0, maximum: 3600, default: 0 },
      width: {
        type: "integer",
        minimum: 64,
        maximum: 1344,
        multipleOf: 2,
        default: 1344,
      },
      height: {
        type: "integer",
        minimum: 64,
        maximum: 1344,
        multipleOf: 2,
        default: 768,
      },
    },
  },
};
export function previsRenderOpenApiPaths(
  errors: Record<string, { description: string }>,
) {
  const param = (name: string) => ({
    name,
    in: "path",
    required: true,
    schema: { type: "string", format: "uuid" },
  });
  const paging = [
    {
      name: "page",
      in: "query",
      schema: { type: "integer", minimum: 1, default: 1 },
    },
    {
      name: "page_size",
      in: "query",
      schema: { type: "integer", minimum: 1, maximum: 100, default: 30 },
    },
  ];
  const security = [{ bearerAuth: [] }];
  const idempotencyKey = {
    name: "Idempotency-Key",
    in: "header",
    required: true,
    schema: { type: "string", maxLength: 128 },
  };
  const body = (name: string) => ({
    required: true,
    content: {
      "application/json": { schema: { $ref: `#/components/schemas/${name}` } },
    },
  });
  const base = (
    operationId: string,
    summary: string,
    parameters: unknown[],
    response: string,
    status = "200",
  ) => ({
    operationId,
    summary,
    tags: ["previs"],
    security,
    parameters,
    responses: {
      [status]: { description: response },
      ...errors,
      "412": {
        description:
          "Precondition failed, unsupported reference or feature disabled",
      },
      "429": { description: "Item or storage quota exceeded" },
    },
  });
  return {
    "/api/v1/aw-three-video-exports": {
      get: base(
        "listAwThreeVideoExports",
        "List the signed-in owner's motion reference exports",
        [
          paging[0],
          {
            name: "page_size",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
          {
            name: "status",
            in: "query",
            schema: {
              type: "string",
              enum: ["queued", "running", "succeeded", "failed", "canceled"],
            },
          },
        ],
        "{items, page, pageSize, hasMore}",
      ),
      post: {
        ...base(
          "createAwThreeVideoExport",
          "Queue a 124-frame AW Three H3 motion reference",
          [idempotencyKey],
          "Owner-scoped export and progress",
          "202",
        ),
        requestBody: body("AwThreeCreateVideoExport"),
      },
    },
    "/api/v1/aw-three-video-exports/{exportId}": {
      get: base(
        "getAwThreeVideoExport",
        "Read export progress and the owned H3 reference artifact",
        [param("exportId")],
        "Export status; artifact.id is available after verification",
      ),
      delete: base(
        "cancelAwThreeVideoExport",
        "Request cancellation of an unfinished export",
        [param("exportId")],
        "Export state or cancellation request",
        "202",
      ),
    },
    "/api/v1/aw-three-video-exports/{exportId}/retry": {
      post: base(
        "retryAwThreeVideoExport",
        "Queue a new attempt using the failed or canceled export's pinned scene",
        [param("exportId"), idempotencyKey],
        "New export; the original remains addressable",
        "202",
      ),
    },
    "/api/v1/previs/{sceneId}/renders": {
      get: {
        ...base(
          "listPrevisRenders",
          "List a scene's historical render batches",
          [param("sceneId"), ...paging],
          "{items, total, page, pageSize}; each batch contains status, counts, total and completed.",
        ),
      },
    },
    "/api/v1/previs-renders/{renderId}": {
      get: base(
        "getPrevisRender",
        "Read batch status and counts",
        [param("renderId")],
        "Batch status: queued|running|succeeded|partial|failed|canceled; item counts and completed/total.",
      ),
    },
    "/api/v1/previs-renders/{renderId}/items": {
      get: base(
        "listPrevisRenderItems",
        "Read ordered items, attempt history and successful artifacts",
        [param("renderId"), ...paging],
        "{items, total, page, pageSize}; each item includes fixed spec, current status, all attempts, error and artifact. Artifact includes revisionId, attemptId, SHA-256, media parameters and optional imageAssetId.",
      ),
    },
    "/api/v1/previs-renders/{renderId}/image-assets": {
      post: {
        ...base(
          "importPrevisImages",
          "Idempotently add PNGs to the existing image library",
          [param("renderId")],
          "{assets: [{artifactId, assetId}]}; use asset IDs in the image generation module.",
        ),
        requestBody: body("PrevisImportImages"),
      },
    },
    "/api/v1/previs-artifacts/{artifactId}/download": {
      get: base(
        "downloadPrevisArtifact",
        "Download an owned PNG or MP4",
        [
          param("artifactId"),
          {
            name: "inline",
            in: "query",
            schema: { type: "string", enum: ["1"] },
          },
          { name: "Range", in: "header", schema: { type: "string" } },
        ],
        "Binary image/png or video/mp4. Private caching; supports single byte ranges (206).",
      ),
    },
  };
}
