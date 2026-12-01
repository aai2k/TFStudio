---
title: AI Agents
description: Connect an AI assistant to TFStudio over MCP to design and check optical coatings.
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

## Coating Design skill

Download the [Coating Design skill](/skills/coating-design/SKILL.md) and put `SKILL.md` in a `coating-design` folder in the skills directory your assistant reads. The download also works from the bundled manual. The skill guides the assistant from the coating requirement through material selection, refinement, specification checks, yield and saving the design. An assistant can get the same workflow from the MCP tool `designMethod`.

For a standalone script, use the [Python API](/automation/python/). See the [API Reference](/automation/api-reference/) for the calculation and file options.
