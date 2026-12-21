---
title: AI Agents
description: Set up TFStudio as an MCP server for an AI assistant. Edit coatings and run calculations in a background process or in the open desktop window.
ribbonIcon: interactive
---

To use TFStudio as a Model Context Protocol (MCP) server, register the full path to the desktop executable as a command in your MCP client. Use the argument `--mcp` and stdio transport. The server starts without a window. The client discovers the available tools for design files, calculations and jobs through `tools/list`. Use `--data` followed by a TFStudio data folder to select its material catalogs.

If your client uses an `mcpServers` JSON configuration, add an entry like this and substitute the path to your installed or portable executable:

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

To work with a running TFStudio window, add `--live` to the MCP arguments. Open **Interactive** on the **Optimization** tab or enable listening under **Settings → Automation** and approve the connection. This adds six tools for listing, reading, applying, selecting, adding and deleting designs. Applying to an open design is one Undo step and requires that the design still has the revision the client read. Click **Terminate** to end access.

## Preview a coating with MCP

Give `renderAppearance` the `designId` from `openDesign` or `newDesign`. With `--live`, use `readAppDesign` to copy an open design into the session. Rendering uses that copy and the supplied scene options. It leaves the simulator window unchanged.

On Linux without a display, use `xvfb-run` as the MCP command and pass `-a`, the full path to TFStudio and `--mcp` as separate arguments. The hidden WebView needs this virtual display for `listAppearanceCoatings` and `renderAppearance`.

Replace `d1` with the session ID and pass the [render options](/automation/api-reference/#renderappearance--render_appearance) alongside `designId`. For example, these arguments show only the reflected light under D65.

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

Omit `path` to receive the PNG image in the MCP response. To save a file, supply an absolute `.png` path. The response then gives the path and render metadata. Set `overwrite: true` only to replace an existing file.

The entire part is in air by default. Pass `"exteriorMedium": "H2O"` to immerse it in water. The design keeps its original incident and exit media.

For a plate or lens, `"assignments": {"rim":"ground"}` gives just the edge a ground finish. For a STEP part, supply an absolute `stepPath` and set `assignments` to a map such as `{"1":"front","2":"ground"}`. Use `listAppearanceCoatings` to find built-in coating IDs. For numerical CIE coordinates, call `color`.

## Recorded Monte Carlo trials

Call `sampleMonteCarlo` with a session `designId` to record layer errors once. The result gives the trial count, seed, settings and specification yield. To read every trial's errors, pass `values: true` to the sampling call or to `jobStatus`.

Pass the sampling `jobId` to `monteCarloView` with a spectrum, field or delay `view`. Omit `trial` or pass `null` for the whole run, or give a trial number starting at 1 for its curve. Sampling and evaluation each have their own job ID for progress and stopping. A stopped sampling job keeps the trials it completed. Each view uses the design and materials as they were when the sample was drawn.

Call `monteCarloTrialDesign` with the sampling `jobId`, a `trial` number and an optional `name` to create an independent design in the session. Use its new `designId` with `saveDesign` to write a file, or with `addAppDesign` to add it to a connected project.

## Coating Design skill

Download the [Coating Design skill](/skills/coating-design/SKILL.md) and put `SKILL.md` in a `coating-design` folder in the skills directory your assistant reads. The download also works from the bundled manual. The skill guides the assistant from the coating requirement through material selection, refinement, specification checks, yield and saving the design. An assistant can get the same workflow from the MCP tool `designMethod`.

For a standalone script, use the [Python API](/automation/python/). See the [API Reference](/automation/api-reference/) for the calculation and file options.
