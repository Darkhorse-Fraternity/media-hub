# HXD2B 0196 I 端白模 v3

[三维模型 GLB](../../../hxd2b-0196-cab/output-v3/hxd2b-0196-cab-v3.glb) · [场景源 JSON](../../../hxd2b-0196-cab/output-v3/scene-source.json) · [可重建源代码](../../../hxd2b-0196-cab/model.mjs)

## 完整机位

| 白模 | 适用画面 | Megafeis `previs_asset_id` |
| --- | --- | --- |
| [正面日间](../../../hxd2b-0196-cab/output-v3/model-reference.png) | 前窗、控制台和仪表的近正面构图 | `80eba16f-8e99-4bb4-a66b-355350341758` |
| [后上方日间宽景](../../../hxd2b-0196-cab/output-v3/model-wide.png) | 主副座、右侧车门和操作台的同框构图 | `05c255a8-0def-46a5-8ce7-3c8003f7c4c9` |
| [中轴后机位日间](variants/model-rear-center.png) | 从车内后方中轴观察主座和操作台 | `bf390c85-9edc-4094-9788-258b1091e321` |
| [后上方夜间宽景](variants/model-wide-night.png) | 后上方同机位的夜间参考，突出仪表区域的微光 | `7d1272ce-1231-418d-a279-5e3a53680f28` |

新增中轴机位和夜间光照都为模拟。四张图均为 1344 × 768，已在 Megafeis 图片素材库核对 ID 和校验和。YDC 将上表 ID 传给批次条目的 `previs_asset_id`。[Media Hub 批次接口](https://media-hub.test-xm.pumpkii.click:8880/api/openapi)

## 部件近景

[左操作台与台下柜](../../../hxd2b-0196-cab/output-v3/model-left-console.png) · [右仪表与圈注设备](../../../hxd2b-0196-cab/output-v3/model-right-console.png) · [右侧门窗与顶棚](../../../hxd2b-0196-cab/output-v3/model-right-ceiling.png)

## 结构校对

[座椅俯视](../../../hxd2b-0196-cab/output-v3/model-plan.png) · [右壁侧视](../../../hxd2b-0196-cab/output-v3/model-side-profile.png) · [斜俯视剖面](../../../hxd2b-0196-cab/output-v3/model-overview.png)

剖视图隐藏了部分外壳，适合核对位置和净空。YDC 的完整场景生成使用上面的车内机位。
