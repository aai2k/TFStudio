---
title: 脚本控制台
description: 在 TFStudio 中对当前打开的设计运行 JavaScript 和 Python。
ribbonIcon: script-console
---

在**优化**选项卡上打开**脚本控制台**，选择 JavaScript 或 Python。**打开**将脚本载入编辑器。点击**运行**执行，点击**停止**取消当前运行。输出显示在编辑器下方。

JavaScript 使用桌面安装包自带的 Node.js。Python 使用本机的 Python 3.8 或更高版本，以及应用自带的 `tfstudio` 包。如果应用未找到解释器，或需要指定虚拟环境，请在**设置 → 自动化**中选择解释器。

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
