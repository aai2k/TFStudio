---
title: Python
description: Run TFStudio's Rust executable from a standalone Python program.
---

The existing `tfstudio` Python package starts a separate copy of `TFStudio.exe` without opening a window. Use it to open and save designs, edit layers, and run the calculations listed as available in the [API Reference](/automation/api-reference/).

## Set up the package

Use Python 3.8 or newer. From the `python` folder in the [JavaScript TFStudio source at the version used to check compatibility](https://github.com/aai2k/TFStudio/tree/7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9/python), run:

```powershell
python install.py
```

The installer writes `tfstudio.pth` into that Python's site-packages folder and prints its path. It points Python at the source folder, so keep that folder in place. Use your virtual environment's Python if you want to install there. Delete the `.pth` file to uninstall.

## Start the Rust executable

Give `TFStudio` the full path to the Rust executable built as described on the [home page](/). You can also put that path in `TFSTUDIO_EXE` and call `TFStudio()`. The Python package can discover a JavaScript installation on the same computer when neither is set.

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

The `with` block closes the server. If you keep the object outside a `with` block, call `tf.close()` when finished. Pass `data_dir=` to select a data folder containing `Materials`.

## Work with saved designs

`open_design()` reads a native TFStudio `.tfs` file into the Python program. Call `save()` to write your changes to disk. It refuses an existing file unless you pass `overwrite=True`. The [Design Import](/data-exchange/design-import/) window is the desktop route for TFCalc, Essential Macleod and OptiLayer design files.

```python
with TFStudio(exe=exe) as tf:
    design = tf.open_design("AR.tfs")
    design.layers[1].thickness += 5
    design.save("AR edited.tfs")
```

Layer thickness is in nm. The Design Editor and the Python layer list number layers from 1 next to the substrate. See the [API Reference](/automation/api-reference/) for file formats, option names, and file operations available in the Rust executable.

For pulse analysis from a measured spectrum, read the text file in Python and pass its rows to `design.set_pulse_spectrum(rows)`. Each row is `[wavelength_nm, intensity]` or `[wavelength_nm, intensity, phase_rad]`.

## Live access to the desktop window

Open **Interactive** on the desktop **Optimization** tab, or enable listening under **Settings → Automation** and approve the connection. Pass `live=True` to let your Python process reach that window.

```python
with TFStudio(exe=exe, live=True) as tf:
    design = tf.app.open_design()
    print(design.name)
```

Use `tf.app.designs()` to find another open project design. After editing the active design's copy, call `design.push()` to apply one Undo step. TFStudio refuses an apply if the active design or its revision changed since the read. Click **Terminate** in TFStudio to end live access. To run Python inside the app, use the [Script Console](/automation/script-console/).
