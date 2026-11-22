from __future__ import annotations

import importlib.util
import base64
from dataclasses import replace
import json
import random
import sys
import threading
import types
import unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch


class _DummyFastAPI:
    def __init__(self, **_: object) -> None:
        pass

    def get(self, *_: object, **__: object):
        return lambda function: function

    def post(self, *_: object, **__: object):
        return lambda function: function


fastapi = types.ModuleType("fastapi")
fastapi.FastAPI = _DummyFastAPI
fastapi.HTTPException = RuntimeError
fastapi.Request = object
sys.modules.setdefault("fastapi", fastapi)

MODULE_PATH = Path(__file__).with_name("generated_media_comfyui_provider.py")
SPEC = importlib.util.spec_from_file_location("media_hub_h3_provider", MODULE_PATH)
assert SPEC and SPEC.loader
provider = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = provider
SPEC.loader.exec_module(provider)


def ref2va_profile():
    return provider.ProviderProfile.from_mapping(
        "platform-h3-ref2va-edit-v1",
        {
            "adapter": provider.COMFYUI_H3_REF2VA_ADAPTER_KIND,
            "models": {
                "transformer": "ref2va.safetensors",
                "text_encoder": "clip.safetensors",
                "video_vae": "video-vae.safetensors",
                "audio_vae": "audio-vae.safetensors",
            },
            "defaults": {
                "width": 960,
                "height": 544,
                "length": 124,
                "fps": 24,
                "steps": 20,
                "cfg": 1,
            },
            "limits": {"max_width": 1344, "max_height": 1344, "max_length": 362},
        },
    )


def official_i2v_profile():
    return provider.ProviderProfile.from_mapping(
        "platform-h3-i2v-official-base-v1",
        {
            "adapter": provider.COMFYUI_H3_OFFICIAL_I2V_ADAPTER_KIND,
            "workflow_version": "comfyui-official-h3-i2v-base-20step-v1",
            "model_version": "minimax-h3-pruned-int8-convrot-nvfp4",
            "models": {
                "transformer": "fl2va.safetensors",
                "text_encoder": "clip.safetensors",
                "video_vae": "video-vae.safetensors",
                "audio_vae": "audio-vae.safetensors",
            },
            "defaults": {
                "width": 960,
                "height": 544,
                "length": 124,
                "fps": 24,
                "steps": 20,
                "cfg": 1,
            },
            "limits": {"max_width": 1344, "max_height": 1344, "max_length": 362},
        },
    )


def hidream_profile():
    return provider.ProviderProfile.from_mapping(
        "platform-hidream-o1-image-v1",
        {
            "adapter": provider.COMFYUI_HIDREAM_O1_IMAGE_ADAPTER_KIND,
            "models": {"checkpoint": "hidream_o1_image_bf16.safetensors"},
            "defaults": {
                "negative_prompt": "text, watermark",
                "width": 1024,
                "height": 1024,
                "length": 5,
                "fps": 1,
                "steps": 20,
                "cfg": 5,
            },
            "limits": {"max_width": 4096, "max_height": 4096, "max_length": 5},
        },
    )


