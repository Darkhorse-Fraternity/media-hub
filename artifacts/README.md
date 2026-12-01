# SS4-662 cab model

The current scene is [v13](ss4-662-cab-v13/model.mjs). It adds two footwells, a center equipment cabinet, and the driver's tread beneath the console. The earlier scene modules provide the geometry, camera, actor pose, and yard that v13 reuses.

Install the workspace dependencies and have a Chromium executable available. Set `MEDIA_HUB_PREVIS_BROWSER` to its path when the builder's local Playwright default is unavailable. Build the current scene with `node artifacts/ss4-662-cab-v13/build.mjs` from the repository root. It writes the GLB, scene JSON, viewer, and PNG views into `artifacts/ss4-662-cab-v13`.

The builder uses the optional `lcd-left.png` and `lcd-right.png` files from `artifacts/ss4-662-cab-v3/textures` when present. It uses the authored display materials for any missing textures. Source footage, generated images, and render outputs live in local directories excluded from Git.

## HXD2B 0196 I 端

[HXD2B 素材库](hxd2b-0196-library/README.md)索引实拍、白模版本、机位、人物参考和样片。[模型构建记录](hxd2b-0196-cab/README.md)
