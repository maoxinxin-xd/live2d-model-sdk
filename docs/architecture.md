# 架构决策 001

选择独立 TypeScript SDK 维护一个文件的写入器 fork。

| 路线 | 收益 | 长期成本 |
|---|---|---|
| fork Iki 整仓 | 可改自动绑定细节 | 承担格式、编辑器、运行时及各版本同步，仍需独立导出器 |
| fork Stretchy 整仓 | 已有项目编辑、渲染和多种写出 | 绑定到编辑器节点图和前端，自动绑定、代理文档及预算仍需自建 |
| 独立 SDK | 隔离原版 Iki 与写入器，文档和采样可独立演进 | 自行负责坐标、关键形、遮罩和跨版本回归 |

[原版 Iki](https://github.com/zeikar/iki/tree/35cad90ff65c917cfbc826eb9266c003216169ce) 用作源码对照，npm 精确版本 @ikijs/editor 0.47.0、engine 0.16.0、format 0.15.0，MIT，见 IKI-LICENSE 和 package-lock.json。像素使用 fast-png 6.4.0。无平台特定的核心依赖，依赖现代 JS API。编辑器、模型格式、图层角色和求值由 Iki 提供。自己的 API 边界为 Layer、Rig、Character、Request、Output。src/node.ts 单独提供落盘和项目 CLI。

[Stretchy 原文件](https://github.com/MangoLion/stretchystudio/blob/24a83a27ba43e43e9d2e3de5e33994594e6199c2/src/io/live2d/moc3writer.js) 授权 MIT，见 vendor/stretchy/LICENSE。差异见 [writer.patch](writer.patch)。新增预采样 ArtMesh、遮罩、顺序、透明度、四位小数、坐标映射。升级时先在分支单独提交对应上游文件与许可，复核布局变化，再重放补丁，保留类型契约。重跑基础和扩展夹具、单轴与组合、裁剪编辑和独立消费者。Doki 开发测试固定读取 0.1.0 内部 reader，升级需复核这个入口。若有合规的外部 Core 可设置 CORE_JS 后运行 node examples/core.mjs out/robot-4 out/robot-6 out/edit/after。不要将测试运行库或素材加入包。

默认采样模型具备的 AngleX、左右眼开度、开口及通过 key 新编辑的轴。可传 parameters 显式指定顺序。无常规轴时尝试所有参数。从部件向祖先收集绑定、单轴和双轴关键点，按实际位移、透明度和耦合关系保留轴。每轴共用一组关键值。仅在部件局部形成乘积，检查每段和组合边的四分点、中点、四分之三点，超差加密。额外 48 个固定种子的组合姿态检查多线性插值。默认目标 0.5 px 和透明度 0.015，采样检测有限，不保证整个连续域。每轴 32 键，每部件最多 4 轴、256 格，三文件共 8 MiB，单图集最大 4096。report 记录 measured、参数、部件格点数、refinements、inactive、excluded、omitted 及 warnings。严格模式遇 KEY_LIMIT、JOINT_LIMIT、FRAME_LIMIT、AXIS_LIMIT、POSE_ERROR 抛 BudgetError。strict:false 允许带警告输出，可能丢部分部件驱动或降低精度。总字节、图集和无有效参数限制始终生效。

外部 PSD2Live 属于独立工程生成路径。应用、算法及 Cubism 目标有 GPL-3.0 义务，Java 有各自许可。仓库未集成其代码或二进制。第三方写入器 MIT 不代替格式来源及 Live2D 专有 SDK 的许可审查。
