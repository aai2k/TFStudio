---
title: AI Agents
description: Automation available to coding agents in TFStudio's Rust build.
---

To use TFStudio as a Model Context Protocol (MCP) server, register the full path to the desktop executable as a command in your MCP client. Use the argument `--mcp` and stdio transport. The server starts without a window and provides 74 tools for design files, calculations and jobs. Use `--data` followed by a TFStudio data folder to select its material catalogs.

To work with a running TFStudio window, add `--live` to the MCP arguments. Open **Interactive** on the **Optimization** tab or enable listening under **Settings → Automation** and approve the connection. This adds six tools for listing, reading, applying, selecting, adding and deleting designs. Applying to an open design is one Undo step and requires that the design still has the revision the client read. Click **Terminate** to end access.

For a standalone script, use the [Python API](/automation/python/). See the [API Reference](/automation/api-reference/) for the calculation and file options.
