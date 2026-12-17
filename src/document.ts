import { EditorDocument, SetPartTransform, SetPartOrder } from "@ikijs/editor";
import { parseIkiModel, type IkiPart } from "@ikijs/format";
import { type Rig, rgba } from "./rig.ts";
import type { Correction, EditableModel } from "./corrections.ts";
import { evaluate, type Pose } from "./sampling.ts";
export type Semantic = { role: string; side: "left" | "right" | "center" };
export type Operation =
  | ({ op: "shift" } & Omit<Correction, "parameter" | "value">)
  | ({ op: "key"; parameter: string; value: number } & Correction)
  | {
      op: "set";
      part: string;
      field: "x" | "y" | "opacity" | "order";
      value: number;
    };
export type Change = { base: number } & (
  | { op: "patch"; changes: Operation[] }
  | { op: "undo" | "redo" }
);
export type Request =
  | Change
  | { op: "describe" }
  | { op: "query"; role?: string; side?: Semantic["side"] }
  | {
      op: "inspect";
      id: string;
      include?: ("mesh" | "bindings" | "keys")[];
      parameter?: string;
    }
  | { op: "diagnose"; pose?: Pose };
export class DocumentError extends Error {
  constructor(
    public code: string,
    message: string,
    public index?: number,
  ) {
    super(message);
  }
}
function check(ok: unknown, code: string): asserts ok {
  if (!ok) throw new DocumentError(code, code);
}
function semantic(p: IkiPart): Semantic {
  const m = /^(.*)_(L|R)$/.exec(p.id);
  return {
    role: m?.[1] ?? p.id,
    side: m ? (m[2] === "R" ? "left" : "right") : "center",
  };
}
function b64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 16384)
    s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(s);
}
function apply(editor: EditorDocument, edits: Correction[], op: Operation) {
  check(
    op && typeof op === "object" && typeof op.part === "string",
    "INVALID_COMMAND",
  );
  const model = editor.getModel(),
    part = model.parts.find((p) => p.id === op.part);
  check(part, "UNKNOWN_PART");
  const allowed =
    op.op === "set"
      ? ["field", "value"]
      : [
          "dx",
          "dy",
          "vertices",
          ...(op.op === "key" ? ["parameter", "value"] : []),
        ];
  check(
    Object.keys(op).every((k) => ["op", "part", ...allowed].includes(k)),
    "UNKNOWN_FIELD",
  );
  if (op.op === "set") {
    check(
      Number.isFinite(op.value) && Math.abs(op.value) <= 100000,
      "INVALID_VALUE",
    );
    if (op.field === "order") {
      check(Number.isInteger(op.value), "INVALID_ORDER");
      editor.execute(new SetPartOrder(part.id, op.value));
    } else {
      check(["x", "y", "opacity"].includes(op.field), "UNKNOWN_FIELD");
      if (op.field === "opacity")
        check(op.value >= 0 && op.value <= 1, "INVALID_OPACITY");
      editor.execute(new SetPartTransform(part.id, op.field, op.value));
    }
    return;
  }
  check(op.op === "shift" || op.op === "key", "UNKNOWN_OP");
  const { dx, dy, vertices } = op;
  check(
    [dx, dy].every(
      (v) =>
        Number.isFinite(v) &&
        Math.abs(v) <= Math.max(model.canvas.width, model.canvas.height),
    ),
    "INVALID_SHIFT",
  );
  if (vertices !== undefined) {
    const n = (part.mesh?.vertices.length ?? 8) / 2;
    check(
      Array.isArray(vertices) &&
        vertices.length &&
        vertices.length <= n &&
        new Set(vertices).size === vertices.length &&
        vertices.every((i) => Number.isInteger(i) && i >= 0 && i < n),
      "INVALID_VERTEX",
    );
  }
  if (op.op === "key") {
    const a = model.parameters.find((p) => p.id === op.parameter);
    check(a, "UNKNOWN_PARAMETER");
    check(
      Number.isFinite(op.value) &&
        op.value >= a.min &&
        op.value <= a.max &&
        a.min < a.max,
      "INVALID_KEY",
    );
  }
  const { op: _, ...edit } = op;
  edits.push(structuredClone(edit));
}
export class Character {
  #source: Rig;
  #current: EditableModel;
  #sem: Map<string, Semantic>;
  #history: Operation[][] = [];
  #cursor = 0;
  #version = 0;
  constructor(rig: Rig, overrides: Record<string, Semantic> = {}) {
    this.#source = structuredClone(rig);
    this.#current = parseIkiModel(rig.model);
    this.#source.model = this.#current;
    check(
      !(rig.model as EditableModel).corrections?.length,
      "USE_SAVED_DOCUMENT",
    );
    this.#sem = new Map(this.#current.parts.map((p) => [p.id, semantic(p)]));
    for (const [id, s] of Object.entries(overrides)) {
      check(
        this.#sem.has(id) &&
          s &&
          typeof s.role === "string" &&
          s.role.length &&
          ["left", "right", "center"].includes(s.side),
        "INVALID_SEMANTIC",
      );
      this.#sem.set(id, structuredClone(s));
    }
    for (const p of this.#current.parts)
      check(this.#source.images.has(p.id), "MISSING_TEXTURE");
  }
  get version() {
    return this.#version;
  }
  snapshot(): Rig {
    return structuredClone({
      model: this.#current,
      images: this.#source.images,
    });
  }
  describe() {
    return {
      schema: 1,
      version: this.version,
      name: this.#current.name,
      canvas: { ...this.#current.canvas },
      parts: this.#current.parts.length,
      parameters: this.#current.parameters.map((p) => p.id),
      sides: "character",
      coordinates: "canvas px, x right, y down",
      undo: this.#cursor,
      redo: this.#history.length - this.#cursor,
    };
  }
  query(filter: Partial<Semantic> = {}) {
    return [...this.#sem]
      .filter(
        ([, s]) =>
          (filter.role === undefined || s.role === filter.role) &&
          (filter.side === undefined || s.side === filter.side),
      )
      .map(([id, s]) => ({ id, ...s }));
  }
  inspect(
    id: string,
    include: ("mesh" | "bindings" | "keys")[] = [],
    parameter?: string,
  ) {
    const p = this.#current.parts.find((q) => q.id === id);
    check(p, "UNKNOWN_PART");
    check(
      Array.isArray(include) &&
        include.every((x) => ["mesh", "bindings", "keys"].includes(x)),
      "BAD_INCLUDE",
    );
    const match = (k: string) => parameter === undefined || k === parameter;
    const chain: NonNullable<EditableModel["deformers"]>[number][] = [];
    let parent = p.deformer;
    while (parent) {
      const d = this.#current.deformers!.find((d) => d.id === parent)!;
      chain.push(d);
      parent = d.parent;
    }
    return structuredClone({
      id,
      ...this.#sem.get(id),
      transform: p.transform,
      order: p.order,
      vertices: (p.mesh?.vertices.length ?? 8) / 2,
      masks: p.clip?.masks ?? [],
      deformers: chain.map((d) => d.id),
      ...(include.includes("mesh")
        ? {
            mesh: p.mesh,
            shifts:
              this.#current.corrections?.filter(
                (c) => c.part === id && !c.parameter,
              ) ?? [],
          }
        : {}),
      ...(include.includes("bindings")
        ? {
            bindings: [p, ...chain].flatMap((d) =>
              "bindings" in d
                ? (d.bindings ?? [])
                    .filter((b) => match(b.parameter))
                    .map((b) => ({ source: d.id, ...b }))
                : [],
            ),
          }
        : {}),
      ...(include.includes("keys")
        ? {
            warps: [p, ...chain].map((d) => ({
              source: d.id,
              warps:
                "warps" in d
                  ? d.warps?.filter((w) => match(w.parameter))
                  : undefined,
              warp2d:
                "warp2d" in d &&
                d.warp2d &&
                (match(d.warp2d.parameter) || match(d.warp2d.parameterY))
                  ? d.warp2d
                  : undefined,
            })),
            corrections: (this.#current.corrections ?? []).filter(
              (c) => c.part === id && c.parameter && match(c.parameter),
            ),
          }
        : {}),
    });
  }
  diagnose(pose: Pose = {}) {
    for (const [id, v] of Object.entries(pose)) {
      const p = this.#current.parameters.find((p) => p.id === id);
      check(
        p && Number.isFinite(v) && v >= p.min && v <= p.max,
        "INVALID_POSE",
      );
    }
    const pts = evaluate(this.#current, pose);
    const issues: string[] = [];
    for (const [id, { xy, alpha }] of pts) {
      if (!xy.every(Number.isFinite) || !Number.isFinite(alpha))
        issues.push("NONFINITE " + id);
      if (
        xy.some(
          (v, i) =>
            Math.abs(v) >
            (i % 2 ? this.#current.canvas.height : this.#current.canvas.width) /
              2,
        )
      )
        issues.push("OUTSIDE " + id);
    }
    return { parts: pts.size, issues };
  }
  #replay(base: EditableModel, changes: Operation[]) {
    const editor = new EditorDocument(structuredClone(base)),
      edits = structuredClone(base.corrections ?? []);
    for (const [i, op] of changes.entries())
      try {
        apply(editor, edits, op);
      } catch (e) {
        throw new DocumentError(
          e instanceof DocumentError ? e.code : "INVALID_OPERATION",
          String(e),
          i,
        );
      }
    const model: EditableModel = parseIkiModel(editor.getModel());
    if (edits.length) model.corrections = edits;
    return model;
  }
  change(c: Change) {
    check(c.base === this.version, "VERSION_CONFLICT");
    let next: EditableModel, changed: Operation[];
    if (c.op === "patch") {
      check(
        Array.isArray(c.changes) &&
          c.changes.length > 0 &&
          c.changes.length <= 128,
        "BATCH_SIZE",
      );
      changed = structuredClone(c.changes);
      next = this.#replay(this.#current, changed);
      this.#history.splice(this.#cursor, this.#history.length, changed);
      this.#cursor++;
    } else {
      check(c.op === "undo" || c.op === "redo", "UNKNOWN_OP");
      const cursor = this.#cursor + (c.op === "undo" ? -1 : 1);
      check(cursor >= 0 && cursor <= this.#history.length, "HISTORY_BOUNDARY");
      changed = this.#history[Math.min(cursor, this.#cursor)];
      next = this.#source.model;
      for (const batch of this.#history.slice(0, cursor))
        next = this.#replay(next, batch);
      this.#cursor = cursor;
    }
    const diff = [...new Set(changed.map((op) => op.part))].map((id) => {
      const summary = (m: EditableModel) => {
        const p = m.parts.find((p) => p.id === id)!;
        return {
          transform: { ...p.transform },
          order: p.order,
          corrections: m.corrections?.filter((q) => q.part === id).length ?? 0,
        };
      };
      return { id, before: summary(this.#current), after: summary(next) };
    });
    this.#current = next;
    this.#version++;
    return {
      version: this.version,
      diff,
      operations: structuredClone(changed),
      direction: c.op,
    };
  }
  request(input: Request) {
    try {
      check(input && typeof input === "object", "INVALID_REQUEST");
      const data =
        input.op === "describe"
          ? this.describe()
          : input.op === "query"
            ? this.query(input)
            : input.op === "inspect"
              ? this.inspect(input.id, input.include, input.parameter)
              : input.op === "diagnose"
                ? this.diagnose(input.pose)
                : this.change(input);
      return { ok: true as const, version: this.version, data };
    } catch (e) {
      return {
        ok: false as const,
        version: this.version,
        error: {
          code: e instanceof DocumentError ? e.code : "INVALID_REQUEST",
          message: e instanceof Error ? e.message : String(e),
          index: e instanceof DocumentError ? e.index : undefined,
        },
      };
    }
  }
  save() {
    const blobs: Uint8Array[] = [];
    const images = [...this.#source.images].map(([id, b]) => {
      let k = blobs.indexOf(b);
      if (k < 0) k = blobs.push(b) - 1;
      return [id, k];
    });
    return JSON.stringify({
      schema: "live2d-model-sdk/1",
      version: this.version,
      model: this.#source.model,
      semantics: Object.fromEntries(this.#sem),
      blobs: blobs.map(b64),
      images,
      history: this.#history,
      cursor: this.#cursor,
    });
  }
  static open(json: string) {
    const j = JSON.parse(json);
    check(
      j.schema === "live2d-model-sdk/1" &&
        Array.isArray(j.history) &&
        Number.isSafeInteger(j.cursor) &&
        j.cursor >= 0 &&
        j.cursor <= j.history.length &&
        Number.isSafeInteger(j.version) &&
        j.version >= j.history.length,
      "BAD_DOCUMENT",
    );
    const blobs = j.blobs.map((s: string) => {
      const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      rgba(bytes);
      return bytes;
    });
    const images = new Map<string, Uint8Array>(
      j.images.map(([id, k]: [string, number]) => [id, blobs[k]]),
    );
    const doc = new Character({ model: j.model, images }, j.semantics);
    for (const changes of j.history)
      doc.change({ op: "patch", base: doc.version, changes });
    while (doc.#cursor > j.cursor)
      doc.change({ op: "undo", base: doc.version });
    doc.#version = j.version;
    return doc;
  }
}
