import type { RemoteImage } from "../domain/models";
import type { FieldDefinition, StoryboardProject } from "../domain/storyboard";
import { parseRemoteImages } from "../components/StoryboardTable";

export type ExportCell = {
  fieldId: string;
  fieldType: FieldDefinition["type"];
  text: string;
  images: RemoteImage[];
};

export type ExportRow = { shotId: string; cells: ExportCell[] };
export type ExportModel = {
  title: string;
  aspectRatio: string;
  shotCount: number;
  fields: FieldDefinition[];
  rows: ExportRow[];
};

export type ExportLogo = {
  background?: string;
  name: string;
  url: string;
  type: "image/png" | "image/jpeg" | "image/webp";
};

export type ExportOptions = {
  logo?: ExportLogo;
  shotRange?: { startIndex: number; endIndexExclusive: number };
  fieldIds?: string[];
};

export function buildExportModel(project: StoryboardProject, options: ExportOptions = {}): ExportModel {
  const fields = project.fields
    .filter((field) => options.fieldIds ? options.fieldIds.includes(field.id) : field.visible)
    .sort((left, right) => left.order - right.order)
    .map((field) => ({ ...field, options: field.options ? [...field.options] : undefined }));
  const shots = options.shotRange
    ? project.shots.slice(options.shotRange.startIndex, options.shotRange.endIndexExclusive)
    : project.shots;
  return {
    title: project.title,
    aspectRatio: project.aspectRatio || "16:9",
    shotCount: shots.length,
    fields,
    rows: shots.map((shot) => ({
      shotId: shot.id,
      cells: fields.map((field) => {
        const value = shot.values[field.id] ?? "";
        const maxImages = field.id === "frame" || field.id === "reference" ? 5 : 1;
        return {
          fieldId: field.id,
          fieldType: field.type,
          text: field.type === "image" ? "" : value,
          images: field.type === "image" ? parseRemoteImages(value).slice(0, maxImages) : [],
        };
      }),
    })),
  };
}

export function exportFilename(
  project: Pick<StoryboardProject, "title">,
  extension: "xlsx" | "pdf",
  date = new Date(),
): string {
  const safeTitle = project.title.normalize("NFKC").trim()
    .replace(/[\\\\/:*?"<>|]+/g, "-").replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "未命名项目";
  const localDate = [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  return `${safeTitle}-分镜表-${localDate}.${extension}`;
}
