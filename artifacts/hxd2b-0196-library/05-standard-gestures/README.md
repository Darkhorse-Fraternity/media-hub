# 05 行车标准手势

线上手势场景和历史渲染使用 [HXD2B 0196 I 端白模 v3](../02-white-model/v3/README.md)。双人坐姿构建使用[当前本地司机室白模 v22](../02-white-model/README.md)。手势按《行车标准动作的分类20241112.csv》中的 `xcbzdz` 编码归档，每个编码对应一个可编辑场景，包含司机室、座位、司机和手指姿态。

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

双人坐姿双指 `xcbzdz02` 以珠海 NAS 的 B 节 `08:48:53` 为主要参考，并核对了 A 节 `11:38:50`。两段均为 2026 年 1 月 29 日的车内录像。白模左座用较高、弯肘较多的指向，右座用较低、向前伸得更多的指向，两侧腕角分别设置。从画面估出的白模手掌中心高差约 17 厘米，右手掌比左手掌向前约 10 厘米。车内位置沿用 HXD2B v22 的两把默认座椅。

| 视图 ID | 用途 |
| --- | --- |
| `rear-left` | 从左后上方拍，保留前窗、控制台和双座布局 |
| `rear-right` | 从右后上方拍，观察司机和台面的相对位置 |
| `gesture-side` | 从做动作的手一侧拍，让腕部、手指和手肘落在画面中央 |
| `crew-gesture-side` | 从双人坐姿的右侧校对两人的肘位、腕角和双指朝向 |
| `crew-rear-eye-level` | 正后平视，校对双指的透视缩短和座椅遮挡 |
| `crew-side-eye-level` | 右侧平视，校对同一姿态下的前伸方向 |

线上可编辑场景受 64 节点限制，用轻量驾驶室。测试图使用完整 v3 细节和同一套姿态坐标，分辨率为 1344 × 768。换位样例包含学习司机在右侧过道前后的站位，以及操纵司机坐在主座时的轻微前移和偏身。

## 写实出图的手势验收

