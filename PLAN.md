# MOCHI — MVP Plan & MCP Tool Spec

## Core Concept
Give AI models the exact same deterministic tools a human pixel artist uses in Aseprite—exposed over **MCP**—paired with a live web canvas so you can watch every stroke and edit manually at any time.

## Phase 1: Core Pixel & Animation Engine (`engine/`)
- Indexed/hex RGBA pixel grid (`16x16`, `32x32`, `64x64`, or custom dimensions).
- Multi-layer support (`outline`, `base`, `shading`, `fx`) per frame.
- Frame timeline with FPS timing, frame duplication, and onion-skinning support.
- Deterministic PNG sprite-sheet exporter (horizontal strip or grid) + JSON frame metadata (Aseprite/Godot/Unity compatible).

## Phase 2: Virtual Brush MCP Server (`mcp-server/`)
Expose a clean, token-efficient toolset so agents don't have to set pixels one-by-one unnecessarily:
- `create_project(width, height, palette)` — Initialize a new sprite project.
- `set_pixels(frame, layer, pixels[])` — Batch-plot `[{ x, y, color }]` in a single call.
- `draw_primitive(frame, layer, shape, coords, color)` — Lines, rectangles, circles, outlines.
- `flood_fill(frame, layer, x, y, color)` — Bucket fill bounded regions.
- `duplicate_frame(source_frame)` / `shift_layer(frame, layer, dx, dy)` — Essential for smooth walk cycles and idle bounce animations.
- `inspect_frame(frame)` — Return compact ASCII/palette grid or base64 PNG so the AI can visually verify its own drawing before moving to the next frame.
- `export_spritesheet(layout)` — Export final PNG sprite sheet + JSON metadata.

## Phase 3: Live Open-Canvas UI (`web/`)
- HTML5 Canvas viewer synced in real time with the MCP server.
- Playback preview (play/pause, loop, FPS slider, onion skinning).
- Manual pencil, eraser, eyedropper, and bucket tools so humans and AI can collaborate on the same canvas.
