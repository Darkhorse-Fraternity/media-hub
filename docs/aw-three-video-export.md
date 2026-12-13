# AW Three 运动参考导出协议

本协议对应 [Media Hub #16](https://github.com/Darkhorse-Fraternity/media-hub/issues/16) 的第二阶段和 [AW Three #2](https://github.com/MonadDao/aw-three/issues/2) 的视频导出配合项。首个联调场景为 `rail-forward-meet`，使用 `station` 机位，从 17.5 秒开始取样。默认速度下列车约在第 20 秒交会。`forward` 跟车机位用于下一条对照。

## AW Three 的导出与验收

- 一次加载场景、机位和素材。在同一个渲染会话里按 `startSeconds + frameIndex / 24` 依次采样，`frameIndex` 从 0 到 123。列车、手势、光照和跟车机位都使用相同时间。保持渲染过程中实际加载的地图、场景和素材版本一致。
- 输出 124 帧、24 FPS 恒定帧率、H.264 `yuv420p` MP4，交付时长为 `124 / 24` 秒，首帧时间戳为 0。只保留一条视频轨和画面，建议 `faststart`。宽、高均为 64–1344 范围内的偶数，首例用 1344×768，文件最多 50,000,000 字节。导演台成片画幅需与参考片一致。
- 逐帧保留场景的真实运动。邻线会车用起点、中点、终点抽帧检查目标出现、交会和遮挡，并对同一时刻用 PNG 接口复拍抽查。后续再补 SS4-662 手势连续性。PNG、YOLO ZIP 和视频导出都做并发回归，确认长任务期间静帧仍可用。

## 服务间接口

Media Hub 按 AW Three 已发布的视频接口接入。AW Three 在接单时持久化 `Idempotency-Key`，并对视频接口校验专用服务 Bearer 凭据。Media Hub 用户的 Agent Token 只用于 Media Hub。

| 请求                                     | 语义                                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/v1/video-exports`             | 接单后返回 `202` 和任务 ID。Media Hub 将自身任务 UUID 作为 `Idempotency-Key`。相同键和请求应返回原任务，相同键和不同请求返回 `409`。 |
| `GET /api/v1/video-exports/{id}`         | 返回状态、进度和来源。未知 ID 返回 `404`。重启后仍可查到已接收的任务和结果。                                                         |
| `POST /api/v1/video-exports/{id}/cancel` | 请求停止，Media Hub 查询到 `cancelled` 或其他终态后结束本地取消。                                                                    |
| `POST /api/v1/video-exports/{id}/retry`  | AW Three 工具可使用原 ID 重试失败或取消的任务。Media Hub 使用新幂等键和新任务保留旧回执。                                            |
| `GET /api/v1/video-exports/{id}/file`    | 成功后从同一服务地址返回 `video/mp4`，保留 24 小时供 Media Hub 拉取。                                                                |

提交 JSON 包含规范化 `scene`、`cameraId`、`startSeconds`、`width`、`height`、`fps: 24` 和 `frameCount: 124`。规范化场景通过 `POST /api/v1/scenes/resolve` 获得。Media Hub 用解析时的 `sceneSha256` 和 `mapVersion` 核对 AW Three 接单及运行的回执；发生版本漂移时停止入库并请求取消。

任务 JSON 含 `id`、`status`、`renderedFrames`、规范化 `request`、`sceneSha256` 和 `mapVersion`。AW Three 使用 `running`、`cancelling`、`succeeded`、`failed` 和 `cancelled`。失败时返回 `error.code`。成功时提供以下信息。

- `artifact` 包含 `sha256`（64 位小写十六进制）、`sizeBytes`、`durationSeconds`、`contentType` 和 `codec`。Media Hub 从固定 `/file` 路径下载。
- `source` 包含实际使用的 `rendererRelease`、`rendererSha256`、`assetsSha256`、`chromiumVersion` 和 `backend`。两项指纹用现有 PNG 指纹算法和无前缀十六进制格式。

AW Three 在资源繁忙时返回 `429` 和按秒计的 `Retry-After`。视频槽与 PNG 和 ZIP 的静帧槽分开。接单响应丢失后，Media Hub 携带原 `Idempotency-Key` 重试，AW Three 返回原任务。

## Media Hub 入库和导演台

`POST /api/v1/aw-three-video-exports` 使用 Media Hub Agent Bearer Token 和 `Idempotency-Key`。请求字段为 `scene`、`camera_id`、`start_seconds`、`width`、`height`。`GET /api/v1/aw-three-video-exports` 按账号分页列出导出，支持 `page`、`page_size` 和 `status`。`GET /api/v1/aw-three-video-exports/{id}` 查询进度，`DELETE` 请求取消。对失败或取消的任务用 `POST /api/v1/aw-three-video-exports/{id}/retry` 和新 `Idempotency-Key`，即可用原来锁定的场景创建新任务并保留原回执。

配置 `MEDIA_HUB_AW_THREE_ORIGIN` 和 `MEDIA_HUB_AW_THREE_VIDEO_TOKEN_FILE`，应用迁移 `0033_aw_three_video_exports` 后，白模工作台会显示视频提交入口。开发环境也可用 `MEDIA_HUB_AW_THREE_VIDEO_TOKEN`。配置凭据文件时优先读取该文件。工作台刷新后从账号历史恢复任务，导演台可从已完成的导出中选择画幅匹配的运动参考。

若迁移与应用使用不同的数据库角色，迁移后核对应用角色对新表的 `SELECT`、`INSERT` 和 `UPDATE` 权限。

Media Hub 使用固定服务地址拉取产物，核对锁定的场景、机位、时间、尺寸、文件大小和 SHA-256，并用 `ffprobe` 校验视频流和逐帧时间戳。通过后存为账号私有、不覆盖的对象。鉴权下载沿用 `GET /api/v1/previs-artifacts/{artifactId}/download`，支持 Range。成功响应的 `artifact.id` 可在导演台填写或传入 `reference_artifact_id`。发起生成时锁定对象和 SHA-256，生成前再次核对。

共享环境联调以同一个账号验证提交、轮询、断开后恢复、下载、导演台绑定和 H3 生成。同一幂等键重试应复用任务；不同账号不能读取任务或产物。取消、不可用回执、MP4 不合格和文件损坏都需验证不会发布产物 ID。
