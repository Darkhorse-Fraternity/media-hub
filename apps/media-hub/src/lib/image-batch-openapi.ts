import { z } from "zod/v4";

import {
  createMediaImageBatchSchema,
  mediaImageBatchVariationSchema,
} from "@acme/validators";

const uuid = { type: "string", format: "uuid" };
const timestamp = { type: ["string", "null"], format: "date-time" };
const nullableString = { type: ["string", "null"] };
const jobStates = ["queued", "running", "succeeded", "failed", "canceled"];
const batchResponse = {
  description: "Batch manifest and current per-image results",
  content: {
    "application/json": { schema: { $ref: "#/components/schemas/ImageBatch" } },
  },
};

export const imageBatchOpenApiSchemas = {
  ImageBatchVariation: z.toJSONSchema(mediaImageBatchVariationSchema, {
    io: "input",
  }),
  CreateImageBatch: z.toJSONSchema(createMediaImageBatchSchema, {
    io: "input",
  }),
  ImageBatch: {
    type: "object",
    required: [
      "id",
      "status",
      "counts",
      "createdAt",
      "releaseRequestedAt",
      "releasedAt",
      "items",
    ],
    properties: {
      id: uuid,
      status: { enum: ["queued", "running", "succeeded", "partial", "failed"] },
      counts: {
        type: "object",
        required: jobStates,
        properties: Object.fromEntries(
          jobStates.map((status) => [status, { type: "integer", minimum: 0 }]),
        ),
      },
      createdAt: { type: "string", format: "date-time" },
      releaseRequestedAt: timestamp,
      releasedAt: timestamp,
      items: {
        type: "array",
        items: {
          type: "object",
          required: [
            "itemId",
            "jobId",
            "status",
            "seed",
            "profile",
            "whiteModel",
            "modelVersion",
            "workflowVersion",
            "error",
            "image",
          ],
          properties: {
            itemId: { type: "string" },
            jobId: uuid,
            status: { enum: jobStates },
            seed: { type: "integer" },
            profile: { type: "string" },
            modelVersion: nullableString,
            workflowVersion: nullableString,
            error: nullableString,
            variation: { $ref: "#/components/schemas/ImageBatchVariation" },
            whiteModel: {
              oneOf: [
                {
                  type: "object",
                  required: [
                    "source",
                    "sceneId",
                    "revisionId",
                    "artifactId",
                    "viewId",
                    "frame",
                    "checksum",
                  ],
                  properties: {
                    source: { const: "previs" },
                    sceneId: uuid,
                    revisionId: uuid,
                    artifactId: uuid,
                    viewId: nullableString,
                    frame: { type: ["integer", "null"] },
                    checksum: { type: "string" },
                  },
                },
                {
                  type: "object",
                  required: ["source", "assetId", "checksum"],
                  properties: {
                    source: { const: "asset" },
                    assetId: uuid,
                    checksum: { type: "string" },
                  },
                },
              ],
            },
            image: {
              type: ["object", "null"],
              required: [
                "id",
                "checksum",
                "contentType",
                "width",
                "height",
                "sizeBytes",
                "downloadUrl",
              ],
              properties: {
                id: uuid,
                checksum: { type: "string" },
                contentType: { type: "string" },
                width: { type: "integer" },
                height: { type: "integer" },
                sizeBytes: { type: "integer" },
                downloadUrl: nullableString,
              },
            },
          },
        },
      },
    },
  },
};

export function imageBatchOpenApiPaths(
  errorResponses: Record<string, { description: string }>,
) {
  const batchId = { name: "batchId", in: "path", required: true, schema: uuid };
  return {
    "/api/v1/image-batches": {
      post: {
        operationId: "createImageBatch",
        summary:
          "Queue independent images from pinned white-model renders or existing PNG assets",
        description:
          "Supply one prompt and numeric seed per item. A replay with the same Idempotency-Key and request returns the existing batch; a different request is rejected with 409.",
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: true,
            schema: { type: "string", minLength: 1, maxLength: 128 },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateImageBatch" },
            },
          },
        },
        responses: { "202": batchResponse, ...errorResponses },
      },
    },
    "/api/v1/image-batches/{batchId}": {
      parameters: [batchId],
      get: {
        operationId: "getImageBatch",
        summary:
          "Read the manifest, progress, provenance and successful image links",
        responses: { "200": batchResponse, ...errorResponses },
      },
      delete: {
        operationId: "releaseImageBatch",
        summary:
          "Release the result files of a terminal batch after the caller has stored them",
        description:
          "Keeps the manifest, closes downloads and deletes only this batch's generated files. Safe to retry, including after an interrupted cleanup.",
        responses: {
          "204": { description: "Result files released" },
          ...errorResponses,
        },
      },
    },
    "/api/v1/image-batches/{batchId}/assets/{assetId}": {
      parameters: [
        batchId,
        { name: "assetId", in: "path", required: true, schema: uuid },
      ],
      get: {
        operationId: "downloadImageBatchAsset",
        summary:
          "Stream one generated image with the batch owner's Bearer token",
        responses: {
          "200": {
            description: "Generated image bytes",
            content: Object.fromEntries(
              ["image/png", "image/jpeg", "image/webp"].map((type) => [
                type,
                { schema: { type: "string", format: "binary" } },
              ]),
            ),
          },
          ...errorResponses,
        },
      },
    },
  };
}
