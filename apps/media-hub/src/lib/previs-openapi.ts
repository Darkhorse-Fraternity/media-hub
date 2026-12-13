const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const uuid = { type: "string", format: "uuid" };

export const previsOpenApiSchemas = {
  PrevisDocument: {
    type: "object",
    required: ["scene", "revision"],
    properties: {
      scene: {
        type: "object",
        description:
          "id, title, description, groupId, thumbnailArtifactId, thumbnailRevisionId, thumbnailMode (auto/manual), ownerUserId, version, revisionCount, headRevisionId, forkedFromRevisionId, archivedAt, createdAt, updatedAt. Thumbnails use authenticated artifact downloads.",
      },
      revision: {
        type: "object",
        description:
          "Immutable id, sceneId, parentRevisionId, revisionNumber, recipe, views, checksum, engineVersion, schemaVersion, message, createdBy, createdAt. On a branch response this may differ from scene.headRevisionId.",
      },
    },
  },
};

type ErrorResponses = Record<string, { description: string }>;

export function previsOpenApiPaths(errors: ErrorResponses) {
  const security = [{ bearerAuth: [] }];
  const path = (name: string) => ({
    name,
    in: "path",
    required: true,
    schema: uuid,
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
  const documentResponse = {
    description: "Scene and immutable revision",
    content: { "application/json": { schema: ref("PrevisDocument") } },
  };
  return {
    "/api/v1/previs-groups": {
      get: {
        tags: ["previs"],
        security,
        summary:
          "List owned scene groups with sceneCount (including archived scenes)",
        responses: {
          "200": {
            description:
              "{items: [{id, name, version, sceneCount, createdAt, updatedAt}]}",
          },
          ...errors,
        },
      },
    },
    "/api/v1/previs": {
      get: {
        tags: ["previs"],
        security,
        summary: "List owned historical white-model scenes",
        parameters: [
          ...paging,
          {
            name: "search",
            in: "query",
            schema: { type: "string", maxLength: 200 },
          },
          {
            name: "group_id",
            in: "query",
            schema: { type: "string" },
            description:
              "Owned group UUID, or ungrouped; omit to include all groups.",
          },
          {
            name: "status",
            in: "query",
            schema: {
              type: "string",
              enum: ["active", "archived", "all"],
              default: "active",
            },
          },
        ],
        responses: {
          "200": {
            description:
              "{items, total, page, pageSize}; only the current owner's scene metadata.",
          },
          ...errors,
        },
      },
    },
    "/api/v1/previs/{sceneId}": {
      get: {
        tags: ["previs"],
        security,
        summary: "Read a scene and its selected revision",
        parameters: [path("sceneId")],
        responses: { "200": documentResponse, ...errors },
      },
    },
    "/api/v1/previs/{sceneId}/revisions": {
      get: {
        tags: ["previs"],
        security,
        summary: "List immutable revision metadata, newest first",
        parameters: [path("sceneId"), ...paging],
        responses: {
          "200": {
            description:
              "{items, total, headRevisionId, page, pageSize}; recipes omitted from list items.",
          },
          ...errors,
        },
      },
    },
    "/api/v1/previs-revisions/{revisionId}": {
      get: {
        tags: ["previs"],
        security,
        summary: "Read a specific immutable revision",
        parameters: [path("revisionId")],
        responses: { "200": documentResponse, ...errors },
      },
    },
    "/api/v1/previs-revisions/{revisionId}/source": {
      get: {
        tags: ["previs"],
        security,
        summary: "Download a versioned JSON scene document",
        parameters: [path("revisionId")],
        responses: {
          "200": {
            description:
              "JSON attachment containing recipe, views, pinned engineVersion, schemaVersion and checksum. The checksum covers canonical {recipe, views, engineVersion, schemaVersion}.",
          },
          ...errors,
        },
      },
    },
  };
}
