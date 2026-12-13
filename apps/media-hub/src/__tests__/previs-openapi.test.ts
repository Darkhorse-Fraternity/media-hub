import { describe, expect, it } from "vitest";

import { previsOpenApiPaths } from "../lib/previs-openapi";
import { previsRenderOpenApiPaths } from "../lib/previs-render-openapi";

describe("white-model reference API", () => {
  it("publishes history and AW Three exports without Crucible authoring or rendering", () => {
    const scenes = previsOpenApiPaths({});
    expect(Object.keys(scenes["/api/v1/previs"])).toEqual(["get"]);
    expect(Object.keys(scenes["/api/v1/previs/{sceneId}"])).toEqual(["get"]);
    expect(Object.keys(scenes["/api/v1/previs/{sceneId}/revisions"])).toEqual([
      "get",
    ]);
    expect(scenes).not.toHaveProperty("/api/v1/previs/{sceneId}/fork");
    const paths = previsRenderOpenApiPaths({});
    expect(Object.keys(paths["/api/v1/previs/{sceneId}/renders"])).toEqual([
      "get",
    ]);
    expect(paths).not.toHaveProperty("/api/v1/previs-renders/{renderId}/retry");
    expect(
      paths["/api/v1/previs-artifacts/{artifactId}/download"].get,
    ).toBeDefined();
    expect(
      paths["/api/v1/aw-three-video-exports"].post.responses,
    ).toHaveProperty("202");
  });
});
