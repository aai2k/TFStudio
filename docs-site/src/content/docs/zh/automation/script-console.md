---
title: 脚本控制台
description: 在 TFStudio 脚本控制台中用 Python 或 JavaScript 读取和修改当前设计。了解如何选择 Python 解释器、使用代码补全、查看输出和撤销修改。
ribbonIcon: script-console
---

在**优化**选项卡上打开**脚本控制台**。新控制台默认使用 Python。选择 **JavaScript** 可切换语言。点击**打开**将脚本载入编辑器，控制台会根据文件扩展名选择语言。点击**运行**执行，点击**停止**取消当前运行。输出显示在编辑器下方。

JavaScript 在系统 WebView 的工作线程中运行，无需安装 Node.js 即可离线执行脚本。Python 使用本机的 Python 3.8 或更高版本，以及应用自带的 `tfstudio` 包。如果应用未找到解释器，或需要指定虚拟环境，请在**设置 → 自动化**中选择解释器。

**仅运行可信的脚本和软件包。** 它们可以读取环境变量，也可以读取、覆盖或删除本地文件。停止或撤销操作都无法还原文件。

两种语言均可使用 `tf` 对象。`tf.design` 是当前打开的设计。没有打开设计时，该值为空。脚本成功运行且原设计仍打开、版本未变化时，其修改作为一次操作应用，可一次撤销。**停止**会丢弃此次运行对设计的修改。

```javascript
if (tf.design) {
    console.log(tf.design.name);
}
```

```python
if tf.design is not None:
    print(tf.design.name)
```

工作文件夹为脚本所在文件夹。新脚本尚未保存时，使用 TFStudio 数据文件夹。方法和示例见 [API 参考](/zh/automation/api-reference/)。

## 代码补全

输入 `tf.` 查看可用的调用，输入 `tf.design.` 查看当前设计的属性和方法。按 **Ctrl+Space** 可重新打开列表，用方向键选择名称，按 **Enter** 插入。按 **Esc** 关闭提示，按 **Ctrl+Enter** 运行脚本。

在 Python 中输入 `d = tf.design`，或在 JavaScript 中输入 `const d = tf.design;`。在下一行输入 `d.spectrum(` 即可查看参数和默认值。在 Python 中，输入两个波长后，再输入逗号和 `st` 即可补全为 `step=`。在 JavaScript 中，在选项对象内输入 `st` 即可补全为 `step: `。

编辑器根据内置 API 和脚本文本提供离线提示，无需运行代码。它可以识别简单的赋值，但无法推断所有变量的类型，也不会检查已安装的软件包。

## JavaScript 文件和软件包

使用 `require('fs')` 或 `require('fs/promises')` 读写文本和二进制文件。控制台支持 `Buffer`、类型化数组、路径处理以及 `os`、`util`、`crypto` 和 `process` 中的常用功能。使用 `await` 等待异步文件操作完成后再结束脚本。

如需在多个脚本间共享代码，请将 CommonJS 模块 `scan.js` 放在已保存的脚本旁，用 `require('./scan')` 加载。也可以指定完整文件名加载 `.cjs` 和 JSON 文件。若要使用 `require('my-package')`，请将相应的包放在本地 `node_modules` 文件夹中。请选择以简单的 `main` 字段或 `index.js` 为入口的 CommonJS 包。每次运行都会重新建立模块缓存，上次运行对 `process.env` 的修改不会保留。

控制台不支持 ES 模块、包的 `exports` 映射、原生扩展、子进程、Node 网络模块、流和文件描述符。如需这些功能，请用 Node.js 单独运行程序。

外部 Node.js 程序可以用 `--api` 参数启动 TFStudio，从标准输出读取初始响应中的可用调用列表，再通过标准输入逐行发送请求。例如，发送 `{"id":1,"call":"newDesign","args":[{"name":"Mirror"}]}` 后，响应的 `result` 字段中会包含新建的设计。控制台提供的 `tf` 对象只能在 TFStudio 内部使用。
