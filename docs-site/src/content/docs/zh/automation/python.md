---
title: Python
description: 配置 tfstudio Python 客户端，启动独立的 Rust 进程，读写镀膜设计、修改膜层并运行光学计算。也可在 Python 程序中连接已打开的桌面窗口。
ribbonIcon: script-console
head:
  - tag: title
    content: 用 Python 编写光学薄膜设计脚本 | TFStudio 文档
---

现有的 `tfstudio` Python 包会启动独立的 `TFStudio.exe` 进程，无需打开窗口。可以用它打开和保存设计、编辑膜层，并运行 [API 参考](/zh/automation/api-reference/) 中标为可用的计算。

## 设置 Python 客户端

使用 Python 3.8 或更高版本。从 [TFStudio 发布页面](https://github.com/aai2k/TFStudio/releases)下载与可执行文件版本一致的源码压缩包，或检出相应的 Git 标签。在源码根目录打开终端，将随附的 Python 客户端目录加入 Python 搜索路径。

```powershell
$client = (Resolve-Path 'app/src-tauri/script-runtime/source/python').Path
$env:PYTHONPATH = if ($env:PYTHONPATH) { "$client;$env:PYTHONPATH" } else { $client }
```

在 Linux 上，运行以下命令。

```bash
export PYTHONPATH="$PWD/app/src-tauri/script-runtime/source/python${PYTHONPATH:+:$PYTHONPATH}"
```

在同一终端中用 Python 运行脚本。该客户端支持批量测量，仅依赖 Python 标准库。

## 启动 Rust 可执行文件

将安装版、便携版或自行构建的可执行文件的完整路径传给 `TFStudio`。也可以将该路径设为 `TFSTUDIO_EXE` 环境变量，再调用 `TFStudio()`。对于在 Linux 上本地构建的版本，请在下方示例中使用 `target/release/tfstudio`。

```python
from pathlib import Path
from tfstudio import TFStudio

exe = Path("target/release/TFStudio.exe").resolve()

with TFStudio(exe=exe) as tf:
    design = tf.new_design(name="Mirror")
    design.stack("(HL)^6 H")
    spectrum = design.spectrum(450, 650, step=10, angles=[0, 45])
    print(spectrum.wavelength)
```

退出 `with` 块时，服务器会关闭。如果在 `with` 块外使用该对象，请在用完后调用 `tf.close()`。用 `data_dir=` 可指定含有 `Materials` 的数据文件夹。

## 处理已保存的设计

`open_design()` 把 TFStudio 的原生 `.tfs` 文件读入 Python 程序。调用 `save()` 将修改写入磁盘。只有传入 `overwrite=True` 才能覆盖已有文件。可在桌面的[设计导入](/zh/data-exchange/design-import/)窗口中导入 TFCalc、Essential Macleod 和 OptiLayer 的设计文件。

```python
with TFStudio(exe=exe) as tf:
    design = tf.open_design("AR.tfs")
    design.layers[1].thickness += 5
    design.save("AR edited.tfs")
```

膜层厚度以 nm 为单位。设计编辑器和 Python 膜层列表均从靠近基底的第 1 层开始编号。Rust 可执行文件支持的文件格式、选项名称和文件操作见 [API 参考](/zh/automation/api-reference/)。

使用实测光谱进行脉冲分析时，先在 Python 中读取文本文件，再将数据行传给 `design.set_pulse_spectrum(rows)`。每行为 `[wavelength_nm, intensity]` 或 `[wavelength_nm, intensity, phase_rad]`。

## 与桌面窗口交互

在桌面的**优化**选项卡上打开**交互模式**，或在**设置 → 自动化**中启用监听并批准连接。传入 `live=True` 即可从 Python 访问该窗口。

```python
with TFStudio(exe=exe, live=True) as tf:
    design = tf.app.open_design()
    print(design.name)
```

可通过 `tf.app.designs()` 查找项目中的其他设计。编辑当前设计的副本后，调用 `design.push()` 应用修改，修改可一次撤销。若读取后切换了当前设计，或设计版本已变化，TFStudio 会拒绝应用。点击 TFStudio 中的**终止**即可结束访问。如需在应用内运行 Python，请使用[脚本控制台](/zh/automation/script-console/)。
