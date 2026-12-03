"""Register HXD2B gesture scenes and their PNG references in Megafeis."""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from math import isclose
import os
from pathlib import Path
import runpy
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[2]
SCENE_CODES = tuple(f"xcbzdz{number:02d}" for number in (1, 2, 3, 6, 7, 8, 9, 21, 22))


def read(path):
    return json.loads(path.read_text())


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def sha256(value):
    return hashlib.sha256(value).hexdigest()


def matches_authored(actual, desired):
    if isinstance(desired, dict):
        return isinstance(actual, dict) and all(matches_authored(actual.get(k), v) for k, v in desired.items())
    if isinstance(desired, list):
        return isinstance(actual, list) and len(actual) == len(desired) and all(
            matches_authored(a, d) for a, d in zip(actual, desired)
        )
    if isinstance(desired, float):
        return isinstance(actual, (int, float)) and isclose(actual, desired, abs_tol=1e-7)
    return actual == desired


def client():
    helper = runpy.run_path(str(PROJECT / ".Codex/skills/media-hub-video/scripts/media_hub_video.py"))
    token = helper["token"]("megafeis")
    root = helper["base_url"]()

    def call(path, payload=None, key=None):
        headers = {"Authorization": f"Bearer {token}"}
        body = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
        if key:
            headers["Idempotency-Key"] = key
        req = Request(root + path, data=body, headers=headers)
        for attempt in range(3):
            try:
                with urlopen(req, timeout=28) as response:
                    return json.load(response)
            except HTTPError as err:
                if err.code not in (429, 502, 503, 504) or attempt == 2:
                    raise RuntimeError(f"{path}: HTTP {err.code}: {err.read(1400).decode(errors='replace')}") from None
            except (TimeoutError, URLError):
                if attempt == 2:
                    raise
            time.sleep(2 * (attempt + 1))

    return call


def scenes(call, folder, revise_codes=()):
    recipes = {code: read(folder / code / "workbench.json") for code in SCENE_CODES}
    group_id = recipes[SCENE_CODES[0]]["group_id"]
    query = urlencode({"group_id": group_id, "page_size": 100, "status": "all"})
    path = f"/api/v1/previs?{query}"
    by_title = {item["title"]: item for item in call(path)["items"]}
    records = []
    for code, recipe in recipes.items():
        existing = by_title.get(recipe["title"])
        if existing:
            result = call(f"/api/v1/previs/{existing['id']}")
            if code in revise_codes:
                revision = result["revision"]
                actual = {n["id"]: n for n in revision["recipe"]["nodes"] if n["id"].startswith("person-")}
                desired = {n["id"]: n for n in recipe["recipe"]["nodes"] if n["id"].startswith("person-")}
                if not matches_authored(actual.get("person-jacket"), desired["person-jacket"]):
                    raise RuntimeError(f"Driver placement differs from the standard template for {code}")
                if (actual.keys() != desired.keys() or not matches_authored(actual, desired)
                        or not matches_authored(revision["views"], recipe["views"])):
                    old_id = revision["id"]
                    updated_recipe = {**revision["recipe"], "camera": recipe["recipe"]["camera"],
                                      "nodes": [n for n in revision["recipe"]["nodes"] if n["id"] not in actual]
                                      + list(desired.values())}
                    result = call(f"/api/v1/previs/{existing['id']}/revisions", {
                        "parent_revision_id": old_id,
                        "expected_head_revision_id": old_id,
                        "set_current": True,
                        "recipe": updated_recipe,
                        "views": recipe["views"],
                        "message": "对照司机室实拍校正指向、手腕和肘部姿态",
                    }, f"hxd2b-gesture-shape-{old_id}")
        else:
            digest = sha256(json.dumps(recipe, ensure_ascii=False, sort_keys=True).encode())[:20]
            result = call("/api/v1/previs", recipe, f"hxd2b-0196-{code}-{digest}")
        scene, revision = result["scene"], result["revision"]
        view_ids = [view["id"] for view in revision["views"]]
        if scene["groupId"] != group_id or scene.get("archivedAt") or view_ids != [v["id"] for v in recipe["views"]]:
            raise RuntimeError(f"Unexpected published scene state for {code}")
        records.append({"code": code, "scene_id": scene["id"], "revision_id": revision["id"], "view_ids": view_ids})
        print(code, scene["id"], revision["id"], flush=True)
    remote_heads = {item["id"]: item["headRevisionId"] for item in call(path)["items"] if not item.get("archivedAt")}
    if not all(remote_heads.get(record["scene_id"]) == record["revision_id"] for record in records):
        raise RuntimeError("Some selected revisions are missing from the verified group listing")
    save(folder / "published-scenes.json", {"group_id": group_id, "scenes": records})


