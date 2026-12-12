---
title: Script Console
description: Run JavaScript and Python against the open design in TFStudio.
ribbonIcon: script-console
---

Open **Script Console** on the **Optimization** tab and select JavaScript or Python. **Open** loads a script into the editor. Click **Run** to execute it, and **Stop** to cancel the current run. Output appears below the editor.

JavaScript uses the Node.js runtime included with the desktop package. Python uses Python 3.8 or newer on your computer and the bundled `tfstudio` package. Select the interpreter under **Settings → Automation** if TFStudio does not find it or you want to use a specific virtual environment.

Both languages receive the `tf` object. `tf.design` holds the open design, or is empty when no design is open. A successful run applies its edits as one Undo step if the original design is still open and has the same revision. **Stop** discards the run's design changes.

```javascript
if (tf.design) {
    console.log(tf.design.name);
}
```

```python
if tf.design is not None:
    print(tf.design.name)
```

The working folder is the script's folder, or the TFStudio data folder for a new unsaved script. See the [API Reference](/automation/api-reference/) for methods and examples.
