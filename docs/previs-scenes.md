# 白模参考

在 AW Three 制作、编辑和渲染白模。Media Hub 的 `/previs` 用于导入 AW Three 场景配置、提交远程出图或视频导出、登记素材并在分镜中引用。工作台也提供旧场景、版本和产物的只读浏览。

## AW Three 静帧

1. 打开「白模参考」，选用 HXD2B 坐姿手势或环线站台会车预设。也可打开 AW Three 调整 HXD2B 0196、SS4-662 或邻线对向会车场景，再把导出的 JSON 导入 Media Hub。
2. 选择机位、采样时刻和尺寸，然后渲染并加入素材库。登记结果包含 `image_asset_id`、PNG SHA-256 和实际使用的场景快照。来源记录包含地图、渲染器与素材版本、机位和采样时刻。同一账号的相同 PNG 复用素材 ID。
3. YDC 图片批次使用 `previs_asset_id` 引用这个素材。隔离账号各自拥有素材和导出历史。

Agent 使用 `POST /api/v1/image-assets/aw-three`，请求为 `{ "scene": <AW Three 导出的 JSON>, "camera_id": "gesture-side", "width": 896, "height": 512, "time_seconds": 0 }`。用 `GET /api/v1/image-assets/aw-three?asset_id=<UUID>` 查阅同一账号最近的来源记录。请求和返回字段以 `GET /api/openapi` 为准。

## 从白模到写实视频

构图和摆位可用 AW Three 的 PNG 作参考。已有合适实拍图时，直接选为首帧。需要新首帧时，先按白模布局生成并复核写实静帧，再在导演台选中。Agent 使用 `generation_mode: base` 和 `first_frame`，清除先前选择的运动参考。

需要复刻运镜、交会时序或遮挡变化时，在 AW Three 选择对应场景和时间段，从 Media Hub 提交异步视频导出。首版支持邻线对向会车。导出成功后，在导演台选用画幅匹配的 MP4，或通过 Agent 传入 `reference_artifact_id`。H3 会固定使用提交时的文件和校验值。见 [AW Three 运动参考导出协议](aw-three-video-export.md)。

## 历史场景和产物

「历史白模场景与产物」保留原有分组、场景、版本、缩略图、PNG、MP4 和归属。可以下载源版本，下载历史产物，把已保存的 PNG 加入图片素材库，或复制符合 H3 规格的 MP4 产物 ID。已有图片批次和分镜继续使用原 ID。

| 方法 | 路径                                             | 用途                                |
| ---- | ------------------------------------------------ | ----------------------------------- |
| GET  | `/api/v1/previs-groups`                          | 查询分组                            |
| GET  | `/api/v1/previs`                                 | 按名称、分组或归档状态查场景        |
| GET  | `/api/v1/previs/{sceneId}`                       | 查看场景与选定版本                  |
| GET  | `/api/v1/previs/{sceneId}/revisions`             | 列出版本                            |
| GET  | `/api/v1/previs-revisions/{revisionId}`          | 查看指定版本                        |
| GET  | `/api/v1/previs-revisions/{revisionId}/source`   | 下载原始 JSON                       |
| GET  | `/api/v1/previs/{sceneId}/renders`               | 列出历史批次                        |
| GET  | `/api/v1/previs-renders/{renderId}`              | 查看历史批次                        |
| GET  | `/api/v1/previs-renders/{renderId}/items`        | 查看条目、尝试记录和产物            |
| GET  | `/api/v1/previs-artifacts/{artifactId}/download` | 按原 ID 下载 PNG 或 MP4，支持 Range |
| POST | `/api/v1/previs-renders/{renderId}/image-assets` | 将已有 PNG 加入同账号图片素材库     |

从 API 1.14 起，旧场景新建、编辑、复制、渲染、缩略图、取消和重试接口已经移除。仍提供读取的原路径会对旧写入方法返回 HTTP `410`。新场景从 AW Three 发起。

## 部署切换

网页需配置 `MEDIA_HUB_AW_THREE_ORIGIN`。如果浏览器访问地址不同，另设 `MEDIA_HUB_AW_THREE_STUDIO_ORIGIN`。视频导出使用 `MEDIA_HUB_AW_THREE_VIDEO_TOKEN_FILE`，开发可用 `MEDIA_HUB_AW_THREE_VIDEO_TOKEN`，并启用网页的生成 worker。AW Three 入库和导出所需数据库迁移为 `0032` 和 `0033`。

部署新的 Media Hub 网页后，核对旧 `media_previs_render_item` 中的 `queued` 和 `running` 项均处理完毕，再停用独立 Crucible worker。旧表和对象文件继续服务历史读取。需要恢复旧制作时，回滚到上一版网页，确认健康后恢复原 worker 副本数。
