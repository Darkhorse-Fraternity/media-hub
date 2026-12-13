---
name: previs-workbench
description: Import AW Three white-model layouts and motion references into Media Hub, and read existing white-model scenes, versions and artifacts.
---

# Media Hub white-model references

Create and edit scenes in AW Three. Open the Media Hub `/previs` workspace, select a railway preset or import AW Three scene JSON, select a camera and sample time, and register the PNG. See [the API workflow](../../../docs/previs-scenes.md). Use the existing Media Hub Bearer token without printing it.

- For stills, send `POST /api/v1/image-assets/aw-three`, then use its `image_asset_id` as `previs_asset_id` in an image batch. For video composition, review the finished photorealistic still and use it as the director shot's first frame.
- For a motion reference, submit `POST /api/v1/aw-three-video-exports` with an idempotency key. Poll until the verified MP4 has an artifact ID. When the user requests matching motion, use that ID as `reference_artifact_id` in the director or Agent API. AV generation stays in the [video workflow](../media-hub-video/SKILL.md).
- Existing scene lists, versions, sources, render batches and artifact downloads remain available through the read endpoints. Use the original ID to reuse an existing PNG or MP4.