白模参考用于机位、座位和两人的手臂落位。人物服饰参考用于身份和衣着。需要卡住手腕和指尖朝向时，再加一张去掉脸部和信息叠字的实拍手部参考，将两只手的局部放在同一张图中。[`xcbzdz02` 实拍手部对照](https://media-hub.test-xm.pumpkii.click:8880/api/media-hub/images/1f7712f5-f392-46ae-bbf5-9b6e1bb35113)

- 给每个动作记下动作手、指形、指向目标、肘的位置和腕部角度。`xcbzdz02` 两只右手的食指、中指并拢朝前窗。左座手位较高、指尖可斜向前上。右座手位较低、前伸更远，指尖接近平着朝前。
- 出图后先分别放大两只手，按「正确的手 → 正确的指形 → 正确的指向 → 正确的肘腕差异」核对。手指竖举、朝向偏离、缺指、多指、连错手臂或关键手部被遮住的图归为试片。修正并复核通过后才进入标准样本库。
- 新动作或新机位先出少量试片，与实拍和对应角度的白模并排复核。画面角度遮住了指向时，补一个侧面校对机位。将通过验收的图连同白模版本、参考图、模型、种子和提示词一起保存，批量复用时沿用同一套验收项。

### `xcbzdz02` 本地 H3 手部参考对照

右后方 v22 白模、双人服饰参考、H3 Image 6 步和种子 `1962202` 固定。第二张加入实拍双手局部，并加强提示词中的前伸方向。原图两只手的指尖偏上，加入局部后右座仍竖指，左座食指和中指还出现明显分开。两次都归为试片。 [原图](https://media-hub.test-xm.pumpkii.click:8880/api/media-hub/images/72b4ad2b-47d7-4501-bb80-4edd11ecd7b1) · [增补手部参考后的对照图](https://media-hub.test-xm.pumpkii.click:8880/api/media-hub/images/c2e23e5f-b0dd-4deb-9759-2cb9b15aea2b)

手势为主要交付项时，先从校准过的手模确定肘、腕、掌和指尖的位置。需要从全图生图转入局部修正时，使用能保留手姿关键点或手部投影轮廓的流程，留出手腕到指尖的区域做写实化，并复核与袖口的衔接。按正后方与斜侧校对视角先试少量样本，手势重复通过后再扩批。

## 渲染和 YDC 引用

双人坐姿双指指向会在 `output/cab-v22-crew-v3/standard/xcbzdz02/` 生成可编辑场景，以及正后、左后、右后、右侧校对、正后平视和右侧平视六个机位的 PNG。手势 v3 在白模中校正标准动作的双指间距，并将无名指、小指和拇指收回掌侧。12 张 H3 对照试验使用 v2 输入。

```sh
node artifacts/hxd2b-0196-library/05-standard-gestures/build.mjs --seated-crew --code xcbzdz02
```

每个机位同时导出与白模 PNG 对齐的手部控制素材，分辨率均为 1344 × 768。

- `*-left-seat-mask.png` 和 `*-right-seat-mask.png` 分别标出左座、右座的可见右手轮廓。白色是手部，黑色是其余画面。遮挡由同一机位的三维场景决定。
- `*-hand-landmarks.json` 记录两人的肘、腕、掌心，以及食指与中指的指根、指节和指尖。JSON 含画面像素坐标、三维坐标、指向向量、抬角和对应白模与遮罩的 SHA-256。

遮罩导出用 FFmpeg，可以用 `FFMPEG_PATH` 指定可执行文件。将白模图、手部轮廓和关键点按同一个机位配对，再用于支持遮罩或关键点的下游流程。Media Hub 当前整图参考入口接收白模 PNG，局部控制素材单独保存。机车姿态对照继续采用珠海 NAS 的 B 节同做帧，YDC 实拍补充核对侧面腕角与前伸方向。[YDC 坐姿双指侧面](https://ydc.test-xm.pumpkii.click:8880/api/projects/rail-driver-vision/project-assets/pa_685df5576afa4089/content) · [YDC 双人前伸](https://ydc.test-xm.pumpkii.click:8880/api/projects/rail-driver-vision/project-assets/pa_a83868b198744bee/content)

平视对照固定同一套三维关节位置，按两个水平机位独立投影。正后方沿着指向看时，手指在画面中缩短，手位较低的司机也可能被靠背遮挡。右侧视角则保留更多可见的指长、腕角和前伸距离。局部控制素材须与成图机位一致。

`xcbzdz02` 支持 `--point-stage natural` 和 `--point-stage transition`。前者保留双指朝前，略降左手并缩短右手的前伸，指间留一点自然间距。后者参照 B 节 08:48:55，左座先弯指收手，右座仍朝前。固定两把座椅、人物落位和机位后，可以用同一组光照条件测试动作差异。

```sh
node artifacts/hxd2b-0196-library/05-standard-gestures/build.mjs --seated-crew --code xcbzdz02 --point-stage transition --view crew-rear-right --view crew-gesture-side
```

### Megafeis 双司机图片素材

以下白模使用 HXD2B v22 司机室和 v3 双司机手势。YDC 按动作阶段和机位选择 `previs_asset_id`。右后方和右侧适合核对两人的指形与指向。正后平视可用来构图，右座手部被遮挡，双手验收应选其他机位。

| 动作阶段 | 机位 | `previs_asset_id` |
| --- | --- | --- |
| 标准 | 正后 `crew-rear` | `e101be19-1a01-42a7-8095-4bb2406d4bbc` |
| 标准 | 左后 `crew-rear-left` | `fc22a8ae-da14-4060-a15a-f9305755266b` |
| 标准 | 右后 `crew-rear-right` | `dd133861-d092-459e-ab18-b6f76b402bb1` |
| 标准 | 右侧校对 `crew-gesture-side` | `9ca1eea4-63de-4243-8ddd-6cbec490df69` |
| 标准 | 右侧平视 `crew-side-eye-level` | `edf4d41d-9941-4159-bb1f-3b1408165c3d` |
| 仅构图 | 正后平视 `crew-rear-eye-level` | `da5e79e3-29ba-4f51-b780-066459d51dcc` |
| 自然偏差 | 右后 `crew-rear-right` | `5195ce3a-a2b8-4708-830f-3b341a1c65bc` |
| 自然偏差 | 右侧校对 `crew-gesture-side` | `c307e400-2bbd-4835-960f-a124f87141d4` |
| 收手过渡 | 右后 `crew-rear-right` | `83db3b79-1c13-44a0-9e02-071ab01a9653` |
| 收手过渡 | 右侧校对 `crew-gesture-side` | `baca857f-6a83-4023-8bd5-698ec20b3e79` |

双司机服饰参考 ID 为 `e89ac371-dba5-4aed-95a3-9034b0d3e93f`，实拍双手腕角与朝向对照为 `1f7712f5-f392-46ae-bbf5-9b6e1bb35113`。按需传入 `reference_asset_ids`。图片库中标为「停用」的 v2 双司机白模只用于回查旧批次。[Megafeis 图片库](https://media-hub.test-xm.pumpkii.click:8880/images)

历史手势场景的构建命令如下。

```sh
node artifacts/hxd2b-0196-library/05-standard-gestures/build.mjs
node artifacts/hxd2b-0196-library/05-standard-gestures/build.mjs --position alternate --code xcbzdz06 --code xcbzdz22 --view rear-left --view gesture-side
```

完整白模测试图用 `previs_asset_id` 传给 YDC 的图片批次条目。实拍校准版清单同时记录动作编码、机位、人物落位坐标和 PNG 校验和。[标准位置参考图](output/v3/standard/ydc-references.json) · [换位参考图](output/v3/alternate/ydc-references.json)
