# live2d-model-sdk

用 TypeScript 把带语义的分层 PNG 或已有 Iki 模型转换成可编辑角色文档。通过 JSON 命令查询部件、调整关键姿态，导出 MOC3 v4.00、model3.json 和一张 PNG 图集。可在应用内直接使用，也可由 Agent 调用。核心运行时无需 LLM、网络、Java 或 Cubism Core。文件读写和可选外部程序位于单独的 Node 入口。

独立社区项目，与 Live2D Inc. 无隶属关系。当前版本 0.2.0，以 MIT 许可开源。未发布到 npm。

## 从源码开始

使用 Node.js 22 和 npm 10，以下命令无需准备图片。安装依赖需要访问 npm 或预先填充缓存。

~~~sh
git clone https://github.com/maoxinxin-xd/live2d-model-sdk.git
cd live2d-model-sdk
npm ci --ignore-scripts
npm test
npm run bench
npm run sheet
npm run edit
npm run turn
npm run artifact
npm run consumer
~~~

- bench 从代码生成分层几何图形，导出四轴和六轴模型，并用独立读取器核对结果。sheet 依赖 bench，输出五种姿态到 out/poses.png。
- edit 演示查询、原子修改、冲突拒绝、保存重开、撤销和重做。查看 out/edit/compare.png、result.json 及 before 和 after 目录。
- artifact 生成 ESM 和声明文件，打出 artifacts/live2d-model-sdk-0.2.0.tgz。consumer 在临时工程安装包并执行独立示例。包只含 SDK、写入器、文档与示例，安装时 npm 会另行解析依赖。

## 在自己的项目中使用

在另一个 ESM 工程运行以下命令，路径换成本地实际位置。源仓库不包含编译产物，请先执行上面的 artifact 步骤。

~~~sh
npm install /path/to/live2d-model-sdk/artifacts/live2d-model-sdk-0.2.0.tgz
~~~

将同一画布、8 位 RGBA 的透明 PNG 放进 layers 目录。下例使用 face、eye_L、eye_R、iris_L、iris_R、mouth 六个文件名。角色自身左眼对应正面图的屏幕右侧。保存为 demo.mjs 后运行 node demo.mjs。

~~~js
import { readFileSync, writeFileSync } from 'node:fs'
import { bind, Character, render, exportModel } from 'live2d-model-sdk'
import { save } from 'live2d-model-sdk/node'

const roles = ['face', 'eye_L', 'eye_R', 'iris_L', 'iris_R', 'mouth']
const layers = roles.map(role => ({ role, png: readFileSync('layers/' + role + '.png') }))
const doc = new Character(bind(layers))
const [eye] = doc.query({ role: 'eye', side: 'left' })
if (!eye) throw Error('Missing left eye')
const result = doc.request({ op: 'patch', base: doc.version, changes: [
  { op: 'key', part: eye.id, parameter: 'ParamEyeROpen', value: 0.5, dx: 0, dy: 2 }
] })
if (!result.ok) throw Error(result.error.code)
const json = doc.save()
const rig = Character.open(json).snapshot()
await save('result', exportModel(rig))
writeFileSync('result/character.json', json)
writeFileSync('result/preview.png', render(rig, { ParamEyeROpen: 0.5 }))
~~~

已有 Iki JSON 可用 fromIki(object, images) 导入。images 是按部件 ID 索引的 Map，值为网格 UV 所在的完整 PNG，也可使用内嵌 base64 PNG。编辑后请用 Character.open 重开文档，保留校正和历史。文档含图像和操作记录，分享前请核对权限。

## 转头与俯仰

默认使用 iki。需要更明显的侧向轮廓时选 styled，默认强度 0.7。需要控制局部位移时选 tps。两种策略都启用闭眼保护。沿用上面的 layers 和导入项，可以这样试用。

~~~js
import { withTurn } from 'live2d-model-sdk'
const styled = withTurn(bind(layers), { strategy: 'styled', strength: 0.7 })
const p = { ParamAngleX: 25, ParamAngleY: -20, ParamEyeROpen: 0.5 }
writeFileSync('turn.png', render(styled, p))
const editable = new Character(styled)
const [mouth] = editable.query({ role: 'mouth' })
const at = editable.inspect(mouth.id).turnFeature.center
editable.change({ op: 'patch', base: editable.version, changes: [
  { op: 'turn', options: { strategy: 'tps', pins: [{ at, yawDelta: [-2, 0] }] } }
] })
const model = Character.open(editable.save()).snapshot()
await save('turn-model', exportModel(model))
~~~

运行 npm run turn 后查看 out/turn/robot/compare.png 和 metrics.json。三行依次为 iki、styled、tps，六列为中性、左转、右转、低头、右转低头闭眼张嘴及混合表情。示例图来自 SDK 求值，独立读回结果另记入指标。

新策略默认增加俯仰轴，采样目标为 2 px，体积上限为 32 MiB。启用前请评估目标播放器和文件预算。详见[坐标、显式配置与诊断](docs/commands.md)、[实测](docs/results.md)和[转向权重来源与授权](THIRD_PARTY_NOTICES.md)。

## 边界和许可

- 自动绑定需要 Iki 支持的角色语义。核心不拆分单张图片，不解析 PSD。默认采样转头、双眼开度、开口及新编辑的轴。复杂耦合可能超出采样或体积预算。请检查 report 和 BudgetError。
- 当前导出使用单图集和采样网格。暂不导出动态遮挡、完整物理、动作或层级变形器。请在目标播放器自行验证兼容性。
- 如需独立生成编辑工程，可提供可信的 PSD2Live 3.14.0 运行目录，执行 PSD2LIVE_HOME=/path/to/engine npm run project -- /path/to/character.psd。该程序从原始 PSD 重新绑定，无法将 SDK 精修写回 CMO3。仅使用自己有权处理的输入和运行库。
- [MIT 许可](LICENSE) 适用于本项目原创部分。自动绑定与求值来自 Iki，MOC3 写入器改自 Stretchy Studio。依赖、外部程序和商标适用各自条款，见[第三方声明](THIRD_PARTY_NOTICES.md)。

[JSON 命令与错误码](docs/commands.md) · [架构与升级](docs/architecture.md) · [实测和边界](docs/results.md) · [消费示例](examples/consumer.mjs)
