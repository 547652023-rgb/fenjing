import { useState } from "react";
import { buildCallSheetSnapshot, callSheetExportProject } from "../domain/callSheet";
import type { CallSheetVersion } from "../domain/models";
import type { StoryboardProject } from "../domain/storyboard";
import { ExportActions } from "../export/ExportActions";

type CallSheetProps = {
  project: StoryboardProject;
  versions?: CallSheetVersion[];
  onPublish?: (shootDate: string, snapshot: Record<string, unknown>) => void | Promise<void>;
  historyStatus?: "loading" | "ready" | "error";
  onRetryHistory?: () => void;
};

export function CallSheet({ project, versions = [], onPublish, historyStatus = "ready", onRetryHistory }: CallSheetProps) {
  const dates = [...new Set([
    ...project.scenes.flatMap((scene) => scene.shootDate ? [scene.shootDate] : []),
    ...versions.map((version) => version.shootDate),
  ])].sort();
  const [preferredDate, setPreferredDate] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const selectedDate = dates.includes(preferredDate) ? preferredDate : dates[0] ?? "";
  const scenes = project.scenes.filter((scene) => scene.shootDate === selectedDate);
  const history = versions.filter((version) => version.shootDate === selectedDate)
    .sort((left, right) => right.versionNumber - left.versionNumber);
  const latestVersion = history[0]?.versionNumber ?? 0;
  const draft = scenes.length ? buildCallSheetSnapshot(project, selectedDate) : null;
  const draftProject = draft ? callSheetExportProject(draft, project.id, selectedDate) : null;

  async function publish() {
    if (!draft || !onPublish || publishing) return;
    setPublishing(true);
    setPublishError("");
    try {
      await onPublish(selectedDate, draft);
    } catch {
      setPublishError("发布失败，请确认网络并刷新版本后重试。");
    } finally {
      setPublishing(false);
    }
  }

  return <section aria-label="拍摄通告" className="call-sheet">
    <header>
      <h2>{selectedDate || "待选择拍摄日"} 拍摄通告</h2>
      <span>{project.title} · {scenes.length ? "当前排期草稿" : "发布记录"}</span>
      {dates.length > 1 ? (
        <label className="call-sheet__date">拍摄日<select aria-label="选择拍摄日" disabled={publishing} value={selectedDate} onChange={(event) => {
          setPreferredDate(event.currentTarget.value);
          setPublishError("");
        }}>{dates.map((date) => <option key={date}>{date}</option>)}</select></label>
      ) : null}
    </header>
    {scenes.length ? <>
      <div className="call-sheet__publish">
        <span>发布后保留该拍摄日的固定版本。</span>
        <div className="call-sheet__actions">
          {draftProject ? <ExportActions project={draftProject} documentType="call-sheet" documentLabel={`拍摄通告 · ${selectedDate} · 草稿`} triggerLabel="导出草稿" /> : null}
          {onPublish ? <button type="button" disabled={publishing || historyStatus !== "ready"} onClick={() => void publish()}>
            {publishing ? "发布中…" : `发布 V${latestVersion + 1}`}
          </button> : null}
        </div>
      </div>
      {publishError ? <p className="call-sheet__empty" role="alert">{publishError} {onRetryHistory && <button type="button" onClick={onRetryHistory}>刷新版本</button>}</p> : null}
      {scenes.map((scene) => {
        const shots = project.shots.filter((shot) => shot.sceneId === scene.id);
        return <article key={scene.id}><div><strong>场次 {scene.number} · {scene.name}</strong><p>{[scene.intExt, scene.dayNight, scene.notes].filter(Boolean).join(" · ")}</p></div><span>{shots.length} 个镜头 · {scene.targetDurationSeconds || "0"} 秒</span></article>;
      })}
    </> : <p className="call-sheet__empty">{history.length ? "该日期已无当前排期，可下载发布时的通告。" : "先在拍摄计划中为场次安排拍摄日，即可生成通告。"}</p>}
    {historyStatus === "loading" ? <p className="call-sheet__empty" role="status">正在读取发布历史…</p> : null}
    {historyStatus === "error" ? <p className="call-sheet__empty" role="alert">发布历史读取失败。 {onRetryHistory && <button type="button" onClick={onRetryHistory}>重试</button>}</p> : null}
    {history.length ? <section className="call-sheet__history" aria-label="通告发布历史">
      <h3>发布历史</h3>
      {history.map((version) => {
        const frozenProject = callSheetExportProject(version.snapshot, project.id, version.shootDate);
        return <div key={version.id} className="call-sheet__version">
          <div>
            <strong>V{version.versionNumber}{version.versionNumber < latestVersion ? ` · 已被 V${latestVersion} 替代` : " · 当前版本"}</strong>
            <span>{version.publishedBy} · {new Date(version.publishedAt).toLocaleString("zh-CN", { hour12: false })}</span>
          </div>
          {frozenProject ? <ExportActions
            project={frozenProject}
            documentType="call-sheet"
            documentLabel={`拍摄通告 · ${version.shootDate} · V${version.versionNumber}`}
            triggerLabel={`下载已发布 V${version.versionNumber}`}
          /> : <span>快照数据不完整，无法下载</span>}
        </div>;
      })}
    </section> : null}
  </section>;
}
