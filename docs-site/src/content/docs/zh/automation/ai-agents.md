---
title: AI 智能体
description: 将 TFStudio 配置为 MCP 服务器，让 AI 助手读写镀膜设计、计算光谱并预览镀膜外观。使用交互模式时，可在批准连接后操作桌面窗口中打开的设计。
ribbonIcon: interactive
---

要将 TFStudio 用作模型上下文协议（MCP）服务器，请在 MCP 客户端中将桌面可执行文件的完整路径注册为命令，添加参数 `--mcp`，并选择 stdio 传输。服务器无需打开窗口。客户端通过 `tools/list` 获取可用工具，用于处理设计文件、计算和运行任务。可用 `--data` 加 TFStudio 数据文件夹路径来选择材料库。

如果客户端使用 `mcpServers` JSON 配置，请添加以下条目，并将路径替换为您使用的安装版或便携版可执行文件的路径：

```json
{
  "mcpServers": {
    "tfstudio": {
      "command": "C:\\Program Files\\TFStudio\\TFStudio.exe",
      "args": ["--mcp"]
    }
  }
}
```

要操作运行中的 TFStudio 窗口，请再添加 `--live`。在**优化**选项卡上打开**交互模式**，或在**设置 → 自动化**中启用监听并批准连接。这会增加六项工具，用于列出、读取、应用、选择、添加和删除设计。只有当打开的设计仍与客户端读取时的版本一致，才能应用修改。修改可一次撤销。点击**终止**即可结束访问。

## 通过 MCP 预览镀膜

将 `openDesign` 或 `newDesign` 返回的 `designId` 传给 `renderAppearance`。启用 `--live` 后，也可以用 `readAppDesign` 将已打开的设计复制到会话中。渲染使用该副本和传入的场景参数，不会更改模拟器窗口。

如果 Linux 上没有图形显示环境，请将 MCP 命令设为 `xvfb-run`，依次将 `-a`、TFStudio 可执行文件的完整路径和 `--mcp` 作为三个独立参数传入。调用 `listAppearanceCoatings` 和 `renderAppearance` 时，隐藏的 WebView 需要这个虚拟显示环境。

请将 `d1` 替换为会话中设计的 ID，将[渲染选项](/zh/automation/api-reference/#renderappearance--render_appearance)与 `designId` 放在同一层。下例仅显示 D65 照明下的反射光。

```json
{
  "designId": "d1",
  "width": 480,
  "height": 360,
  "illuminant": "D65",
  "sampleTiltDeg": 15,
  "reflectionOnly": true
}
```

省略 `path` 时，MCP 响应中直接包含 PNG 图像。若要保存文件，请传入 `.png` 文件的绝对路径，此时返回文件路径和渲染信息。仅在需要覆盖已有文件时设置 `overwrite: true`。

整个零件默认置于空气中。传入 `"exteriorMedium": "H2O"` 可模拟浸入水中的效果。设计中的入射介质和出射介质保持不变。

对于平板和透镜，`"assignments": {"rim":"ground"}` 仅将侧边设为磨砂面。对于 STEP 零件，请用 `stepPath` 指定绝对路径，并用 `assignments` 分配膜系，例如 `{"1":"front","2":"ground"}`。可通过 `listAppearanceCoatings` 查询内置膜系 ID。需要 CIE 颜色坐标时，请调用 `color`。

## 已记录的蒙特卡洛试验

调用 `sampleMonteCarlo` 并传入当前会话的 `designId`，即可对各膜层的误差进行一次抽样。结果包含试验次数、随机种子、设置和规格合格率。在抽样调用或 `jobStatus` 中传入 `values: true`，可读取每次试验的误差。

将抽样任务的 `jobId` 和光谱、电场或延迟的 `view` 传给 `monteCarloView`。省略 `trial` 或传入 `null` 可计算整组试验的统计量，传入从 1 开始的试验编号可获取该次试验的曲线。抽样与视图计算各有独立的任务 ID，可用于查询进度或停止任务。停止抽样后，已完成的试验会保留。每个视图均使用抽样时的设计和材料。

调用 `monteCarloTrialDesign`，传入抽样任务的 `jobId`、试验编号 `trial` 以及可选的 `name`，即可在会话中创建独立的设计。将新的 `designId` 传给 `saveDesign` 可写入文件，传给 `addAppDesign` 可将其添加到已连接的工程中。

## 镀膜设计技能

下载[镀膜设计技能](/skills/coating-design/SKILL.md)，在助手读取的技能目录下创建 `coating-design` 文件夹，再将 `SKILL.md` 放入其中。也可以从随应用提供的离线手册下载。该技能指导助手根据镀膜要求选择材料、精炼设计、检查规格、估算良率并保存设计。助手也可以调用 MCP 工具 `designMethod` 获取相同的流程。

独立脚本可使用 [Python API](/zh/automation/python/)。计算和文件选项见 [API 参考](/zh/automation/api-reference/)。
