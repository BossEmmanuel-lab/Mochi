import { DEFAULT_PALETTE, SpriteProject, createProject, type PixelPlot } from "@mochi/engine";

export interface StateChangeMeta {
  source: string;
  origin?: unknown;
  deltaPixels?: { frame: number; layer: string; pixels: PixelPlot[] };
}

type StateListener = (project: SpriteProject, meta: StateChangeMeta) => void;

export class ProjectStore {
  private project: SpriteProject;
  private listeners = new Set<StateListener>();

  constructor() {
    this.project = createProject("untitled_sprite", 16, 16, DEFAULT_PALETTE, [
      "base",
      "outline",
      "shading",
    ]);
  }

  get(): SpriteProject {
    return this.project;
  }

  replace(next: SpriteProject, source = "mcp", origin?: unknown): SpriteProject {
    this.project = next;
    this.notify({ source, origin });
    return this.project;
  }

  mutate<T>(
    fn: (project: SpriteProject) => T,
    source = "mcp",
    extra?: Omit<StateChangeMeta, "source">
  ): T {
    const result = fn(this.project);
    this.notify({ source, ...extra });
    return result;
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(meta: StateChangeMeta): void {
    for (const listener of this.listeners) {
      listener(this.project, meta);
    }
  }
}
