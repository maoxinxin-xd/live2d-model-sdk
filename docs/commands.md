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
