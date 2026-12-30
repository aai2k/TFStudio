---
title: Script Console
description: Run the built-in Python and JavaScript examples in TFStudio, print R and T for the open design, and save your own scripts in the library.
ribbonIcon: script-console
---

Open **Script Console** on the **Optimization** tab. Select a script to load its code into the editor. Click **Run** or press **Ctrl+Enter** to execute it. Output appears below the editor. Click **Stop** to cancel a run.

<!-- shot: script-console | Single-layer AR (MgF₂ on BK7), search 550, run the Python R/T at 550 nm example -->
![Script Console with Python and JavaScript search results and the Python example reporting R = 1.247% and T = 98.753% at 550 nm for a single MgF₂ layer on BK7.](/screenshots/script-console.png)

Python scripts use your Python 3.8 or newer interpreter and the bundled `tfstudio` package. Choose an interpreter under **Preferences → Automation**. JavaScript runs offline in a worker in the system WebView without Node.js.

**Run only scripts and packages you trust.** They can read environment variables and read, overwrite or delete local files. Stop and Undo cannot reverse file changes.

## Library

Use **Library** to show or hide the sidebar. Under **Built-in**, expand **Python** or **JavaScript** to see the same 13 read-only examples in either language. Click a section heading to collapse it. **Python** starts expanded.

To read reflectance and transmittance for an open design, try this example.

1. Search for `550` and select **R/T at 550 nm** under **Python**. Click **Run** to print both values as percentages.
2. Click **Copy to My Scripts**, type a name in the list and press **Enter**. Change both calls to `.at(550)` to `.at(600)`. Leave the 400 to 700 nm spectrum range in place.
3. Click **Save**, then **Run**. Open a different design and run the same script to read its values at 600 nm.

**Material n and k** reads the film indices at 550 nm from the design, including embedded materials. **Thicken a copy** increases unlocked layer thicknesses by 2% and compares mean reflectance with the original. It changes the front coating unless only the back is coated. On a symmetric design the back follows the front. The open design stays unchanged.

**AR limit plot** works without a design. The script calculates the [Antireflection Limit](/analysis/antireflection-limit/) estimates directly and prints a table. An asterisk marks extrapolated Willey values. To change the band or indices, edit the values at the top of a copy.

For an interactive plot, install Matplotlib with a GUI backend in the Python environment selected under **Preferences → Automation**. Close the plot window to finish the run. Without an interactive backend, Python saves a temporary SVG and prints its path in **Output**. JavaScript always uses SVG.

### My Scripts

In the desktop app, **My Scripts** lists the `.py` and `.js` files in the `Scripts` subfolder of your TFStudio data folder. Click **Scripts folder** beside **Open** to see it in your file manager. In a narrow window, look for the folder icon. The button also works when the library is hidden.

While the list is visible, it updates automatically when you add, rename or delete files outside TFStudio. The code in the editor stays as it is.

Switch scripts or open an example without a prompt. **My Scripts** keeps your edits and marks each unsaved script with a dot. **Save** updates only the active script.

These shortcuts apply while the Script Console has focus.

| Shortcut | Action |
| --- | --- |
| **Ctrl+N** | **New script** opens a filename field in **My Scripts**, just like the file icon with a plus sign. |
| **Ctrl+O** | **Open** loads a script from disk. |
| **Ctrl+S** | **Save** updates an existing file in place. For a new draft, type a filename in **My Scripts**. |
| **Ctrl+Shift+S** | **Save as** lets you name a copy in **My Scripts**. |
| **Ctrl+mouse wheel** | Change the font size over the code editor. Use **Command** on macOS. |
| **Ctrl+0** | Reset the code font size to 12 px (**Command+0** on macOS). |

Type names directly in the list, including when you use **Copy to My Scripts**. New scripts default to `.py`. Use `.js` for JavaScript. Press **Enter** to create and open the file or **Escape** to cancel.

As in Project Explorer, hover over a file to see its action buttons or right-click it for the menu.

- Choose **Rename** or press **F2** to edit the name in place. The extension stays the same.
- **Duplicate** creates a copy. Confirming **Delete** removes the file from disk and discards its unsaved edits.
- Choose **Open in File Manager** to locate the file. On Windows, choose **Open in File Explorer**.

## The open design

Both languages receive the `tf` object. `tf.design` holds the open design, or is empty when no design is open. A successful run applies its edits as one Undo step if the original design is still open and has the same revision. **Stop** discards the run's design changes.

```python
if tf.design is not None:
    print(tf.design.name)
```

```javascript
if (tf.design) {
    console.log(tf.design.name);
}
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
