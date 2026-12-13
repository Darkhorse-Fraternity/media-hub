import { TRPCError } from "@trpc/server";

import type { MediaGenerationProviderHealth } from "./generation";
import { getMediaGenerationProviderHealth } from "./generation";
import { FASTH3_OMNI_REFERENCE_PROFILE } from "./h3-generation-config";

export function defaultH3ReferenceProfile(
  profiles: MediaGenerationProviderHealth["profiles"],
  fallback: string,
): string {
  return profiles.some(
    (profile) =>
      profile.id === FASTH3_OMNI_REFERENCE_PROFILE &&
      profile.supportsReferenceVideo,
  )
    ? FASTH3_OMNI_REFERENCE_PROFILE
    : fallback;
}

export async function requireH3ReferenceProfile(
  requested: string | undefined,
  fallback: string,
) {
  const health = await getMediaGenerationProviderHealth(false);
  const profileId =
    requested ?? defaultH3ReferenceProfile(health.profiles, fallback);
  return requireH3Profile(profileId, "reference", health);
}

export async function requireH3Profile(
  profileId: string,
  kind: "generate" | "edit" | "reference",
  currentHealth?: MediaGenerationProviderHealth,
) {
  const health =
    currentHealth ?? (await getMediaGenerationProviderHealth(false));
  if (health.status !== "healthy") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `H3 Provider 当前不可用：${health.message}`,
    });
  }
  const profile = health.profiles.find(
    (candidate) => candidate.id === profileId,
  );
  if (!profile) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `H3 Provider 未启用工作流 ${profileId}`,
    });
  }
  if (
    kind === "reference"
      ? !profile.supportsReferenceVideo
      : profile.kind !== kind
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `H3 工作流 ${profileId} 不支持${kind === "reference" ? "整段视频参考生成（请升级 Provider）" : kind === "edit" ? "视频编辑" : "视频生成"}`,
    });
  }
  return profile;
}