class Ref2VAWorkflowTests(unittest.TestCase):
    def test_av_capability_is_not_advertised_without_the_official_guide_node(self) -> None:
        client = object.__new__(provider.ComfyUiClient)
        def objects(method, path):
            node = path.rsplit("/", 1)[-1]
            return {} if node == "MiniMaxH3AddGuide" else {node: {}}
        client._json = objects
        self.assertFalse(client.healthcheck_h3({})["native_av_continuation"])
        client._json = lambda method, path: {path.rsplit("/", 1)[-1]: {}}
        self.assertTrue(client.healthcheck_h3({})["native_av_continuation"])

    def test_health_exposes_profile_capabilities_for_admin_selection(self) -> None:
        service = object.__new__(provider.ProviderService)
        service.config = types.SimpleNamespace(
            profiles={"platform-h3-ref2va-edit-v1": ref2va_profile()},
            provider_version="test",
        )
        service.comfyui = types.SimpleNamespace(
            healthcheck_h3=lambda profiles: {
                "status": "healthy",
                "profiles": sorted(profiles),
                "backend": "comfyui_h3",
            }
        )
        service.inline_core = None
        service.resource_lifecycle = lambda: {}

        health = service.healthcheck()

        self.assertEqual(
            health["profile_details"],
            [
                {
                    "id": "platform-h3-ref2va-edit-v1",
                    "kind": "edit",
                    "adapter": provider.COMFYUI_H3_REF2VA_ADAPTER_KIND,
                    "workflow_version": provider.COMFYUI_H3_REF2VA_ADAPTER_KIND,
                    "model_version": "platform-managed",
                    "max_reference_images": 4,
                    "max_reference_audios": 0,
                    "supports_reference_video": True,
                    "supports_native_av_continuation": False,
                    "minimum_steps": 20,
                }
            ],
        )

    def test_official_i2v_graph_uses_pinned_core_nodes_and_minimum_steps(self) -> None:
        workflow = provider._build_comfyui_h3_official_i2v_prompt(
            official_i2v_profile(),
            first_frame_ref="job/first.png",
            reference_image_refs=[],
            positive="A calm classroom scene with native Mandarin dialogue.",
            width=960,
            height=544,
            length=124,
            seed=9,
            filename_prefix="test/official-i2v",
            steps=6,
            fps=24,
        )

        self.assertEqual(workflow["30"]["class_type"], "MiniMaxH3ImageToVideo")
        self.assertEqual(workflow["42"]["inputs"]["sampler_name"], "res_multistep")
        self.assertEqual(workflow["41"]["inputs"]["scheduler"], "simple")
        self.assertEqual(workflow["41"]["inputs"]["steps"], 20)
        self.assertEqual(workflow["60"]["inputs"]["audio"], ["51", 0])

    def test_official_i2v_rejects_extra_reference_images(self) -> None:
        with self.assertRaises(provider.ProviderJobError) as raised:
            provider._build_comfyui_h3_official_i2v_prompt(
                official_i2v_profile(),
                first_frame_ref="job/first.png",
                reference_image_refs=["job/subject.png"],
                positive="Keep the subject consistent.",
                width=960,
                height=544,
                length=124,
                seed=10,
                filename_prefix="test/official-i2v-reference",
                steps=20,
                fps=24,
            )
        self.assertEqual(raised.exception.code, "profile_reference_images_unsupported")

    def test_hyperflow_uses_gguf_loader_and_requested_sampling_steps(self) -> None:
        profiles = json.loads(Path(__file__).with_name("hyperflow-profile.json").read_text())
        name, config = next(iter(profiles.items()))
        profile = provider.ProviderProfile.from_mapping(name, config)
        workflow = provider._build_comfyui_h3_official_i2v_prompt(
            profile, first_frame_ref="first.png", reference_image_refs=[],
            positive="A red kite rises in the wind.", width=960, height=544,
            length=124, seed=42, filename_prefix="flash-test", steps=4, fps=24,
        )
        self.assertEqual(profile.configured_models["HyperFlowLoader"], (profile.transformer,))
        self.assertEqual(workflow["10"]["class_type"], "HyperFlowLoader")
        self.assertEqual(workflow["30"]["inputs"]["first_frame"], ["20", 0])
        self.assertEqual(
            workflow["41"], {"class_type": "HyperFlowSigmas", "inputs": {"model": ["10", 0], "steps": 4}},
        )
        self.assertEqual(workflow["42"]["inputs"]["sampler_name"], "euler")
        self.assertEqual(workflow["60"]["inputs"]["audio"], ["51", 0])

    def test_native_continuation_conditions_both_streams_and_anchors_new_scene(self) -> None:
        workflow = provider._build_comfyui_h3_official_i2v_prompt(
            official_i2v_profile(), first_frame_ref="next.png", reference_image_refs=[],
            continuation_video_ref="previous-av.mp4", positive="Next scene, same narrator.",
            width=960, height=544, length=175, seed=9, filename_prefix="test/av",
            steps=20, fps=24,
        )
        self.assertNotIn("first_frame", workflow["30"]["inputs"])
        guide = workflow["31"]["inputs"]
        self.assertEqual(guide["image"], ["23", 0])
        self.assertEqual(guide["audio"], ["23", 1])
        self.assertEqual(guide["audio_vae"], ["14", 0])
        self.assertEqual(workflow["32"]["inputs"]["frame_idx"], 22)
        self.assertEqual(workflow["43"]["inputs"]["conditioning"], ["32", 0])
        self.assertEqual(workflow["60"]["inputs"]["audio"], ["51", 0])

    def test_official_i2v_accepts_prompt_without_source_artifacts(self) -> None:
        profile = official_i2v_profile()
        service = object.__new__(provider.ProviderService)
        service.config = types.SimpleNamespace(
            profiles={profile.name: profile},
            max_outputs=4,
            max_source_bytes=20_000_000,
        )
        generation_spec = {
            "profile": profile.name,
            "parameters": {
                "behavior_prompts": {"main": "A child beside a puddle"},
                "width": 960,
                "height": 544,
                "length": 124,
                "fps": 24,
                "steps": 20,
                "cfg": 1,
            },
        }
        payload = {
                "schema_version": provider.REQUEST_CONTRACT,
                "orchestration_run_id": "official-i2v:run-1",
                "project_id": "media-hub",
                "attempt": 1,
                "deficits": {"main": 1},
                "max_outputs": 1,
                "generation_spec": generation_spec,
                "generation_spec_checksum": provider._checksum(
                    provider._canonical_json(generation_spec)
                ),
                "source_artifacts": [],
            }
        normalized = service._normalize_request(payload)
        self.assertEqual(normalized["source_artifacts"], [])
        context = b"synchronized-context"
        artifact = {"name": "context.mp4", "content_type": "video/mp4",
                    "checksum": provider._checksum(context), "content_base64": base64.b64encode(context).decode(),
                    "role": "continuation_video"}
        payload["source_artifacts"] = [artifact]
        self.assertEqual(service._normalize_request(payload)["source_artifacts"][0]["role"], "continuation_video")
        payload["source_artifacts"] = [artifact, artifact]
        with self.assertRaises(provider.ProviderJobError):
            service._normalize_request(payload)

    def test_profile_does_not_require_fl2va_turbo_lora(self) -> None:
        profile = ref2va_profile()
        self.assertEqual(profile.transformer, "ref2va.safetensors")
        self.assertNotIn("MiniMaxH3TurboLoRA", profile.configured_models)

    def test_workflow_uses_native_ref2va_nodes_and_source_audio(self) -> None:
        workflow = provider._build_comfyui_h3_ref2va_prompt(
            ref2va_profile(),
            source_video_ref="job/source.mp4",
            reference_video_refs=[],
            reference_image_refs=["job/subject.png", "job/style.png"],
            reference_roles=["subject", "style"],
            positive="Replace the cup while keeping the camera motion.",
            width=960,
            height=544,
            length=124,
            seed=7,
            filename_prefix="test/ref2va",
            steps=20,
            fps=24,
            preserve_source_audio=True,
        )
        self.assertEqual(workflow["20"]["class_type"], "LoadVideo")
        self.assertEqual(workflow["30"]["class_type"], "MiniMaxH3ReferenceToVideo")
        self.assertEqual(workflow["42"]["inputs"]["sampler_name"], "res_multistep")
        conditioning = workflow["30"]["inputs"]
        self.assertEqual(conditioning["ref_videos.ref_video_0"], ["21", 0])
        self.assertEqual(conditioning["ref_video_audios.ref_video_audio_0"], ["21", 1])
        self.assertEqual(conditioning["ref_images.ref_image_0"], ["22", 0])
        self.assertEqual(conditioning["ref_images.ref_image_1"], ["23", 0])

    def test_workflow_can_omit_source_audio_conditioning(self) -> None:
        workflow = provider._build_comfyui_h3_ref2va_prompt(
            ref2va_profile(),
            source_video_ref="job/source.mp4",
            reference_video_refs=[],
            reference_image_refs=[],
            reference_roles=[],
            positive="Change the sky.",
            width=960,
            height=544,
            length=56,
            seed=8,
            filename_prefix="test/ref2va-muted",
            steps=20,
            fps=24,
            preserve_source_audio=False,
        )
        conditioning = workflow["30"]["inputs"]
        self.assertNotIn("ref_video_audios.ref_video_audio_0", conditioning)

    def test_reference_generation_conditions_entire_previs_without_edit_identity_or_audio(self) -> None:
        profile = replace(ref2va_profile(), attention_backend="pytorch attention")
        workflow = provider._build_comfyui_h3_ref2va_prompt(
            profile, source_video_ref="", reference_video_refs=["job/previs.mp4"],
            reference_image_refs=["job/look.png"], reference_roles=["subject"],
            positive="summary: [reference generation] Follow <Video 1> and the subject in <Image 1>.",
            width=960, height=544, length=124, seed=42, filename_prefix="test/previs",
            steps=20, fps=24, preserve_source_audio=False, reference_mode="generation",
        )
        conditioning = workflow["30"]["inputs"]
        self.assertEqual(workflow["20"]["inputs"]["file"], "job/previs.mp4")
        self.assertEqual(conditioning["ref_videos.ref_video_0"], ["21", 0])
        self.assertEqual(conditioning["ref_images.ref_image_0"], ["22", 0])
        self.assertNotIn("ref_video_audios.ref_video_audio_0", conditioning)
        self.assertNotIn("source clip to edit", conditioning["prompt"])
        self.assertIn("Replace proxy geometry", conditioning["prompt"])
        self.assertIn("the subject in <Picture 1>", conditioning["prompt"])
        self.assertNotIn("<Image 1>", conditioning["prompt"])
        self.assertEqual(workflow["15"], {
            "class_type": "ModelAttentionBackend",
            "inputs": {"model": ["11", 0], "attention": "pytorch attention"},
        })
        self.assertEqual(workflow["41"]["inputs"]["model"], ["15", 0])
        self.assertEqual(workflow["43"]["inputs"]["model"], ["15", 0])

    def test_reference_generation_request_requires_reference_video_and_rejects_proxy_audio(self) -> None:
        profile = ref2va_profile()
        service = object.__new__(provider.ProviderService)
        service.config = types.SimpleNamespace(profiles={profile.name: profile}, max_outputs=4, max_source_bytes=1_000_000)
        content = b"previs-test-bytes"
        source = {"name": "previs.mp4", "content_type": "video/mp4", "role": "reference_video",
                  "content_base64": base64.b64encode(content).decode(), "checksum": provider._checksum(content)}
        spec = {"profile": profile.name, "parameters": {"reference_mode": "generation", "behavior_prompts": {"main": "Use <Video 1>."}}}
        payload = {"schema_version": provider.REQUEST_CONTRACT, "orchestration_run_id": "previs:1", "project_id": "test",
                   "attempt": 1, "deficits": {"main": 1}, "max_outputs": 1,
                   "generation_spec": spec, "generation_spec_checksum": provider._checksum(provider._canonical_json(spec)), "source_artifacts": [source]}
        normalized = service._normalize_request(payload)
        self.assertEqual(normalized["runtime_parameters"]["reference_mode"], "generation")
        self.assertFalse(normalized["runtime_parameters"]["preserve_source_audio"])
        source["role"] = "source_video"
        with self.assertRaises(provider.ProviderJobError):
            service._normalize_request(payload)
        source["role"] = "reference_video"
        spec["parameters"]["preserve_source_audio"] = True
        payload["generation_spec_checksum"] = provider._checksum(provider._canonical_json(spec))
        with self.assertRaises(provider.ProviderJobError):
            service._normalize_request(payload)

    def test_ninth_reference_image_does_not_overwrite_conditioning_node(self) -> None:
        workflow = provider._build_comfyui_h3_ref2va_prompt(
            ref2va_profile(), source_video_ref="", reference_video_refs=["previs.mp4"],
            reference_image_refs=[f"look-{i}.png" for i in range(9)], reference_roles=["subject"] * 9,
            positive="subject_definitions: Character.\nsummary: [reference generation]\nretention_analysis: Retain motion.\ndetailed_description: Follow <Video 1>.\noverall_soundscape: No dialogue.\nnon_diegetic_music: N/A",
            width=960, height=544, length=124, seed=42, filename_prefix="test/previs-images",
            steps=20, fps=24, preserve_source_audio=False, reference_mode="generation",
        )
        inputs = workflow["30"]["inputs"]
        self.assertNotEqual(inputs["ref_images.ref_image_8"][0], "30")
        self.assertEqual(workflow[inputs["ref_images.ref_image_8"][0]]["class_type"], "LoadImage")
        self.assertTrue(inputs["prompt"].startswith("subject_definitions:"))
        self.assertEqual(inputs["prompt"].count("retention_analysis:"), 1)

    def test_provider_resumes_persisted_comfyui_prompt_after_restart(self) -> None:
        class FakeComfyUi:
            queue_calls = 0

            def prompt_exists(self, _prompt_id):
                return True

            def queue_prompt(self, _prompt, client_id):
                self.queue_calls += 1
                return f"new-{client_id}"

            def wait_for_history(self, prompt_id, **_):
                self.waited_for = prompt_id
                return {"outputs": {}}

            def download_output(self, _history):
                return b"video"

        service = object.__new__(provider.ProviderService)
        service.comfyui = FakeComfyUi()
        service.config = types.SimpleNamespace(
            job_timeout_seconds=60,
            poll_seconds=0.01,
        )
        service._lock = threading.RLock()
        job = {"current_prompt_id": "existing-prompt"}
        service._require_job = lambda _job_id: job
        service._write_job = lambda _job: None
        service._cancel_requested = lambda _job_id: False

        content = service._run_or_resume_comfyui_prompt("job-1", {"node": {}})

        self.assertEqual(content, b"video")
        self.assertEqual(service.comfyui.queue_calls, 0)
        self.assertEqual(service.comfyui.waited_for, "existing-prompt")