def assets(call, folder):
    manifest = read(folder / "render-manifest.json")
    list_path = "/api/v1/image-assets?limit=100"
    existing = {item["checksum"]: item["id"] for item in call(list_path)["assets"]
                if item.get("contentType") == "image/png" and item.get("checksum")}

    def one(item):
        data = (folder / item["file"]).read_bytes()
        checksum = "sha256:" + sha256(data)
        if checksum != item["checksum"]:
            raise RuntimeError(f"Wrong input checksum for {item['file']}")
        version = manifest.get("gestureVersion", 1)
        version_tag = "" if version == 1 else f"-gesture-v{version}"
        if "crewGestureVersion" in manifest:
            version_tag = f"{manifest['cabVersion']}-crew-v{manifest['crewGestureVersion']}"
            stage = manifest.get("pointStage", "standard")
            filename = f"HXD2B-0196-I-{version_tag}-{item['code']}-{stage}-{item['view']}.png"
        else:
            filename = f"HXD2B-0196-I-v3{version_tag}-{item['code']}-{manifest['position']}-{item['view']}.png"
        existing_id = existing.get(checksum)
        if existing_id:
            return {**item, "previs_asset_id": existing_id}
        value = call("/api/v1/uploads/presign", {
            "filename": filename,
            "content_type": "image/png",
            "size_bytes": len(data),
            "content_base64": base64.b64encode(data).decode(),
            "register_image_asset": True,
        })
        if value["checksum"] != checksum or not value["image_asset_id"]:
            raise RuntimeError(f"Unverified reference asset {filename}")
        print(filename, value["image_asset_id"], flush=True)
        return {**item, "previs_asset_id": value["image_asset_id"]}

    with ThreadPoolExecutor(max_workers=3) as pool:
        published = list(pool.map(one, manifest["items"]))
    own = {item["id"]: item for item in call(list_path)["assets"]}
    if not all(own.get(item["previs_asset_id"], {}).get("checksum") == item["checksum"] for item in published):
        raise RuntimeError("Some reference images are missing from the verified asset listing")
    result = {**manifest, "items": published}
    save(folder / "ydc-references.json", result)
    return result


def crew_catalog(call, folder):
    stages = ("standard", "natural", "transition")
    manifests = {stage: read(folder / stage / "render-manifest.json") for stage in stages}
    baseline = manifests["standard"]
    occlusion = {}
    for stage, manifest in manifests.items():
        if (manifest["pointStage"] != stage or
                any(manifest[key] != baseline[key]
                    for key in ("cabVersion", "crewGestureVersion", "width", "height")) or
                not manifest["items"] or
                any(row["code"] != "xcbzdz02" for row in manifest["items"]) or
                len({row["view"] for row in manifest["items"]}) != len(manifest["items"])):
            raise ValueError(f"Invalid xcbzdz02 seated-crew manifest for {stage}")
        for row in manifest["items"]:
            guide = read(folder / stage / row["handGuide"])
            hidden = []
            for seat, hand in guide["hands"].items():
                mask = hand["visibleHandMask"]
                path = folder / stage / mask["file"]
                if mask["checksum"] != "sha256:" + sha256(path.read_bytes()):
                    raise ValueError(f"Wrong mask checksum for {path}")
                pixels = subprocess.check_output([
                    os.environ.get("FFMPEG_PATH") or "ffmpeg", "-v", "error", "-i", str(path),
                    "-frames:v", "1", "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1",
                ])
                if len(pixels) != manifest["width"] * manifest["height"]:
                    raise ValueError(f"Wrong mask size for {path}")
                if not any(pixels):
                    hidden.append(seat)
            occlusion[stage, row["view"]] = hidden
    items = []
    for stage in stages:
        published = assets(call, folder / stage)
        for row in published["items"]:
            view = row["view"]
            items.append({
                "gesture_code": row["code"],
                "point_stage": stage,
                "view_id": view,
                "camera": row["camera"],
                "previs_asset_id": row["previs_asset_id"],
                "checksum": row["checksum"],
                "file": f"{stage}/{row['file']}",
                "hand_guide": f"{stage}/{row['handGuide']}",
                "occluded_seats": occlusion[stage, view],
            })
    save(folder / "ydc-white-model-catalog.json", {
        "cab": "HXD2B-0196-I",
        "cab_version": baseline["cabVersion"],
        "crew_gesture_version": baseline["crewGestureVersion"],
        "width": baseline["width"],
        "height": baseline["height"],
        "items": items,
    })


def queue_render(call, folder, code):
    scene = next(item for item in read(folder / "published-scenes.json")["scenes"] if item["code"] == code)
    value = call(f"/api/v1/previs/{scene['scene_id']}/renders", {
        "revision_id": scene["revision_id"], "output_type": "image", "profile": "standard",
        "view_ids": scene["view_ids"], "width": 960, "height": 544,
    }, f"hxd2b-gesture-render-{scene['revision_id']}")
    batch = value.get("batch", value)
    save(folder / "render-test.json", {"code": code, "render_id": batch["id"]})
    print(json.dumps({"code": code, "render_id": batch["id"], "status": batch.get("status")}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("scenes", "assets", "crew-catalog", "render-test"))
    parser.add_argument("folder", type=Path)
    parser.add_argument("--code", choices=SCENE_CODES, default="xcbzdz02")
    parser.add_argument("--revise-code", action="append", choices=SCENE_CODES, default=[])
    args = parser.parse_args()
    request = client()
    if args.action == "render-test":
        queue_render(request, args.folder, args.code)
    elif args.action == "scenes":
        scenes(request, args.folder, args.revise_code)
    elif args.action == "crew-catalog":
        crew_catalog(request, args.folder)
    else:
        assets(request, args.folder)
