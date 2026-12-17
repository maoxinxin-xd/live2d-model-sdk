# 角色文档与 JSON 命令

Character.request 接受 JSON 对象，响应为 {ok:true,version,data} 或 {ok:false,version,error:{code,message,index?}}。不需要 LLM。只在版本匹配时写入。发生冲突时重新读取并重新判断目标，不自动重放。按以下顺序逐步获取必要信息。

~~~json
{"op":"describe"}
{"op":"query","role":"lash","side":"left"}
{"op":"inspect","id":"lash_R"}
{"op":"inspect","id":"lash_R","include":["bindings","keys"],"parameter":"ParamEyeROpen"}
{"op":"inspect","id":"lash_R","include":["mesh"]}
{"op":"patch","base":0,"changes":[{"op":"key","part":"lash_R","parameter":"ParamEyeROpen","value":0.5,"dx":0,"dy":2}]}
{"op":"diagnose","pose":{"ParamEyeROpen":0.5}}
{"op":"undo","base":1}
{"op":"redo","base":2}
~~~

每行独立提交。上述 ID 适用于带睫毛的示例，具体请使用 query 返回的 ID。默认沿用 Iki ID，编辑和保存不重排 ID。语义 left 为正面角色自身左侧，默认 Iki 的屏幕右后缀 _R 对应角色左。无侧向为 center。已有模型可在 new Character(rig, {partId:{role,side}}) 覆盖，源参数名不改写。再次从新素材重新绑定不保证保留身份。

describe 只读概要和参数名，query 可按角色或侧别过滤，inspect 默认只返回尺寸计数、变换、顺序和遮罩等元信息。include 才取本地网格、绑定、关键形和祖先链相关数据。diagnose 检查姿态范围、非有限数与越界顶点。render(snapshot, pose, {x,y,width,height}) 输出 PNG 字节，compare(before,after,pose,crop) 返回 changed 像素数和三联 PNG，依次为前、后和红色放大的通道差异。画布裁剪框按左上原点计，不能越界。渲染为最近邻 CPU 诊断图。

| 操作 | 语义 |
|---|---|
| set | part、field、value。x/y 是 Iki 基础局部变换绝对值，Y 向上。opacity 为 0 到 1，order 为整数。 |
| shift | part、dx、dy 为最终画布像素增量，向右向下为正。可用 vertices 指定零基顶点索引列表。 |
| key | 在 shift 基础上增加 parameter、value。峰值处施加全量位移，到参数两端线性降为 0。峰值在端点时保留该端位移。多个校正叠加，邻近姿态也会改变。 |

一次 patch 必须含 1–128 个更改。工作副本通过验证后整体替换，成功返回方向、操作及各部件前后摘要。set 通过 Iki EditorDocument 的可逆命令执行。局部校正在 Iki 求值后进行，保留拓扑。批次、undo、redo 成功各增版本 1。撤销后再写会截断重做。save 返回 schema live2d-model-sdk/1 JSON，含原始模型、语义、PNG、操作历史及游标。open 重放恢复，未合并长历史。单进程版本保护不提供跨进程文件锁。

冲突为 VERSION_CONFLICT。参数错误为 UNKNOWN_PARAMETER、INVALID_KEY，索引错误为 INVALID_VERTEX，越界历史为 HISTORY_BOUNDARY。index 从 0 起，批内命令失败可定位。直接调用 change、render、exportModel 会抛异常。保存和导出由调用方控制，request 不触发文件写入。

## 0.2.0 转向

以下各行是按顺序发送的独立请求，假定当前版本为 0。turn 与局部修改可以组成同一原子批次，返回 turnDiff。describe 返回策略及告警。inspect 的 turnFeature 给出已启用策略使用的部件语义、中心和半径。

~~~json
{"op":"patch","base":0,"changes":[{"op":"turn","options":{"strategy":"styled","strength":0.7}}]}
{"op":"describe"}
{"op":"diagnose","pose":{"ParamAngleX":20,"ParamAngleY":-25,"ParamEyeROpen":0.01}}
{"op":"patch","base":1,"changes":[{"op":"turn","options":{"strategy":"tps"}}]}
{"op":"patch","base":2,"changes":[{"op":"turn","options":{"strategy":"iki"}}]}
~~~

每次 turn 完整替换策略选项。已有 shift 和 key 在转向之后叠加。set 直接修改基础变换，若改变部件位置需重新提交 turn 刷新锚点。启用过策略且源配置或历史仍含 turn 时保存为 live2d-model-sdk/2。0.2.0 可打开旧版 /1，旧版无法读取 /2。保存配置和历史，重开时重新生成几何和缓存。

- 左右以角色为准。非标准 ID 可在构造 Character 时给语义覆盖，或在 options.semantics 中按 ID 提供仅用于转向的覆盖，例如 {"part42":{"role":"eye","side":"left"}}。role 支持 face、eye、iris、lash、lash_closed、lash_smile、brow、nose、mouth、blush、ear、freckle。ignore 保留原绑定。头发、身体及未选中的部件沿用 Iki。
- options.axes 可覆盖 yaw、pitch、left、right，默认依次为 ParamAngleX、ParamAngleY、ParamEyeROpen、ParamEyeLOpen。正 X 向屏幕右，负 Y 低头，角度在 ±30 内，眼开度 0 到 1。需要正面实心脸、双眼和有效轴。虹膜必须由同侧眼白裁剪。未分层的闭眼线条不会自动生成。NO_CLOSED_STROKE 表示闭眼时眼白淡出，NO_NOSE 表示无单独鼻子，IKI_ONLY 表示该角色语义未参与面部转向。
- styled 的 strength 在 0 到 1 之间。0 会消除脸部转向位移，若需原绑定请选 iki。tps 的 pins 最多 96 个。at 是中性画布中心为原点、Y 向上的像素坐标，depth 是可选深度，yawDelta、pitchDelta 是对应正向 30 度时追加的二维像素位移，负向反号。与 shift 的 Y 方向相反。重复位置以最后一个为准，接近共线或过密可能导致病态拟合。
- 参数缺失、遮罩错误或锚点不可解时，批次返回 INVALID_TURN、原因和失败索引。直接调用 withTurn 会抛出带原因的异常。勿就地修改返回的 turn 或缓存数据，切换时请重新调用 API。