class HiDreamImageWorkflowTests(unittest.TestCase):
    def test_active_image_jobs_block_shared_backend_unload(self) -> None:
        profile = hidream_profile()
        service = object.__new__(provider.ProviderService)
        with TemporaryDirectory() as root:
            service.config = types.SimpleNamespace(
                profiles={profile.name: profile}, state_root=Path(root),
            )
            path = Path(root) / "gmjob_image"
            path.mkdir()
            for status in ("queued", "running", "canceling", "succeeded"):
                with self.subTest(status=status):
                    job = {"status": status, "request": {"generation_spec": {"profile": profile.name}}}
                    (path / "job.json").write_text(json.dumps(job))
                    self.assertEqual(service._has_active_h3_jobs_locked(), status != "succeeded")
            self.assertTrue(service._has_h3_profiles())

    def test_turbo_video_can_bind_an_image_first_frame(self) -> None:
        profile = replace(official_i2v_profile(), adapter=provider.COMFYUI_H3_ADAPTER_KIND)
        workflow = provider._build_comfyui_h3_prompt(
            profile, first_frame_ref="job/first.png", reference_image_refs=[],
            reference_roles=[], positive="Move forward along the railway",
            width=1344, height=768, length=194, seed=7,
            filename_prefix="test/turbo-first-frame", steps=6, fps=24,
        )
        self.assertEqual(workflow["20"]["inputs"]["image"], "job/first.png")
        self.assertEqual(workflow["30"]["inputs"]["first_frame"], ["20", 0])

    def test_profile_uses_checkpoint_loader(self) -> None:
        profile = hidream_profile()
        self.assertEqual(
            profile.configured_models,
            {"CheckpointLoaderSimple": ("hidream_o1_image_bf16.safetensors",)},
        )

    def test_text_to_image_matches_verified_smoke_graph(self) -> None:
        workflow = provider._build_comfyui_hidream_o1_image_prompt(
            hidream_profile(),
            reference_image_refs=[],
            positive="A documentary railway photograph",
            negative="text, watermark",
            width=1024,
            height=1024,
            seed=7,
            filename_prefix="test/hidream",
            steps=20,
            cfg=5,
        )
        self.assertEqual(workflow["1"]["class_type"], "CheckpointLoaderSimple")
        self.assertEqual(workflow["6"]["class_type"], "EmptyHiDreamO1LatentImage")
        self.assertEqual(workflow["9"]["inputs"]["positive"], ["2", 0])
        self.assertEqual(workflow["70"]["class_type"], "SaveImage")
        self.assertEqual(workflow["7"]["inputs"]["steps"], 20)
        self.assertEqual(workflow["70"]["inputs"]["images"], ["10", 0])

    def test_reference_edit_attaches_ordered_images(self) -> None:
        workflow = provider._build_comfyui_hidream_o1_image_prompt(
            hidream_profile(),
            reference_image_refs=["job/one.png", "job/two.png"],
            positive="Keep the subject and change the background",
            negative="text",
            width=1024,
            height=1024,
            seed=8,
            filename_prefix="test/hidream-edit",
            steps=20,
            cfg=5,
        )
        self.assertEqual(workflow["21"]["inputs"]["image"], "job/one.png")
        self.assertEqual(workflow["22"]["inputs"]["image"], "job/two.png")
        self.assertEqual(
            workflow["19"]["inputs"],
            {"positive": ["2", 0], "negative": ["3", 0],
             "images.image_1": ["21", 0], "images.image_2": ["22", 0]},
        )
        self.assertEqual(workflow["9"]["inputs"]["positive"], ["19", 0])
        self.assertEqual(workflow["9"]["inputs"]["model"], ["11", 0])
        self.assertEqual(workflow["11"]["inputs"]["attention"], "pytorch attention")

    def test_single_reference_supplies_v3_autogrow_required_input(self) -> None:
        workflow = provider._build_comfyui_hidream_o1_image_prompt(
            hidream_profile(), reference_image_refs=["job/one.png"],
            positive="Remove the train", negative="text", width=1344, height=768,
            seed=8, filename_prefix="test/hidream-edit", steps=20, cfg=5,
        )
        inputs = workflow["19"]["inputs"]
        # V3 expands the required Autogrow image_1 to this API-level path;
        # sending a nested images dict fails validation before GPU execution.
        self.assertEqual(inputs["images.image_1"], ["21", 0])
        self.assertNotIn("images", inputs)
        self.assertNotIn("images.image_2", inputs)

    def test_widescreen_edits_render_at_trained_size_and_save_at_requested_size(self) -> None:
        for width, height in ((1024, 576), (1344, 768), (2560, 1440)):
            with self.subTest(width=width, height=height):
                workflow = provider._build_comfyui_hidream_o1_image_prompt(
                    hidream_profile(), reference_image_refs=["job/ref.png"],
                    positive="Render the cab", negative="watermark", width=width, height=height,
                    seed=8, filename_prefix="test/hidream-edit", steps=20, cfg=5,
                )
                self.assertEqual(workflow["6"]["inputs"], {"width": 2560, "height": 1440, "batch_size": 1})
                self.assertEqual(workflow["7"]["inputs"]["steps"], 40)
                if width == 2560:
                    self.assertNotIn("12", workflow)
                    self.assertEqual(workflow["70"]["inputs"]["images"], ["10", 0])
                else:
                    self.assertEqual(workflow["12"]["inputs"], {
                        "image": ["10", 0], "width": width, "height": height,
                        "upscale_method": "lanczos", "crop": "center",
                    })
                    self.assertEqual(workflow["70"]["inputs"]["images"], ["12", 0])

    def test_request_allows_text_to_image_without_source_artifacts(self) -> None:
        profile = hidream_profile()
        service = object.__new__(provider.ProviderService)
        service.config = types.SimpleNamespace(
            profiles={profile.name: profile},
            max_outputs=4,
            max_source_bytes=20_000_000,
        )
        generation_spec = {
            "profile": profile.name,
            "parameters": {
                "behavior_prompts": {"main": "A quiet studio portrait"},
                "width": 1024,
                "height": 1024,
                "steps": 20,
                "cfg": 5,
            },
        }
        normalized = service._normalize_request(
            {
                "schema_version": provider.REQUEST_CONTRACT,
                "orchestration_run_id": "image-job:run-1",
                "project_id": "media-hub",
                "attempt": 1,
                "deficits": {"main": 1},
                "max_outputs": 1,
                "generation_spec": generation_spec,
                "generation_spec_checksum": provider._checksum(
                    provider._canonical_json(generation_spec)
                ),
                "source_artifacts": [],
            }
        )
        self.assertEqual(normalized["source_artifacts"], [])
        self.assertNotIn("length", normalized["runtime_parameters"])

    def test_request_accepts_owner_supplied_reference_image_contract(self) -> None:
        profile = hidream_profile()
        service = object.__new__(provider.ProviderService)
        service.config = types.SimpleNamespace(
            profiles={profile.name: profile},
            max_outputs=4,
            max_source_bytes=20_000_000,
        )
        generation_spec = {
            "profile": profile.name,
            "parameters": {
                "behavior_prompts": {"main": "Change the background"},
                "width": 1024,
                "height": 1024,
            },
        }
        image = b"small-image-fixture"
        normalized = service._normalize_request(
            {
                "schema_version": provider.REQUEST_CONTRACT,
                "orchestration_run_id": "image-job:run-2",
                "project_id": "media-hub",
                "attempt": 1,
                "deficits": {"main": 1},
                "max_outputs": 1,
                "generation_spec": generation_spec,
                "generation_spec_checksum": provider._checksum(
                    provider._canonical_json(generation_spec)
                ),
                "source_artifacts": [
                    {
                        "name": "reference.png",
                        "content_type": "image/png",
                        "checksum": provider._checksum(image),
                        "role": "reference",
                        "content_base64": base64.b64encode(image).decode(),
                    }
                ],
            }
        )
        self.assertEqual(normalized["source_artifacts"][0]["role"], "reference")


