export declare function generateMoc3(input: {
  project: {
    canvas: { width: number; height: number };
    nodes: Array<{
      type: string;
      id: string;
      draw_order: number;
      mesh: {
        vertices: Array<{ x: number; y: number }>;
        uvs: number[];
        triangles: number[][];
      };
      baked: {
        axes: number[];
        clips: string[];
        frames: { xy: Float32Array; alpha: number }[];
      };
    }>;
    parameters: Array<{
      id: string;
      min: number;
      max: number;
      default: number;
      keys: number[];
    }>;
  };
  regions: Map<string, unknown>;
  atlasSize: number;
  numAtlases: 1;
  bake: true;
}): ArrayBuffer;
