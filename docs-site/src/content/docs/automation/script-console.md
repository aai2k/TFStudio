---
title: Script Console
description: Run Python or JavaScript on the open coating design in TFStudio. Use code suggestions to find API calls, calculate spectra and edit layers.
ribbonIcon: script-console
---

Open **Script Console** on the **Optimization** tab. A new console starts in Python. Select **JavaScript** to switch languages. **Open** loads a script and selects the language from its file extension. Click **Run** to execute it, and **Stop** to cancel the current run. Output appears below the editor.

JavaScript runs in a worker in the system WebView. You can run scripts offline without installing Node.js. Python uses Python 3.8 or newer on your computer and the bundled `tfstudio` package. Select the interpreter under **Settings → Automation** if TFStudio does not find it or you want to use a specific virtual environment.

**Run only scripts and packages you trust.** They can read environment variables and read, overwrite or delete local files. Stop and Undo cannot reverse file changes.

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

## Code suggestions

Type `tf.` to see the available calls, or `tf.design.` to see what you can do with the open design. Press **Ctrl+Space** to reopen the list, use the arrow keys to select a name and press **Enter** to insert it. **Escape** dismisses suggestions. **Ctrl+Enter** runs the script.

Try `d = tf.design` in Python or `const d = tf.design;` in JavaScript. On the next line, type `d.spectrum(` to see its parameters and defaults. In Python, type `st` after the two wavelengths to complete `step=`. In JavaScript, type `st` inside the options object to complete `step: `.

Suggestions use the bundled API and the text of the script. They work offline without running your code. The editor follows simple assignments but cannot infer every variable's type or inspect installed packages.

## JavaScript files and packages

Use `require('fs')` or `require('fs/promises')` for text and binary files. The console supports `Buffer`, typed arrays, paths and common functions from `os`, `util`, `crypto` and `process`. Use `await` so file operations finish before the script ends.

To share code between scripts, put a CommonJS helper named `scan.js` beside a saved script and load it with `require('./scan')`. You can also load `.cjs` and JSON files by name. For `require('my-package')`, put the package in a local `node_modules` folder. Choose a CommonJS package with a simple `main` entry or `index.js`. Each run starts with a fresh module cache and discards any changes to `process.env` from the last run.

The console does not support ES modules, package `exports` maps, native add-ons, child processes, Node networking modules, streams or file descriptors. If you need those features, run your program separately with Node.js.

An external Node program can start TFStudio with `--api`, read the initial list of calls from standard output, then send one request per line on standard input. For example, `{"id":1,"call":"newDesign","args":[{"name":"Mirror"}]}` returns a new design in the reply's `result` field. The console's `tf` object is available only inside TFStudio.