class ImageOutputValidationTests(unittest.TestCase):
    def test_rejects_pervasive_clipped_noise(self) -> None:
        rng = random.Random(518)
        samples = bytearray()
        value = 0
        for _ in range(256 * 144):
            if rng.random() < 0.7:
                value = 255 - value
            samples.append(value)
        with patch.object(provider.subprocess, "run", return_value=types.SimpleNamespace(stdout=samples)):
            with self.assertRaises(provider.ProviderJobError) as error:
                provider._validate_generated_image(b"png")
        self.assertEqual(error.exception.code, "provider_output_image_noise")
        self.assertEqual(error.exception.failure_stage, "output_validation")

    def test_allows_a_bright_window_and_dark_surround(self) -> None:
        samples = bytes([230] * 32 + [5] * 224) * 144
        with patch.object(provider.subprocess, "run", return_value=types.SimpleNamespace(stdout=samples)):
            provider._validate_generated_image(b"png")

    def test_rejects_noise_with_fewer_clipped_pixels(self) -> None:
        samples = bytes(random.Random(40).choices(
            [0, 63, 126, 192, 255], weights=[14, 24, 24, 24, 14], k=256 * 144,
        ))
        with patch.object(provider.subprocess, "run", return_value=types.SimpleNamespace(stdout=samples)):
            with self.assertRaisesRegex(provider.ProviderJobError, "pervasive clipped pixel noise"):
                provider._validate_generated_image(b"png")


