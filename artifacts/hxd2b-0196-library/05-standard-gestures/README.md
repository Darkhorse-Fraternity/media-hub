# 05 行车标准手势

线上手势场景和历史渲染使用 [HXD2B 0196 I 端白模 v3](../02-white-model/v3/README.md)。双人坐姿构建使用[当前本地司机室白模 v18](../02-white-model/README.md)。手势按《行车标准动作的分类20241112.csv》中的 `xcbzdz` 编码归档，每个编码对应一个可编辑场景，包含司机室、座位、司机和手指姿态。

Megafeis 白模工作台分组为 **行车标准手势**，`group_id` 为 `ad8e900c-95c9-4323-bdae-7ca381d75740`。用动作编码搜索场景并选择机位。[白模工作台](https://media-hub.test-xm.pumpkii.click:8880/previs) · [场景与版本 ID](output/v3/standard/published-scenes.json)

| 标准动作编码 | 姿态 | 对照项点 | URMS YOLO 标签前缀 |
| --- | --- | --- | --- |
| `xcbzdz01` | 右手双指指向，站姿 | `jcsg01` 操纵司机指向零位灯 | `pointing` |
| `xcbzdz02` | 右手双指指向，坐姿 | `czxhBd04` 操纵司机指向前方 | `pointing` |
| `xcbzdz03` | 左手示向手柄，站姿 | `jcsg02` 机车升弓，操纵司机 | — |
| `xcbzdz06` | 右手握拳斜上，站姿 | `cdzb01` 出段准备，学习司机 | `fist_pump` |
| `xcbzdz07` | 右手握拳斜上，坐姿 | `cdzb03` 出段准备，操纵司机 | `fist_pump` |
| `xcbzdz08` | 右手握拳向上，站姿 | `cdzb02` 出段准备，学习司机 | `fist_pump` |
| `xcbzdz09` | 右手握拳向上，坐姿 | `cdzb04` 出段准备，操纵司机 | `fist_pump` |
| `xcbzdz21` | 右手大拇指竖向前方，坐姿 | `jzxhHd04`、`jzxhHd07` 进站黄灯 | `thumbs_up` |
| `xcbzdz22` | 右手大小拇指指前方，坐姿 | `jzxhShd04`、`jzxhShd07` 进站双黄灯，`jzxhHsh04`、`jzxhHsh07` 黄闪黄 | `six_gesture` |

## 实拍校准

- 握拳的坐姿和站姿都把右肘降到肩线以下。垂直上举的拳头在眉眼前方，斜上握拳向前上方伸得更远。模型的两种前臂倾角分别约为 47° 和 84°，用于区分白模姿态。实拍主要用于核对肘、脸和拳头的相对位置。[P058](http://192.168.16.36:5151/datasets/urms-cab-behavior-pilot-20261130?id=6b0ceddcc6623be41f2512c7) · [U007](http://192.168.16.36:5151/datasets/urms-cab-behavior-pilot-20261130?id=6b0ceddcc6623be41f2512d6)
- 两种双指姿态均让食指与中指并拢、其余手指弯曲。坐姿增加肘部弯曲和手的高度，指尖在面前朝前上方。站姿沿用左前柱指示灯作为暂定落点。[P031](http://192.168.16.36:5151/datasets/urms-cab-behavior-pilot-20261130?id=6b0ceddcc6623be41f2512c8)

左手示向手柄、竖拇指和比六沿用依据 CSV 搭建的姿态。具体腕角及设备落点待更清楚的实拍核对。[姿态修改前后](output/v3/arm-pose-comparison.png)

站姿双指的车型对位暂以左前柱指示灯为参照，坐姿朝前。左手示向使用略收拢的张掌，朝牵引手柄保留空隙。手部姿态根据 CSV 文字搭建，指节、腕角和设备落点待对应示范录像核对。两张座椅、控制台和侧窗定位沿用 v3 的实拍校正。

## 机位和换位测试

双人坐姿样图使用模型自带的两把座椅。两位司机并排朝前，各自在座位上做同一个指定手势。构建结果记录两位司机的落位坐标，供校对人物和动作。

| 视图 ID | 用途 |
| --- | --- |
| `rear-left` | 从左后上方拍，保留前窗、控制台和双座布局 |
| `rear-right` | 从右后上方拍，观察司机和台面的相对位置 |
| `gesture-side` | 从做动作的手一侧拍，让腕部、手指和手肘落在画面中央 |

线上可编辑场景受 64 节点限制，用轻量驾驶室。测试图使用完整 v3 细节和同一套姿态坐标，分辨率为 1344 × 768。换位样例包含学习司机在右侧过道前后的站位，以及操纵司机坐在主座时的轻微前移和偏身。

## 渲染和 YDC 引用

双人坐姿双指指向试摆会在 `output/cab-v18-crew/standard/xcbzdz02/` 生成可编辑场景和后上方渲染图。

```sh
node artifacts/hxd2b-0196-library/05-standard-gestures/build.mjs --seated-crew --code xcbzdz02
```

历史手势场景的构建命令如下。

```sh
node artifacts/hxd2b-0196-library/05-standard-gestures/build.mjs
node artifacts/hxd2b-0196-library/05-standard-gestures/build.mjs --position alternate --code xcbzdz06 --code xcbzdz22 --view rear-left --view gesture-side
```

完整白模测试图用 `previs_asset_id` 传给 YDC 的图片批次条目。实拍校准版清单同时记录动作编码、机位、人物落位坐标和 PNG 校验和。[标准位置参考图](output/v3/standard/ydc-references.json) · [换位参考图](output/v3/alternate/ydc-references.json)
