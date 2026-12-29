import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { PRODUCTION_STATUS_OPTIONS, type StoryboardProject } from "../domain/storyboard";
import { parseRemoteImages } from "./StoryboardTable";

type StoryboardReviewProps = {
  project: StoryboardProject;
  selectedShotId?: string | null;
  onSelectShot?: (shotId: string) => void;
  onShowInTable?: (shotId: string) => void;
  onReviewStateChange?: (shotId: string, state: "已确认" | "需修改") => void;
  onNotesChange?: (shotId: string, notes: string) => void;
};

function formatRatio(aspectRatio: string | undefined): string {
  const [width, height] = (aspectRatio ?? "").split(/[:：]/).map(Number);
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? `${width} / ${height}`
    : "16 / 9";
}

export function StoryboardReview({
  project, selectedShotId, onSelectShot, onShowInTable, onReviewStateChange, onNotesChange,
}: StoryboardReviewProps) {
  const [localSelection, setLocalSelection] = useState<string | null>(null);
  const [sceneFilter, setSceneFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [frameSelection, setFrameSelection] = useState<{ shotId: string; path: string } | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const lightbox = useRef<HTMLDialogElement>(null);
  const inspector = useRef<HTMLElement>(null);
  const sceneById = new Map(project.scenes.map((scene) => [scene.id, scene]));
  const scenes = project.scenes.map((scene) => ({
    id: scene.id, label: `场次 ${scene.number || "未编号"} · ${scene.name || "未命名场景"}`,
  }));
  const groupId = (shot: StoryboardProject["shots"][number]) =>
    shot.sceneId && sceneById.has(shot.sceneId) ? shot.sceneId : "ungrouped";
  const counts = new Map<string, number>();
  const groupShots = new Map<string, StoryboardProject["shots"]>();
  for (const shot of project.shots) {
    const id = groupId(shot);
    counts.set(id, (counts.get(id) ?? 0) + 1);
    if (statusFilter && (shot.values.productionStatus || "待制作") !== statusFilter) continue;
    const shots = groupShots.get(id) ?? [];
    shots.push(shot);
    groupShots.set(id, shots);
  }
  if (counts.has("ungrouped")) scenes.push({ id: "ungrouped", label: "未分组镜头" });

  const visibleGroups = scenes
    .filter((scene) => !sceneFilter || scene.id === sceneFilter || !counts.has(sceneFilter))
    .map((scene) => ({ ...scene, shots: groupShots.get(scene.id) ?? [] }))
    .filter((scene) => scene.shots.length > 0);
  const visibleShots = visibleGroups.flatMap((group) => group.shots);
  const activeShot = visibleShots.find((shot) => shot.id === (selectedShotId ?? localSelection)) ?? visibleShots[0];
  const activeIndex = visibleShots.findIndex((shot) => shot.id === activeShot?.id);
  const activeValues = activeShot?.values;
  const frames = parseRemoteImages(activeValues?.frame ?? "");
  const reference = parseRemoteImages(activeValues?.reference ?? "");
  const displayedFrames = [...frames, ...reference.filter((image) => !frames.some((frame) => frame.path === image.path))];
  const frame = (frameSelection?.shotId === activeShot?.id
    ? displayedFrames.find((image) => image.path === frameSelection?.path)
    : undefined) ?? displayedFrames[0];
  const activeNumber = activeValues?.shotNumber || "未编号";
  const showLightbox = lightboxOpen && Boolean(frame);

  useEffect(() => {
    const dialog = lightbox.current;
    if (!dialog || !showLightbox) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    return () => {
      if (typeof dialog.close === "function" && dialog.open) dialog.close();
      else dialog.removeAttribute("open");
    };
  }, [showLightbox]);

  function selectShot(shotId: string) {
    setLocalSelection(shotId);
    onSelectShot?.(shotId);
  }

  function stepShot(direction: -1 | 1, framesOnly = false) {
    for (let index = activeIndex + direction; index >= 0 && index < visibleShots.length; index += direction) {
      const shot = visibleShots[index];
      if (!framesOnly || parseRemoteImages(shot.values.frame ?? "").length || parseRemoteImages(shot.values.reference ?? "").length) {
        return shot.id;
      }
    }
    return undefined;
  }

  function shotNavigation(framesOnly = false) {
    const previous = stepShot(-1, framesOnly);
    const next = stepShot(1, framesOnly);
    return <div className="storyboard-review__navigation">
      <button type="button" aria-label={framesOnly ? "上一镜头" : "查看上一镜"} disabled={!previous} onClick={() => previous && selectShot(previous)}>‹</button>
      <button type="button" aria-label={framesOnly ? "下一镜头" : "查看下一镜"} disabled={!next} onClick={() => next && selectShot(next)}>›</button>
    </div>;
  }

  return (
    <section aria-label="故事板审阅" className="storyboard-review" style={{ "--frame-ratio": formatRatio(project.aspectRatio) } as CSSProperties}>
      <aside className="storyboard-review__scenes" aria-label="场次导航">
        <h2>场次</h2>
        <button type="button" aria-pressed={!sceneFilter || !counts.has(sceneFilter)} onClick={() => setSceneFilter("")}>
          全部场次 <span>{project.shots.length}</span>
        </button>
        {scenes.filter((scene) => counts.has(scene.id)).map((scene) => (
          <button key={scene.id} type="button" aria-pressed={sceneFilter === scene.id} onClick={() => setSceneFilter(scene.id)}>
            {scene.label}<span>{counts.get(scene.id)}</span>
          </button>
        ))}
      </aside>
      <div className="storyboard-review__board">
        <div className="storyboard-review__toolbar">
          <h2>故事板</h2>
          <label>制作状态 <select value={statusFilter} onChange={(event) => setStatusFilter(event.currentTarget.value)}>
            <option value="">全部</option>
            {PRODUCTION_STATUS_OPTIONS.map((status) => <option key={status}>{status}</option>)}
          </select></label>
        </div>
        {visibleGroups.length === 0 ? (
          <p className="storyboard-review__empty">{project.shots.length ? "没有符合当前筛选的镜头。" : "项目还没有镜头。"}{" "}
            {statusFilter || sceneFilter ? <button type="button" onClick={() => { setStatusFilter(""); setSceneFilter(""); }}>清除筛选</button> : null}
          </p>
        ) : visibleGroups.map((group) => (
          <section key={group.id} className="storyboard-review__group">
            <header><h3>{group.label}</h3><span>{group.shots.length} 镜</span></header>
            <div className="storyboard-review__grid">
              {group.shots.map((shot) => {
                const values = shot.values;
                const shotNumber = values.shotNumber || "未编号";
                const primary = parseRemoteImages(values.frame ?? "")[0];
                return (
                  <article key={shot.id} aria-label={`镜头 ${shotNumber}`} className="storyboard-review__card">
                    <button type="button" aria-pressed={activeShot?.id === shot.id} aria-label={`查看镜头 ${shotNumber} 详情`} onClick={() => {
                      selectShot(shot.id);
                      if (window.matchMedia?.("(max-width: 720px)").matches) inspector.current?.focus();
                    }}>
                      <span className="storyboard-review__frame">
                        {primary ? <img alt="" loading="lazy" src={primary.url} /> : "暂无画面"}
                      </span>
                      <span className="storyboard-review__metadata">
                        <strong>{shotNumber}</strong>
                        {values.shotSize ? <span>{values.shotSize}</span> : null}
                        {values.durationSeconds ? <span>{values.durationSeconds} 秒</span> : null}
                        <span className="storyboard-review__status" data-status={values.productionStatus}>{values.productionStatus || "待制作"}</span>
                      </span>
                      <span className="storyboard-review__description">{values.content || "尚未填写镜头内容"}</span>
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <aside aria-label="镜头详情" className="storyboard-review__inspector" ref={inspector} tabIndex={-1}>
        {activeShot && activeValues ? <>
          <header className="storyboard-review__detail-head"><h2>镜头 {activeNumber}</h2>{shotNavigation()}</header>
          {frame ? (
            <button type="button" className="storyboard-review__frame storyboard-review__preview" aria-label={`放大镜头 ${activeNumber} 画面`} onClick={() => setLightboxOpen(true)}>
              <img alt={`镜头 ${activeNumber} 画面`} src={frame.url} />
            </button>
          ) : <div className="storyboard-review__frame storyboard-review__preview">暂无画面</div>}
          {displayedFrames.length > 1 ? (
            <div className="storyboard-review__frames" aria-label="镜头画面">
              {displayedFrames.map((image, index) => (
                <button key={image.path} type="button" aria-pressed={image.path === frame?.path}
                  onClick={() => setFrameSelection({ shotId: activeShot.id, path: image.path })}>
                  <img loading="lazy" alt="" src={image.url} />
                  {index >= frames.length ? "参考图" : index === 0 ? "主图" : `备选 ${index}`}
                </button>
              ))}
            </div>
          ) : !frames.length && frame ? <p className="storyboard-review__reference">参考图</p> : null}
          <h3>{activeValues.content || "尚未填写镜头内容"}</h3>
          <p className="storyboard-review__reference">{sceneById.get(activeShot.sceneId ?? "")?.name || "未分组镜头"}</p>
          <dl>
            <dt>景别</dt><dd>{activeValues.shotSize || "未设置"}</dd>
            <dt>时长</dt><dd>{activeValues.durationSeconds ? `${activeValues.durationSeconds} 秒` : "未设置"}</dd>
            <dt>运镜</dt><dd>{activeValues.cameraMove || "未设置"}</dd>
            {activeValues.sound ? <><dt>声音</dt><dd>{activeValues.sound}</dd></> : null}
            <dt>制作状态</dt><dd>{activeValues.productionStatus || "待制作"}</dd>
          </dl>
          {onNotesChange && project.fields.some((field) => field.id === "notes") ? (
            <label className="storyboard-review__notes">镜头备注<textarea rows={3} value={activeValues.notes ?? ""} onChange={(event) => onNotesChange(activeShot.id, event.currentTarget.value)} /></label>
          ) : activeValues.notes ? <div className="storyboard-review__notes"><strong>镜头备注</strong><p>{activeValues.notes}</p></div> : null}
          {onReviewStateChange ? (
            <div className="storyboard-review__review-actions">
              <button type="button" aria-label={`标记镜头 ${activeNumber} 需修改`} onClick={() => onReviewStateChange(activeShot.id, "需修改")}>需修改</button>
              <button type="button" aria-label={`确认镜头 ${activeNumber}`} onClick={() => onReviewStateChange(activeShot.id, "已确认")}>确认镜头</button>
            </div>
          ) : null}
          {onShowInTable ? <button className="storyboard-review__table-link" type="button" onClick={() => onShowInTable(activeShot.id)}>在镜头表中定位</button> : null}
        </> : <p>选择镜头后查看详情。</p>}
      </aside>
      {showLightbox && frame ? (
        <dialog ref={lightbox} aria-label={`镜头 ${activeNumber} 画面审阅`} className="storyboard-review__lightbox" onCancel={() => setLightboxOpen(false)}>
          <header><button type="button" autoFocus onClick={() => setLightboxOpen(false)}>关闭画面审阅</button>{shotNavigation(true)}</header>
          <img alt={`镜头 ${activeNumber} 画面`} src={frame.url} />
        </dialog>
      ) : null}
    </section>
  );
}