class ComfyUiCleanupTests(unittest.TestCase):
    def test_waits_through_a_transient_queue_timeout(self) -> None:
        client = provider.ComfyUiClient("http://comfyui")
        with (
            patch.object(client, "_request", side_effect=[
                b"",
                provider.ProviderJobError("comfyui_unavailable", "request timed out"),
                b'{"queue_running":[["prompt"]],"queue_pending":[]}',
                b'{"queue_running":[],"queue_pending":[]}',
            ]) as request,
            patch.object(provider.time, "sleep"),
        ):
            client.free_memory()
        self.assertEqual([call.args for call in request.call_args_list], [
            ("POST", "/free"), ("GET", "/queue"), ("GET", "/queue"), ("GET", "/queue"),
        ])
        self.assertTrue(all(call.kwargs["timeout"] <= 8 for call in request.call_args_list[1:]))


class ComfyUiStepTimeoutTests(unittest.TestCase):
    def test_hard_render_deadline_stops_the_prompt_even_if_history_is_ready(self) -> None:
        client = provider.ComfyUiClient("http://comfyui")
        with (
            patch.object(provider.time, "monotonic", return_value=1200),
            patch.object(client, "_json") as history,
            patch.object(client, "interrupt_prompt") as interrupt,
        ):
            with self.assertRaises(provider.ProviderJobError) as error:
                client.wait_for_history(
                    "prompt", timeout=3600, poll_seconds=2, canceled=lambda: False,
                    render_deadline=1200,
                )
        self.assertEqual(error.exception.code, "comfyui_render_timeout")
        self.assertEqual(error.exception.failure_stage, "provider_execution")
        interrupt.assert_called_once_with("prompt")
        history.assert_not_called()

    def test_render_budget_limits_history_request_time(self) -> None:
        clock = [1199.0]
        client = provider.ComfyUiClient("http://comfyui")

        def history(*_args, **kwargs):
            self.assertEqual(kwargs["timeout"], 1)
            clock[0] += kwargs["timeout"]
            raise provider.ProviderJobError("comfyui_unavailable", "request timed out")

        with (
            patch.object(provider.time, "monotonic", side_effect=lambda: clock[0]),
            patch.object(client, "_json", side_effect=history),
            patch.object(client, "interrupt_prompt") as interrupt,
        ):
            with self.assertRaises(provider.ProviderJobError) as error:
                client.wait_for_history(
                    "prompt", timeout=3600, poll_seconds=2, canceled=lambda: False,
                    render_deadline=1200,
                )
        self.assertEqual(error.exception.code, "comfyui_render_timeout")
        interrupt.assert_called_once_with("prompt")

    def test_only_fresh_progress_on_this_prompt_extends_the_step(self) -> None:
        clock = [0.0]
        graph = {
            "44": {"class_type": "SamplerCustomAdvanced"},
            "50": {"class_type": "VAEDecode"},
        }
        with patch.object(provider.time, "monotonic", lambda: clock[0]):
            progress = provider.ComfyUiStepProgress("job", "prompt", graph, 20, 600)
            progress.observe(json.dumps({
                "type": "executing", "data": {"node": "44", "prompt_id": "prompt"},
            }))
            self.assertIn("去噪第 1/20 步", progress.timeout_error().safe_message)
            clock[0] = 260
            step = {"node": "44", "value": 1, "max": 20, "prompt_id": "prompt"}
            progress.observe(json.dumps({"type": "progress", "data": step}))
            self.assertEqual(progress.deadline, 860)
            self.assertIn("去噪第 2/20 步", progress.timeout_error().safe_message)
            clock[0] = 800
            progress.observe(json.dumps({"type": "progress", "data": step}))
            progress.observe(json.dumps({
                "type": "progress", "data": dict(step, prompt_id="other", value=2),
            }))
            progress.observe(json.dumps({"type": "executing", "data": {"node": "44"}}))
            self.assertEqual(progress.deadline, 860)
            progress.observe(json.dumps({
                "type": "executing", "data": {"node": "50", "prompt_id": "prompt"},
            }))
            self.assertEqual(progress.deadline, 1400)
            self.assertIn("VAEDecode", progress.timeout_error().safe_message)

    def test_stalled_step_fails_and_interrupts_only_its_prompt(self) -> None:
        clock = [0.0]
        requests = []

        class Socket:
            def recv(self, *, timeout):
                if clock[0] == 0:
                    clock[0] = 1
                    return json.dumps({
                        "type": "progress",
                        "data": {"node": "44", "prompt_id": "prompt", "value": 1, "max": 20},
                    })
                clock[0] += timeout
                raise TimeoutError

            def close(self):
                pass

        ws_exceptions = types.ModuleType("websockets.exceptions")
        ws_exceptions.WebSocketException = type("WebSocketException", (Exception,), {})
        ws_sync = types.ModuleType("websockets.sync.client")
        ws_sync.connect = lambda *_args, **_kwargs: Socket()
        client = provider.ComfyUiClient("http://comfyui")

        def request(method, path, *, body=None, **_):
            requests.append((method, path, json.loads(body) if body else None))
            return b"{}" if method == "GET" else b""

        client._request = request
        with (
            patch.dict(sys.modules, {
                "websockets.exceptions": ws_exceptions,
                "websockets.sync.client": ws_sync,
            }),
            patch.object(provider.time, "monotonic", lambda: clock[0]),
        ):
            progress = provider.ComfyUiStepProgress(
                "job", "prompt", {"44": {"class_type": "SamplerCustomAdvanced"}}, 20, 4,
            )
            with self.assertRaises(provider.ProviderJobError) as raised:
                client.wait_for_history(
                    "prompt", timeout=100, poll_seconds=2, canceled=lambda: False,
                    progress=progress,
                )
        self.assertEqual(clock[0], 5)
        self.assertEqual(raised.exception.code, "comfyui_step_timeout")
        self.assertEqual(raised.exception.failure_stage, "provider_execution")
        self.assertIn("去噪第 2/20 步", raised.exception.safe_message)
        self.assertEqual([request for request in requests if request[0] == "POST"], [
            ("POST", "/queue", {"delete": ["prompt"]}),
            ("POST", "/interrupt", {"prompt_id": "prompt"}),
        ])


