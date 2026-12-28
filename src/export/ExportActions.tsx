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

  useEffect(() => () => {
    if (logo) URL.revokeObjectURL(logo.url);
  }, [logo]);

  useEffect(() => {
    const element = dialog.current;
    if (!open || !element || element.open) return;
    if (element.showModal) element.showModal();
    else element.open = true;
  }, [open]);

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
    if (active) return;
    setActive(format);
    setError("");
    try {
      const exportOptions = { logo: logo ?? defaultLogo };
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
      <button type="button" onClick={() => setOpen(true)}>导出文件</button>
      {open ? (
        <dialog ref={dialog} className="export-dialog" aria-label="导出文件设置"
          onCancel={(event) => { event.preventDefault(); close(); }}>
          <h2>导出文件</h2>
          <p className="export-title">项目名称：{project.title}</p>
          <div className="export-details">
            <span>画幅比例：{project.aspectRatio || "16:9"}</span>
            <span>镜头总数：{project.shots.length}</span>
          </div>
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
            <button disabled={active !== null} type="button" onClick={() => void run("excel")}>{active === "excel" ? "正在导出 Excel…" : "导出 Excel"}</button>
            <button disabled={active !== null} type="button" onClick={() => void run("pdf")}>{active === "pdf" ? "正在导出 PDF…" : "导出 PDF"}</button>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
