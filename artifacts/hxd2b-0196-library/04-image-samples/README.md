# 04 出图样片

## HXD2B 0196 I · v4 空司机室校对

Megafeis 批次 `2cea7b7f-df97-4125-abd2-34482309b4d7` 使用后上方 v4 白模素材 `d09befda-19d4-4d4b-a0fd-66e907ccb9b0` 和原车操作台参考。种子 `3019640`，模型 `hidream-o1-image-bf16`，工作流 `comfyui-hidream-o1-bf16-v2`。

成图保留右门、前方窄侧窗和主前副后的双座布局。卷帘出现额外竖向分隔，台面物件受实拍参考影响。这张归为司机室校对样片。[v4 白模](../../hxd2b-0196-cab/output-v4/model-wide.png) · [写实校对样片](../../hxd2b-0196-cab/output-v4/qa-empty-cab-hidream.png)

## 手势白模 v3 · 写实测试

以校准后的白模确定机位和姿态，以 0196 I 端原车实拍参考台面、仪表和窗框。Megafeis 的两个 HiDream 批次分别提交坐姿双指和两种握拳动作。

坐姿双指原始结果保留了一人坐在驾驶位、右肘弯曲和面向前窗的构图，伸出的手指只有一根。用内置 ImageGen 局部编辑补齐右手中指，修正图保留了侧面机位和基本布局。[HiDream 原始图](../05-standard-gestures/output/v3/photographic-test/xcbzdz02-side.png) · [双指局部修正](../05-standard-gestures/output/v3/photographic-test/xcbzdz02-side-edited.png) · [局部编辑提示词](../05-standard-gestures/output/v3/photographic-test/point-edit-prompt.txt) · [坐姿双指批次](../05-standard-gestures/output/v3/photographic-test/pilot-batch.json)

站姿握拳斜上的原始结果保留了背向镜头、前窗和双座，人物比白模偏右，且双臂都垂下。用内置 ImageGen 依据白模补齐右手斜上握拳，画面中的前臂仍比白模更陡。[HiDream 原始图](../05-standard-gestures/output/v3/photographic-test/xcbzdz06-rear-right.png) · [右臂局部修正](../05-standard-gestures/output/v3/photographic-test/xcbzdz06-rear-right-edited.png) · [局部编辑提示词](../05-standard-gestures/output/v3/photographic-test/standing-fist-edit-prompt.txt)

坐姿右拳原始结果更改了机位，在前窗左侧增加车门，并在前窗上方增加仪表。动作和司机室布局均判退。[HiDream 原始图](../05-standard-gestures/output/v3/photographic-test/xcbzdz09-gesture-side.png) · [握拳批次](../05-standard-gestures/output/v3/photographic-test/fists-batch.json)

## HXD2B v3 · 握拳斜上双机位试跑

同一动作 `xcbzdz06`，同一换位司机，使用初版手势的两张不同机位白模参考。Megafeis HiDream 图片批次 ID 为 `c6dcafe9-1b1b-4935-b754-9931b02e5351`，两项均使用种子 `2019606`，均已生成并按校验和下载。[批次记录](../05-standard-gestures/output/image-batch-test.json)

左后上方写实图保留了司机室构图和人所在的过道位置。人物转向镜头，右前臂角度也比白模更直。这张以出图联调样片归档。[左后上方写实图](../05-standard-gestures/output/photographic-test/xcbzdz06-alternate-rear-left.png)

动作侧写实图出现两名额外乘员，窗框和座位布局偏离 HXD2B，前景人物举成了左手。按手势样本验收判退，保留为联调反例。[动作侧写实图](../05-standard-gestures/output/photographic-test/xcbzdz06-alternate-gesture-side.png)

[标准手势白模及机位](../05-standard-gestures/README.md)