class ProviderQueueTests(unittest.TestCase):
    def test_recovery_resumes_the_running_segment_then_preserves_submission_order(self) -> None:
        submitted = []
        executor = types.SimpleNamespace(submit=lambda _run, job_id: submitted.append(job_id))
        with TemporaryDirectory() as root:
            later, earlier, active = ["gmjob_" + char * 32 for char in "abf"]
            for job_id, status, minute in (
                (later, "queued", 2),
                (earlier, "queued", 1),
                (active, "running", 3),
            ):
                directory = Path(root) / job_id
                directory.mkdir()
                (directory / "job.json").write_text(json.dumps({
                    "job_id": job_id,
                    "status": status,
                    "created_at": f"2026-11-18T04:{minute:02}:00Z",
                }), encoding="utf-8")
            service = provider.ProviderService(
                provider.ProviderConfig(
                    comfyui_url="http://comfyui",
                    state_root=Path(root),
                    token_file=Path(root) / "token",
                    provider_version="test",
                    profiles={},
                    inline_core_idle_unload_seconds=0,
                ),
                executor=executor,
            )
            self.assertEqual(submitted, [active, earlier, later])
            self.assertEqual(service.queue_snapshot()["jobs"][later]["ahead_segments"], 2)

    def test_snapshot_preserves_execution_order_and_excludes_canceled_waiters(self) -> None:
        pending = []
        executor = types.SimpleNamespace(submit=lambda run, job_id: pending.append((run, job_id)))
        with TemporaryDirectory() as root:
            service = provider.ProviderService(
                provider.ProviderConfig(
                    comfyui_url="http://comfyui",
                    state_root=Path(root),
                    token_file=Path(root) / "token",
                    provider_version="test",
                    profiles={},
                    inline_core_idle_unload_seconds=0,
                ),
                executor=executor,
            )
            active, canceled, waiting = ["gmjob_" + char * 32 for char in "fab"]
            for job_id in (active, canceled, waiting):
                job = {"job_id": job_id, "status": "queued"}
                service._write_job(job)
                service._schedule_if_needed(job_id, job)
            self.assertEqual(service.queue_snapshot()["jobs"][waiting]["ahead_segments"], 2)
            self.assertTrue(service._set_queue_phase(active, "gpu_admission"))
            service.cancel(canceled)
            run, job_id = pending[1]
            run(job_id)
            self.assertEqual(service.queue_snapshot(), {
                "active_phase": "gpu_admission",
                "jobs": {
                    active: {"phase": "gpu_admission", "ahead_segments": 0},
                    waiting: {"phase": "provider_queue", "ahead_segments": 1},
                },
            })


