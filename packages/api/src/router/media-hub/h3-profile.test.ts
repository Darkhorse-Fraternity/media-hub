import { describe, expect, it, vi } from "vitest";

import { createMediaGenerationSchema } from "@acme/validators";

import { getMediaGenerationProviderHealth } from "./generation";
import {
  DEFAULT_H3_EDIT_PROFILE,
  FASTH3_OMNI_REFERENCE_PROFILE,
} from "./h3-generation-config";
import { requireH3Profile, requireH3ReferenceProfile } from "./h3-profile";
import { h3ReferenceAudioCapabilityIssue } from "./h3-reference-audio";

vi.mock("./generation", () => ({ getMediaGenerationProviderHealth: vi.fn() }));

describe("H3 generation input capabilities", () => {
  it("rejects dialogue that cannot fit in its segment", () => {
    const parsed = createMediaGenerationSchema.safeParse({
      prompt: "A child talks.",
      durationSeconds: 5,
      dialogues: [
        {
          segment: 1,
          speakerId: "S1",
          language: "zh",
          text: "这是一段明显无法在五秒之内自然说完的很长很长的中文逐字对白。",
        },
      ],
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toContain("超过可用的 5 秒");
  });

  it("reports that bundled profiles cannot bind standalone reference audio", () => {
    expect(
      h3ReferenceAudioCapabilityIssue("platform-h3-i2v-inline-v1", 1, 0),
    ).toContain("不支持独立参考音频");
    expect(
      h3ReferenceAudioCapabilityIssue("future-audio-profile", 1, 2),
    ).toBeNull();
  });

  it("defaults to ready FastH3 for video references and honors an explicit Ref2VA selection", async () => {
    const ref2va = {
      id: DEFAULT_H3_EDIT_PROFILE,
      kind: "edit" as const,
      adapter: null,
      workflowVersion: null,
      modelVersion: null,
      maxReferenceImages: 4,
      maxReferenceAudios: 0,
      supportsReferenceVideo: true,
      supportsNativeAVContinuation: false,
      minimumSteps: 20,
    };
    const fast = {
      ...ref2va,
      id: FASTH3_OMNI_REFERENCE_PROFILE,
      kind: "reference" as const,
      minimumSteps: 8,
    };
    const health = {
      status: "healthy" as const,
      latencyMs: null,
      checkedAt: "",
      message: "",
      providerVersion: null,
      profiles: [ref2va, fast],
    };
    vi.mocked(getMediaGenerationProviderHealth).mockResolvedValue(health);
    await expect(
      requireH3ReferenceProfile(undefined, ref2va.id),
    ).resolves.toEqual(fast);
    await expect(
      requireH3ReferenceProfile(ref2va.id, ref2va.id),
    ).resolves.toEqual(ref2va);
    await expect(requireH3Profile(fast.id, "edit")).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    await expect(requireH3Profile(fast.id, "generate")).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    vi.mocked(getMediaGenerationProviderHealth).mockResolvedValue({
      ...health,
      profiles: [ref2va],
    });
    await expect(
      requireH3ReferenceProfile(undefined, ref2va.id),
    ).resolves.toEqual(ref2va);
    await expect(
      requireH3ReferenceProfile(fast.id, ref2va.id),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
});
