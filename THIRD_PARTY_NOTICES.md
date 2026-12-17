# 第三方声明

## 随源码和本地包保留的许可

- [Stretchy Studio](https://github.com/MangoLion/stretchystudio/blob/24a83a27ba43e43e9d2e3de5e33994594e6199c2/src/io/live2d/moc3writer.js) © 2026 Nguyen Phan，MIT。原始写入器的 Git blob 为 902c6a619cc52bd220aa45729a650e477573fd7b。仅对此 JS 文件做局部修改，见 [补丁](docs/writer.patch) 和 [上游完整许可](vendor/stretchy/LICENSE)。本项目增加的采样入口、声明和导出适配使用根 MIT 许可。上游注释引用 py-moc3 与 moc3ingbird 的格式说明，已保留引用。本项目未引入这两个项目的程序或运行库。
- [Iki](https://github.com/zeikar/iki/tree/35cad90ff65c917cfbc826eb9266c003216169ce) © 2026 Zeikar，MIT。通过 npm 使用 @ikijs/editor 0.47.0、@ikijs/engine 0.16.0 和 @ikijs/format 0.15.0，分别承担自动绑定与编辑、求值、模型结构解析。[原始许可](docs/IKI-LICENSE) 与三个包一致。

## 由 npm 单独安装

版本与完整性摘要见源码仓库的 package-lock.json。下表按锁文件归类。依赖保留自身条款，重新打包或分发依赖时请一并保留适用的版权和许可声明。

| 用途 | 依赖 | 许可 |
|---|---|---|
| PNG 编解码 | fast-png 6.4.0、iobuffer 5.4.0（Michaël Zasso）和 @types/pako | MIT |
| 压缩 | pako 2.1.0（Vitaly Puzrin、Andrei Tuputcyn 及 zlib 贡献者） | MIT AND Zlib |
| 测试读取器 | @doki-land/live2d-renderer、@doki-land/live2d-core 0.1.0 | CC0-1.0 |
| 开发工具 | TypeScript | Apache-2.0 |
| 开发工具 | tsx、esbuild 及其平台包、fsevents、Prettier、@types/node、undici-types | MIT |

## 可选外部程序与格式

- [PSD2Live](https://github.com/tsunehimatoi/psd2live/blob/af4c3c44cd5613006887266095a918f80c8925c3/README.en.md#license) 的应用、算法模块与 Cubism 导出目标适用 GPL-3.0，部分独立模块采用 MIT。Java 及其余组件依具体发行版另行授权。Node 适配器仅启动调用方指定的外部进程，不提供安装包。若要分发外部程序，请另行核对源代码提供、声明和其他义务。
- Live2D、Cubism 及相应商标属于各自权利人。Cubism Core 为专有软件，未包含在本项目内。可选验证脚本只应加载合法获得且可信的运行库，请遵守 [Live2D SDK 条款](https://www.live2d.com/en/sdk/license/)。开源许可不授予第三方软件、商标、素材或模型的使用权，也不表示官方认证。
