<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)"
          srcset="assets/banner-on-dark.png">
  <img width="320" alt="TFStudio"
       src="assets/banner-on-light.png" />
</picture>

**用于光学薄膜设计、分析和优化的开源软件**

[![MIT 许可证](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![最新版本](https://img.shields.io/github/v/release/aai2k/TFStudio?label=release)](https://github.com/aai2k/TFStudio/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/aai2k/TFStudio/total?label=downloads&color=informational)](https://github.com/aai2k/TFStudio/releases)
![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20Linux%20x64%20%7C%20macOS-2ea44f)
[![测试覆盖率](https://codecov.io/gh/aai2k/TFStudio/branch/main/graph/badge.svg)](https://codecov.io/gh/aai2k/TFStudio)
[![Maintainability](https://qlty.sh/gh/aai2k/projects/TFStudio/maintainability.svg)](https://qlty.sh/gh/aai2k/projects/TFStudio)
[![TFStudio DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.21196149.svg)](https://doi.org/10.5281/zenodo.21196149)

**[官网](https://tfstudio.xyz/zh/)** · **[教程](https://tfstudio.xyz/blog)** · **[在线演示](https://tfstudio.xyz/demo/)** · **[文档](https://docs.tfstudio.xyz)** · **[API](https://docs.tfstudio.xyz/zh/automation/api-reference/)** · **[下载](https://github.com/aai2k/TFStudio/releases)**

[English](./README.md) · **简体中文** · [Italiano](./README.it.md)

**软件界面现已支持简体中文。**

</div>

> **TFStudio 2.2.0 是首个 Rust/Tauri 版本。** [2.1.0](https://github.com/aai2k/TFStudio/releases/tag/2.1.0) 是最后一个 Electron 版本，源码位于 [`js-legacy`](https://github.com/aai2k/TFStudio/tree/js-legacy) 分支。

![TFStudio 主界面](assets/screenshot-zh.png)

## TFStudio 是什么？

TFStudio 是一款用于**光学薄膜**设计与分析的桌面软件，适用于增透膜、高反射膜、分光膜、带通滤光片、截止滤光片等各类膜系。它提供光学计算引擎、优化与自动合成算法，以及分析工具集，整合在一个可停靠的多窗口界面中。

此版本使用 Rust 光学计算引擎，界面由 React 和 TypeScript 编写，通过 Tauri 运行。从 Electron 版切换前，请保存并备份设计文件与材料库。

> ⚠️ **声明：** TFStudio 为独立开发的软件。在将设计结果投入实际镀膜生产之前，请务必用您自己的计算和实测数据加以验证。

## 主要功能

**设计与计算**
- 传输矩阵法（TMM），支持吸收和色散介质中的 s 偏振和 p 偏振计算
- 完整系统建模：正面膜系、基底（含吸收）与背面膜系，并计入基底内部的非相干多次反射
- 可单独设计正面膜系、背面膜系，或两面同时设计，背面可设为正面的镜像；每个窗口可只评估一面，也可评估整个元件
- 照明锥平均：会聚或发散光束，锥内强度分布可选均匀、朗伯或表格
- 反射率 / 透射率 / 吸收率光谱（可按百分比、分贝或光密度显示）、颜色计算、积分评价指标
- 膜层编辑器支持物理厚度、光学厚度、四分之一波长与全波长厚度的同步表示
- **堆栈公式：** 由 `(HL)^4 H` 这样的公式生成整个膜系
- **规格说明：** 将设计要求表述为实时的 PASS/FAIL 检查，一键转为评价函数行，并作为蒙特卡罗良率分析的合格判据
- **镀膜库：** 将镀膜连同基底、入射介质、波段与角度保存为可复用的膜系；内置起始设计与你自己的镀膜并列，可放到设计的任一表面

**优化与自动合成**
- 精炼方法包括带边界约束的序列二次规划（SQP）、阻尼最小二乘法（DLS / Levenberg–Marquardt）、共轭梯度法、牛顿法、信赖域牛顿法、牛顿共轭梯度法、DLS 多起点、差分进化与模拟退火。可依次尝试各方法并保留最佳结果。梯度类方法在适用时使用解析导数。
- **针式优化（needle）**与**逐步演化（gradual evolution）**自动合成，可从零开始自动插入膜层
- 针对膜层数本身的结构优化
- 在多个环境下进行精炼和自动合成，包括材料替换和温度变化
- **滤光片设计向导：** 通过几个引导步骤构建多腔法布里-珀罗带通与陷波原型（DWDM、LWDM），支持正入射与斜入射
- **边缘滤光片：** 寻找非偏振边缘滤光片，其 s 与 p 的边缘在入射角下重合
- 灵活的评价函数：光谱目标值、斜坡目标、波段平均、最差值操作数、厚度约束，以及每行可设的搜索步长（最细 0.001 nm），用于窄峰与窄通带
- 可将膜系拟合到导入的实测光谱，该拟合作为评价函数中的一行参与优化
- **变分器：** 逐层厚度与基底厚度滑块，所有打开的窗口实时跟随；另可调节各材料的 n 与 k
- **设计清理器：** 合并相邻同材料层并移除极薄层，然后可选地重新精炼
- 桌面版传输矩阵内核以 Rust 运行。自动合成可用多个线程评估独立候选。

![在评价函数向导中设定宽带增透目标，然后由逐步演化从裸基底生成 8 层膜系](https://raw.githubusercontent.com/aai2k/TFStudio/7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9/assets/gradual-evolution-bbar-zh.gif)

![在曲线图上绘制 50% 透射率目标，然后由精炼将 8 层膜系优化到目标上](assets/draw-target-refine-zh.gif)

**分析窗口**
- 光学性能计算、波长与角度映射图、导纳图、电场分布、群延迟与群延迟色散（GD / GDD）、体材料色散、椭偏参数、颜色计算、折射率剖面、膜层厚度图
- **绘图引擎：** 自定义多曲线图，或将任一物理量在两个扫描变量上映射为热图或 3D 曲面
- **脉冲分析：** 高斯、sech² 或超高斯脉冲，或带相位的实测光谱，在膜层上反射或透过膜层（可设反射次数），与同一光谱的傅里叶变换极限脉冲对比，给出输出脉宽、峰值、延迟与残余 GDD
- 容差与工艺分析：蒙特卡罗误差分析、膜层灵敏度、折射率不均匀性、粗糙度与散射、系统性偏差
- **应力：** 由各材料的力学常数计算逐层薄膜应力（含热应力项）、镀膜在基底上留下的弯曲，以及膜系距离开裂或脱层还有多远；`STR` 评价函数操作数可将薄膜合力平衡为零，使工件保持平整

<details>
<summary>入射角曲面示例</summary>

![在堆栈公式中输入四分之一波长高反射膜，然后以 3D 曲面显示其反射率随波长与入射角的变化](https://raw.githubusercontent.com/aai2k/TFStudio/7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9/assets/mirror-angle-map-zh.gif)

</details>

**材料**
- 内置材料库：Sellmeier 玻璃按原始文献与 Schott 数据手册写入，表格型薄膜与金属材料由 [refractiveindex.info](https://refractiveindex.info) 数据库生成（CC0 公有领域）
- 色散模型：Zemax 色散公式、通用 Sellmeier 与 Cauchy、OptiLayer 的 Schott、Hartmann 与 Drude 形式、refractiveindex.info 公式，以及表格型 n,k；复折射率约定明确
- 支持从 Zemax AGF、TFCalc、Essential Macleod 与 OptiLayer 文件导入材料库，并内置 refractiveindex.info 浏览器
- 随软件附带 Schott 玻璃库、镀膜材料库与基底材料库，以及 refractiveindex.info 数据库的离线副本，浏览器无需联网即可使用

![材料浏览器](assets/screenshot-cn-material.png)

**实测数据**
- 支持导入实测的反射率 / 透射率 / 吸收率光谱，以及椭偏参数 Ψ 与 Δ，并叠加显示在计算曲线上
- 可读取各种常见排布的分隔文本（包括 PerkinElmer、Shimadzu、Cary 与 Filmetrics 的导出文件）、JCAMP-DX，以及 Woollam 与 Accurion 椭偏仪的导出文件
- **曲线编辑器：** 在应用之前输入、粘贴或修正曲线的数据点
- **n,k 表征：** 由实测的透射率与反射率，或由一组 Ψ 与 Δ，反演薄膜的折射率、消光系数与厚度，结果可保存为材料
- 将设计拟合到实测的 Ψ 与 Δ：曲线转为评价函数目标，交由精炼求解
- 实测或计算曲线可按纳米、微米或波数导出，数值可用小数或百分比表示

**镀膜工艺**
- 镀膜与监控过程仿真（宽带光学监控与单色光监控）
- 监控工作表：逐层给出监控波长与监控片分配，并在开镀前标出无法精确截止的膜层
- 工艺导出
- 与镜头设计软件双向交换膜系：Zemax OpticStudio `COATING.DAT` 与 CODE V MULTILAYER `.seq` / `.mul`
- 设计导入：TFCalc（`.tfd`）、Essential Macleod（`.dds`）与 OptiLayer（`.dsg`），材料自动与你的材料目录对应
- **报告：** 由区块为一个或多个设计组装文档，保存为 PDF 或单个 HTML 文件

**脚本、Python 与 AI 助手**
- **[脚本控制台](https://docs.tfstudio.xyz/zh/automation/script-console/)** 可对打开的设计运行 JavaScript 或 Python 脚本。JavaScript 使用系统 WebView，支持部分 Node.js API。Python 使用本机的 Python 3.8 或更新版本。
- **Python 包：** 在你自己的 Python 程序中构建、计算、精炼与合成设计，可独立运行，也可作用于 TFStudio 中打开的设计
- **AI 助手：** 以 `--mcp` 启动时，TFStudio 让 Claude 等助手打开、构建、计算、精炼、合成并保存设计；以 `--mcp --live` 启动并点击 **交互** 后，助手可直接修改打开的设计，每次修改都可用 Ctrl+Z 撤销
- API 给出与各窗口相同的数值，覆盖大部分分析窗口、规格说明检查与良率、容差分析、监控工作表、实测数据与膜系交换：参见 [API 参考](https://docs.tfstudio.xyz/zh/automation/api-reference/)、[Python](https://docs.tfstudio.xyz/zh/automation/python/) 与 [AI 助手（MCP）](https://docs.tfstudio.xyz/zh/automation/ai-agents/)

**平台**
- 基于 Tauri、React 和 TypeScript 的桌面应用
- 选项卡式功能区，并带有可按名称查找任意工具的搜索框
- 窗口既可停靠，也可拖出布局放到第二台显示器上
- 界面支持英文、俄文、中文与意大利文

## 科学依据

H. A. Macleod 的《Thin-Film Optical Filters》（第 5 版）是 TFStudio 光学模型和薄膜设计方法的主要参考书。

- **数值针式合成：** Sullivan & Dobrowolski, *Appl. Opt.* **35**, 5484 (1996)；Tikhonravov et al., *Appl. Opt.* **35**, 5493 (1996)
- **逐步演化法：** Tikhonravov et al. (2007)
- 多层膜的色散可参考 Birge 和 Kärtner，*Appl. Opt.* **45**, 1478 (2006)。
- **薄膜应力、基底弯曲与失效判据：** Klokholm, *IBM J. Res. Dev.* **31**, 585 (1987)；Suhir, *J. Appl. Phys.* **88**, 2363 (2000)；Klein, *J. Appl. Phys.* **88**, 5487 (2000) 与 *Opt. Eng.* **40**, 1115 (2001)

TFStudio 使用 Rust 的 `tmmcore` 库进行薄膜光学计算。[crates.io 上的 `tmmcore`](https://crates.io/crates/tmmcore)

## 平台与下载

在 [**Releases**](https://github.com/aai2k/TFStudio/releases) 页面下载 TFStudio。

从 2.1.0 升级时，请先保存打开的设计，再关闭旧版。新版会打开已保存的文件，未保存的修改只能在 2.1.0 的会话中找回。

### Windows x64

需要 Windows 10 或更新版本，以及 Microsoft Edge WebView2。

- **安装版：** 运行 `*-setup.exe`。
- **便携版：** 在可写目录中运行 `TFStudio-*-Portable.exe`。升级已有的便携版时，将新程序放在原有 `AppData` 文件夹旁，即可沿用原来的设置。
- **Windows 7 和 8.1：** 使用 [TFStudio 2.1.0](https://github.com/aai2k/TFStudio/releases/tag/2.1.0) 的 Win7 安装版或便携版。

### Linux x64

**Debian 软件包**适用于 Ubuntu 24.04。安装后可在应用程序菜单中启动 TFStudio。

```bash
sudo apt install ./TFStudio_*_amd64.deb
```

<details>
<summary>运行 AppImage</summary>

从 [GitHub Releases](https://github.com/aai2k/TFStudio/releases/latest) 下载 `.AppImage` 文件，在下载目录中运行以下命令。

```bash
chmod +x TFStudio_*_amd64.AppImage
./TFStudio_*_amd64.AppImage
```

</details>

<details>
<summary>安装 Flatpak 软件包</summary>

打开 [Flatpak 安装文件](https://aai2k.github.io/tfstudio-flatpak/tfstudio.flatpakref)，即可通过软件管理器接收更新。也可以从 GitHub Releases 下载 `.flatpak` 文件并安装。

```bash
flatpak install --user ./TFStudio-*-x86_64.flatpak
flatpak run xyz.tfstudio.TFStudio
```

</details>

如果 Linux 上没有图形显示环境，请用 Xvfb 运行需要渲染外观图像或列出内置膜系的脚本，例如 `xvfb-run -a python3 render.py`。其他 API 计算可在无显示环境下运行。

### macOS

macOS 支持仍处于实验阶段。使用 WebView 执行脚本和渲染外观的功能尚未在 Mac 上测试。如遇问题，可以[提交 Issue](https://github.com/aai2k/TFStudio/issues)。

[在线演示](https://tfstudio.xyz/demo/)提供可编辑的示例设计和光谱计算。

## 从源码构建

请安装 Git、[Node.js](https://nodejs.org/en/download) 和 npm，并通过 [rustup](https://rustup.rs/) 安装 Rust。我们使用 Rust 1.100.0 和 Node.js 24.18.0 进行测试。安装完成后，运行 TFStudio 和使用 JavaScript 脚本控制台均无需 Node.js。

- **Windows x64** 安装 Visual Studio C++ Build Tools、Windows SDK 和 WebView2。
- **Linux x64** 按照 [Ubuntu、Arch Linux 或 CachyOS 的说明](./CONTRIBUTING.md#linux-x64)安装 WebKitGTK 4.1 和编译工具。其他发行版请参阅 [Tauri 的 Linux 环境要求](https://v2.tauri.app/start/prerequisites/#linux)。
- **macOS** 安装 [Xcode 命令行工具](https://v2.tauri.app/start/prerequisites/#macos)。

克隆仓库并以开发模式启动 TFStudio。

```bash
git clone https://github.com/aai2k/TFStudio.git
cd TFStudio
npm --prefix app ci
npm --prefix app run tauri dev
```

<details>
<summary>构建发布版可执行文件</summary>

```bash
npm --prefix app ci
npm --prefix docs-site ci
npm --prefix app run tauri build -- --no-bundle -- --locked
```

可执行文件位于 `target/release/` 目录下。Windows 版为 `TFStudio.exe`，Linux 版为 `tfstudio`，macOS 版为 `TFStudio`。制作安装程序和发行包的步骤见[贡献指南](./CONTRIBUTING.md#building-packages)。

</details>

用户文档位于 [docs.tfstudio.xyz](https://docs.tfstudio.xyz)，源码位于 [`docs-site/`](./docs-site)。

## 引用 TFStudio

如果 TFStudio 对您的工作有所帮助，欢迎使用适用于所有版本的[项目 DOI](https://doi.org/10.5281/zenodo.21196149) 引用。引用信息见 [`CITATION.cff`](./CITATION.cff)。

## 参与贡献

欢迎提交 issue 与 pull request。由于 TFStudio 是一款科学计算工具，涉及光学引擎的贡献需满足物理正确性要求：注明文献出处、与参考结果对比验证、并补充测试。提交 pull request 前请先阅读 [**CONTRIBUTING.md**](./CONTRIBUTING.md)。

[支持 TFStudio](https://tfstudio.xyz/zh/support/)：欢迎自愿捐赠。

## 许可证

采用 [MIT 许可证](./LICENSE)。© 2026 Andrey Achapovsky。

外观模拟器使用 **occt-import-js**（GNU LGPL 2.1）和 **Open CASCADE Technology**（GNU LGPL 2.1，附 Open CASCADE 例外条款）导入 STEP 文件。[随附的 STEP 导入许可声明](./app/src/features/coatingAppearance/cadNotices.txt)列出了许可证全文、例外条款以及对应的源代码版本。

## 作者

**Andrey Achapovsky：** [ORCID 0009-0005-1497-6279](https://orcid.org/0009-0005-1497-6279)

## 致谢

- 感谢 [@imyu37](https://github.com/imyu37) 和 [@anupamme](https://github.com/anupamme) 对 JavaScript 版本的贡献。[JavaScript 提交记录](https://github.com/aai2k/TFStudio/commits/js-legacy/)。
- 材料数据来源于 [refractiveindex.info](https://refractiveindex.info) 数据库（CC0，公有领域）。
- 基于 [Tauri](https://tauri.app/)、[React](https://react.dev/)、[Apache ECharts](https://echarts.apache.org/zh/index.html) 与 [KaTeX](https://katex.org/) 构建。
