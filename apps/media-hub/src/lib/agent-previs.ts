import { z } from "zod/v4";

import {
  agentJson,
  createAgentApiCaller,
  handleAgentApiError,
} from "./agent-api";

export function handleRetiredPrevisWrite() {
  return agentJson(
    {
      error: {
        code: "GONE",
        message: "旧白模制作入口已下线。请使用 AW Three 创建场景并导入参考。",
      },
    },
    410,
  );
}

export async function handlePrevisGroups(request: Request): Promise<Response> {
  try {
    const { caller } = await createAgentApiCaller(request);
    return agentJson(await caller.mediaHub.previs.groups());
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handlePrevisList(request: Request): Promise<Response> {
  try {
    const { caller } = await createAgentApiCaller(request);
    const params = new URL(request.url).searchParams;
    return agentJson(
      await caller.mediaHub.previs.list({
        page: Number(params.get("page") ?? "1"),
        pageSize: Number(params.get("page_size") ?? "30"),
        search: params.get("search") ?? "",
        status: z
          .enum(["active", "archived", "all"])
          .parse(params.get("status") ?? "active"),
        groupId:
          params.get("group_id") === "ungrouped"
            ? null
            : z
                .string()
                .uuid()
                .optional()
                .parse(params.get("group_id") ?? undefined),
      }),
    );
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handlePrevisGet(
  request: Request,
  sceneId: string,
): Promise<Response> {
  try {
    const { caller } = await createAgentApiCaller(request);
    return agentJson(await caller.mediaHub.previs.get({ id: sceneId }));
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handlePrevisRevisionList(
  request: Request,
  sceneId: string,
): Promise<Response> {
  try {
    const { caller } = await createAgentApiCaller(request);
    const params = new URL(request.url).searchParams;
    return agentJson(
      await caller.mediaHub.previs.revisions({
        id: sceneId,
        page: Number(params.get("page") ?? "1"),
        pageSize: Number(params.get("page_size") ?? "30"),
      }),
    );
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handlePrevisRevisionGet(
  request: Request,
  revisionId: string,
): Promise<Response> {
  try {
    const { caller } = await createAgentApiCaller(request);
    return agentJson(await caller.mediaHub.previs.revision({ revisionId }));
  } catch (error) {
    return handleAgentApiError(error);
  }
}

export async function handlePrevisRevisionSource(
  request: Request,
  revisionId: string,
): Promise<Response> {
  try {
    const { caller } = await createAgentApiCaller(request);
    const { revision } = await caller.mediaHub.previs.revision({ revisionId });
    const response = agentJson({
      engineVersion: revision.engineVersion,
      schemaVersion: revision.schemaVersion,
      recipe: revision.recipe,
      views: revision.views,
      checksum: revision.checksum,
    });
    response.headers.set(
      "Content-Disposition",
      `attachment; filename="previs-${revision.sceneId}-v${revision.revisionNumber}.json"`,
    );
    return response;
  } catch (error) {
    return handleAgentApiError(error);
  }
}