class H3ImageWorkflowTests(unittest.TestCase):
    def test_provider_runs_generation_and_ordered_edits_as_image_jobs(self) -> None:
        profile_name, mapping = next(iter(json.loads(
            MODULE_PATH.with_name("h3-image-profile.json").read_text()
        ).items()))
        profile = provider.ProviderProfile.from_mapping(profile_name, mapping)
        prompts = []
        image = base64.b64decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNoWrITAAOLAeDWFqddAAAAAElFTkSuQmCC"
        )

        def wait_for_history(*_args, **_kwargs):
            self.assertEqual(service.queue_snapshot()["active_phase"], "processing")
            return {}

        comfy = types.SimpleNamespace(
            free_memory=lambda: None,
            upload_input=lambda _content, filename, _subfolder: filename,
            queue_prompt=lambda prompt, **_: prompts.append(prompt) or "prompt",
            wait_for_history=wait_for_history,
            download_output=lambda _history: image,
        )
        executor = types.SimpleNamespace(submit=lambda run, job_id: run(job_id))
        with TemporaryDirectory() as root:
            service = provider.ProviderService(
                provider.ProviderConfig(
                    comfyui_url="http://comfyui",
                    state_root=Path(root),
                    token_file=Path(root) / "token",
                    provider_version="test",
                    profiles={profile.name: profile},
                    inline_core_idle_unload_seconds=0,
                ),
                comfyui=comfy,
                executor=executor,
            )
            for refs in ([], ["subject.png", "style.png"]):
                with self.subTest(refs=refs):
                    spec = {
                        "profile": profile.name,
                        "parameters": {
                            "behavior_prompts": {"main": "A red chair"},
                            "negative_prompt": "watermark",
                            "width": 1344,
                            "height": 768,
                            "seed": 17,
                        },
                    }
                    job = service.submit({
                        "schema_version": provider.REQUEST_CONTRACT,
                        "orchestration_run_id": f"test-image-{len(refs)}",
                        "project_id": "media-hub",
                        "attempt": 1,
                        "deficits": {"main": 1},
                        "max_outputs": 1,
                        "generation_spec": spec,
                        "generation_spec_checksum": provider._checksum(
                            provider._canonical_json(spec)
                        ),
                        "source_artifacts": [
                            {
                                "name": name,
                                "content_type": "image/png",
                                "checksum": provider._checksum(image),
                                "content_base64": base64.b64encode(image).decode(),
                            }
                            for name in refs
                        ],
                    })
                    result = service.get(job["job_id"])
                    self.assertEqual(result["status"], "succeeded")
                    sample = result["samples"][0]
                    self.assertEqual(sample["contract"], provider.IMAGE_SAMPLE_CONTRACT)
                    self.assertEqual(sample["content_type"], "image/png")
                    self.assertEqual(base64.b64decode(sample["content_base64"]), image)

                    graph = prompts[-1]
                    conditioning = graph["4"]["inputs"]
                    expansion = graph["9"]["inputs"]
                    self.assertEqual(graph["4"]["class_type"], "MiniMaxH3ImageConditioning")
                    self.assertEqual((conditioning["width"], conditioning["height"]), (1344, 768))
                    self.assertEqual(conditioning["prompt"], ["9", 0])
                    self.assertIn("watermark", expansion["prompt"])
                    self.assertEqual(graph["6"]["inputs"]["seed"], 17)
                    self.assertEqual(graph["6"]["inputs"]["steps"], 6)
                    self.assertEqual(graph["6"]["inputs"]["cfg"], 1)
                    self.assertEqual(
                        [key for key in conditioning if key.startswith("images.")],
                        [f"images.image_{index}" for index in range(1, len(refs) + 1)],
                    )
                    for index, filename in enumerate(refs, 1):
                        node_id = str(20 + index)
                        self.assertEqual(graph[node_id]["inputs"]["image"], f"{index:02d}_{filename}")
                        self.assertEqual(conditioning[f"images.image_{index}"], [node_id, 0])
                        self.assertEqual(expansion[f"images.image{index}"], [node_id, 0])


if __name__ == "__main__":
    unittest.main()
