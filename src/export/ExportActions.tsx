import { useEffect, useRef, useState } from "react";
import type { StoryboardProject } from "../domain/storyboard";
import { exportStoryboardExcel } from "./excelExport";
import { exportStoryboardPdf } from "./pdfExport";
import type { ExportLogo, ExportOptions } from "./storyboardExport";
import defaultLogoUrl from "../assets/dapaidang-logo.png";

const defaultLogo: ExportLogo = {
  name: "大拍档logo.png",
  background: "#222623",
  url: defaultLogoUrl,
  type: "image/png",
};

type ExportActionsProps = {
  project: StoryboardProject;
  exportExcel?: (project: StoryboardProject, options?: ExportOptions) => Promise<void>;
  exportPdf?: (project: StoryboardProject, options?: ExportOptions) => Promise<void>;
};

export function ExportActions({
  project,
  exportExcel = exportStoryboardExcel,
  exportPdf = exportStoryboardPdf,
}: ExportActionsProps) {
  const [active, setActive] = useState<"excel" | "pdf" | null>(null);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [logo, setLogo] = useState<ExportLogo | undefined>();
  const [firstShot, setFirstShot] = useState("");
  const [lastShot, setLastShot] = useState("");
  const [selectedFieldIds, setSelectedFieldIds] = useState<string[]>([]);
  const fields = [...project.fields].sort((left, right) => left.order - right.order);
  const exportFieldIds = fields.filter(({ id }) => selectedFieldIds.includes(id)).map(({ id }) => id);
  const shotCount = project.shots.length;
  const rangeStart = firstShot.trim().normalize("NFKC");
  const rangeEnd = lastShot.trim().normalize("NFKC");
  const start = Number(rangeStart || 1);
  const end = Number(rangeEnd || shotCount);
  const validRange = shotCount === 0 || (
    /^\d*$/.test(rangeStart) && /^\d*$/.test(rangeEnd) && start >= 1 && start <= end && end <= shotCount
  );
  const canExport = validRange && exportFieldIds.length > 0 && active === null;

  useEffect(() => () => {
    if (logo) URL.revokeObjectURL(logo.url);
  }, [logo]);

  useEffect(() => {
    const element = dialog.current;
    if (!open || !element || element.open) return;
    if (element.showModal) element.showModal();
    else element.open = true;
  }, [open]);

  function openSettings() {
    setFirstShot("");
    setLastShot("");
    setSelectedFieldIds(fields.filter(({ visible }) => visible).map(({ id }) => id));
    setOpen(true);
  }

  function close() {
    if (active) return;
    setOpen(false);
    setError("");
    setLogo(undefined);
  }

  function chooseLogo(file: File | undefined) {
    if (!file) return;
    if (file.type !== "image/png" && file.type !== "image/jpeg" && file.type !== "image/webp") {
      setError("请选择有效的 PNG、JPG 或 WebP 图片");
      return;
    }
    setError("");
    setLogo({
      name: file.name,
      url: URL.createObjectURL(file),
      type: file.type,
    });
  }

  async function run(format: "excel" | "pdf") {
    if (!canExport) return;
    setActive(format);
    setError("");
    try {
      const exportOptions: ExportOptions = {
        logo: logo ?? defaultLogo,
        shotRange: shotCount > 0 ? { startIndex: start - 1, endIndexExclusive: end } : undefined,
        fieldIds: exportFieldIds,
      };
      await (format === "excel" ? exportExcel(project, exportOptions) : exportPdf(project, exportOptions));
      close();
    } catch {
      setError("导出失败，请稍后重试");
    } finally {
      setActive(null);
    }
  }

  return (
    <div className="export-actions">
      <button type="button" onClick={openSettings}>导出文件</button>
      {open ? (
        <dialog ref={dialog} className="export-dialog" aria-label="导出文件设置"
          onCancel={(event) => { event.preventDefault(); close(); }}>
          <h2>导出文件</h2>
          <p className="export-title">项目名称：{project.title}</p>
          <div className="export-details">
            <span>画幅比例：{project.aspectRatio || "16:9"}</span>
            <span>镜头总数：{project.shots.length}</span>
          </div>
          <fieldset className="export-scope" disabled={active !== null || shotCount === 0}>
            <legend>镜头范围</legend>
            <div className="export-range">
              <label>起始行
                <input type="text" inputMode="numeric"
                  placeholder="1" value={firstShot} onChange={(event) => setFirstShot(event.target.value)} />
              </label>
              <label>结束行
                <input type="text" inputMode="numeric"
                  placeholder={String(shotCount)} value={lastShot} onChange={(event) => setLastShot(event.target.value)} />
              </label>
            </div>
            <p>按完整表格的行序计算，留空时用首行或末行。</p>
            {!validRange && <p className="export-actions__error" role="alert">请输入 1–{shotCount} 之间的有效起止行。</p>}
          </fieldset>
          <fieldset className="export-scope" disabled={active !== null}>
            <legend>导出列</legend>
            <button type="button" className="export-field-toggle"
              onClick={() => setSelectedFieldIds(exportFieldIds.length ? [] : fields.map(({ id }) => id))}>
              {exportFieldIds.length ? "清空选择" : "全选"}
            </button>
            <div className="export-field-options">
              {fields.map((field) => (
                <label key={field.id}>
                  <input type="checkbox" checked={exportFieldIds.includes(field.id)}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setSelectedFieldIds((current) => checked
                        ? [...current, field.id]
                        : current.filter((id) => id !== field.id));
                    }} />
                  <span>{field.label}{!field.visible && <small>（表内隐藏）</small>}</span>
                </label>
              ))}
            </div>
            {!exportFieldIds.length && <p className="export-actions__error" role="alert">请至少选择一列。</p>}
          </fieldset>
          <div className="export-logo">
            <img style={{ background: (logo ?? defaultLogo).background }} src={logo?.url ?? defaultLogo.url} alt="Logo 预览" />
            <span>{logo?.name ?? defaultLogo.name}</span>
            <label>更换 Logo
              <input aria-label="本次导出 Logo" type="file" disabled={active !== null}
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => chooseLogo(event.currentTarget.files?.[0])} />
            </label>
            {logo && <button disabled={active !== null} type="button" onClick={() => setLogo(undefined)}>恢复默认 Logo</button>}
          </div>
          {error && <p className="export-actions__error" role="alert">{error}</p>}
          <div className="export-dialog__buttons">
            <button disabled={active !== null} type="button" onClick={close}>取消</button>
            <button disabled={!canExport} type="button" onClick={() => void run("excel")}>{active === "excel" ? "正在导出 Excel…" : "导出 Excel"}</button>
            <button disabled={!canExport} type="button" onClick={() => void run("pdf")}>{active === "pdf" ? "正在导出 PDF…" : "导出 PDF"}</button>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
