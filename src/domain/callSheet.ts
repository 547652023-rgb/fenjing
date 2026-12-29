import { DEFAULT_FIELDS, type StoryboardProject } from "./storyboard";

export function buildCallSheetSnapshot(project: StoryboardProject, shootDate: string): Record<string, unknown> {
  const fields = project.fields.filter((field) => field.type !== "image");
  const scenes = project.scenes.filter((scene) => scene.shootDate === shootDate).map((scene) => ({
    ...scene,
    shots: project.shots.filter((shot) => shot.sceneId === scene.id).map((shot) => ({
      id: shot.id,
      values: Object.fromEntries(fields.map((field) => [field.id, shot.values[field.id] ?? ""])),
    })),
  }));
  return {
    projectTitle: project.title,
    aspectRatio: project.aspectRatio,
    shootDate,
    generatedAt: new Date().toISOString(),
    fieldLabels: Object.fromEntries(fields.map((field) => [field.id, field.label])),
    scenes,
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const exportColumns = [
  ["scene", "场次"], ["setup", "场次安排"], ["shotNumber", "镜号"], ["content", "镜头内容"],
  ["durationSeconds", "时长（秒）"], ["productionStatus", "制作状态"], ["notes", "执行备注"],
];

const labelsById = new Map(DEFAULT_FIELDS.map((field) => [field.id, field.label]));
const legacyTextFields = DEFAULT_FIELDS.filter((field) => field.type !== "image").map((field) => field.id);
const summarizedFields = new Set(["shotNumber", "content", "durationSeconds", "productionStatus", "notes"]);

export function callSheetExportProject(
  snapshot: Record<string, unknown>,
  projectId: string,
  shootDate: string,
): StoryboardProject | null {
  if (snapshot.shootDate !== shootDate || !Array.isArray(snapshot.scenes) || !snapshot.scenes.length) return null;
  const fieldLabels = asRecord(snapshot.fieldLabels);
  const fields = exportColumns.map(([id, label], order) => ({ id, label, order, type: "text" as const, visible: true }));
  const shots: StoryboardProject["shots"] = [];
  for (const source of snapshot.scenes) {
    const scene = asRecord(source);
    if (!scene || !Array.isArray(scene.shots)) return null;
    const sceneLabel = `场次 ${readString(scene.number)} · ${readString(scene.name) || "未命名场景"}`;
    const setup = [
      readString(scene.intExt), readString(scene.dayNight),
      scene.targetDurationSeconds ? `目标 ${readString(scene.targetDurationSeconds)} 秒` : "",
      readString(scene.notes),
    ].filter(Boolean).join("\n");

    if (!scene.shots.length) shots.push({ id: `scene-${shots.length}`, values: { scene: sceneLabel, setup } });
    for (const item of scene.shots) {
      const shot = asRecord(item);
      const values = asRecord(shot?.values);
      if (!values) return null;
      const notes = [readString(values.notes)];
      for (const id of fieldLabels ? Object.keys(fieldLabels) : legacyTextFields) {
        const value = readString(values[id]);
        if (value && !summarizedFields.has(id)) {
          notes.push(`${readString(fieldLabels?.[id]) || labelsById.get(id) || id} · ${value}`);
        }
      }
      shots.push({
        id: readString(shot?.id) || `shot-${shots.length}`,
        values: {
          scene: sceneLabel, setup, shotNumber: readString(values.shotNumber),
          content: readString(values.content), durationSeconds: readString(values.durationSeconds),
          productionStatus: readString(values.productionStatus), notes: notes.filter(Boolean).join("\n"),
        },
      });
    }
  }

  return { id: projectId, title: readString(snapshot.projectTitle) || "未命名项目",
    aspectRatio: readString(snapshot.aspectRatio) || undefined, fields, scenes: [], shots };
}
