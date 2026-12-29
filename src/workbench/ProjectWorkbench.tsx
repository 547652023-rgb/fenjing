import { useCallback, useEffect, useRef, useState } from "react";
import { FieldSettings } from "../components/FieldSettings";
import { ProjectHeader } from "../components/ProjectHeader";
import {
  StoryboardTable,
  type StoryboardImageActions,
} from "../components/StoryboardTable";
import type { StoryboardGateway } from "../data/gateway";
import type { AuthUser, RemoteImage, SaveState } from "../domain/models";
import type { ProjectRole } from "../domain/models";
import { ExportActions } from "../export/ExportActions";
import { MemberManager } from "../projects/MemberManager";
import { ProjectSettings } from "./ProjectSettings";
import type {
  ProjectUpdate,
  Shot,
  StoryboardProject,
} from "../domain/storyboard";
import type { ProjectEvent } from "../domain/models";
import { useProjectRealtime } from "./useProjectRealtime";
import { SaveTemplateDialog } from "./SaveTemplateDialog";
import type { TemplateSnapshot } from "../domain/models";
import { cellDraftKey, changeCellDrafts, readCellDrafts, sameCell, type CellDraft } from "./cellDrafts";

type ProjectWorkbenchProps = {
  gateway: StoryboardGateway;
  projectId: string;
  user: AuthUser;
  onBack: () => void;
};

function fieldSignature(project: StoryboardProject): string {
  return JSON.stringify(project.fields);
}

export function ProjectWorkbench({
  gateway,
  projectId,
  user,
  onBack,
}: ProjectWorkbenchProps) {
  const [project, setProject] = useState<StoryboardProject | null>(null);
  const [showFieldSettings, setShowFieldSettings] = useState(false);
  const [showProjectSettings, setShowProjectSettings] = useState(false);
  const [showMemberManager, setShowMemberManager] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateMessage, setTemplateMessage] = useState("");
  const [role, setRole] = useState<ProjectRole>("editor");
  const [saveStatus, setSaveStatus] = useState<SaveState>("saved");
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [draftsToReview, setDraftsToReview] = useState<CellDraft[]>([]);
  const [draftStorageFailed, setDraftStorageFailed] = useState(false);
  const draftKey = cellDraftKey(user.id, projectId);
  const versions = useRef(new Map<string, number>());
  const serverProject = useRef<StoryboardProject | null>(null);
  const projectRef = useRef<StoryboardProject | null>(null);
  const dirtyFields = useRef(new Set<string>());
  const cellSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cellSaves = useRef(Promise.resolve(true));

  const reload = useCallback(async () => {
    try {
      const [loaded, summaries] = await Promise.all([
        gateway.loadProject(projectId),
        gateway.listProjects(),
      ]);
      const draft = projectRef.current;
      const next = {
        ...loaded,
        shots: loaded.shots.map((shot) => {
          const localShot = draft?.id === loaded.id
            ? draft.shots.find((candidate) => candidate.id === shot.id)
            : undefined;
          if (!localShot) return { ...shot };

          const values = { ...shot.values };
          for (const field of loaded.fields) {
            if (dirtyFields.current.has(`${shot.id}:${field.id}`)) {
              values[field.id] = localShot.values[field.id] ?? "";
            }
          }
          return { ...shot, values };
        }),
      };
      let restored = false;
      if (!draft) {
        const drafts = readCellDrafts(draftKey);
        const alreadySaved: CellDraft[] = [];
        const review: CellDraft[] = [];
        for (const entry of drafts) {
          const shot = next.shots.find(({ id }) => id === entry.shotId);
          const field = loaded.fields.find(({ id }) => id === entry.fieldId);
          if (!shot || !field || field.type === "image") {
            review.push(entry);
            continue;
          }

          const onlineValue = shot.values[entry.fieldId] ?? "";
          if (onlineValue === entry.value) {
            alreadySaved.push(entry);
          } else if (onlineValue === entry.baseValue) {
            shot.values = { ...shot.values, [entry.fieldId]: entry.value };
            dirtyFields.current.add(`${entry.shotId}:${entry.fieldId}`);
            restored = true;
          } else {
            review.push(entry);
          }
        }

        if (alreadySaved.length) {
          changeCellDrafts(draftKey, (current) => current.filter((entry) =>
            !alreadySaved.some((saved) => sameCell(saved, entry) && saved.value === entry.value),
          ));
        }
        setDraftsToReview(review);
        setRestoredDraft(restored);
      }
      setProject(next);
      projectRef.current = next;
      serverProject.current = loaded;
      setRole(
        summaries.find((summary) => summary.id === projectId)?.role ?? "editor",
      );
      loaded.shots.forEach((shot) => {
        versions.current.set(shot.id, shot.version ?? 1);
      });
      setError("");
      return restored;
    } catch {
      if (!projectRef.current) setError("项目加载失败或你已失去访问权限");
      return false;
    }
  }, [gateway, projectId, draftKey]);

  function replaceServerShot(server: StoryboardProject, shot: Shot) {
    return {
      ...server,
      shots: server.shots.map((candidate) =>
        candidate.id === shot.id ? shot : candidate,
      ),
    };
  }

  function handleProjectEvent(event: ProjectEvent) {
    if (event.type === "project.changed" || event.type === "structure.changed") {
      void reload();
      return;
    }
    if (event.type === "shot.deleted") {
      const current = projectRef.current;
      if (current) {
        const next = { ...current, shots: current.shots.filter(({ id }) => id !== event.shotId) };
        projectRef.current = next;
        setProject(next);
      }
      if (serverProject.current) {
        serverProject.current = {
          ...serverProject.current,
          shots: serverProject.current.shots.filter(
            (shot) => shot.id !== event.shotId,
          ),
        };
      }
      return;
    }

    versions.current.set(event.shot.shot.id, event.shot.version);
    const previousServerShot = serverProject.current?.shots.find(
      (shot) => shot.id === event.shot.shot.id,
    );
    const current = projectRef.current;
    if (current) {
      const next = {
        ...current,
        shots: current.shots.map((shot) => {
          if (shot.id !== event.shot.shot.id) return shot;
          const values = { ...event.shot.shot.values };
          if (previousServerShot) {
            for (const [fieldId, value] of Object.entries(shot.values)) {
              if (dirtyFields.current.has(`${shot.id}:${fieldId}`)) values[fieldId] = value;
            }
          }
          return { ...event.shot.shot, values };
        }),
      };
      projectRef.current = next;
      setProject(next);
    }
    if (serverProject.current) {
      serverProject.current = replaceServerShot(
        serverProject.current,
        event.shot.shot,
      );
    }
  }

  useProjectRealtime({ gateway, projectId, onEvent: handleProjectEvent });

  async function persistChange(
    previous: StoryboardProject,
    next: StoryboardProject,
  ) {
    setSaveStatus("saving");
    let attemptedShot: Shot | undefined;
    try {
      if (
        previous.title !== next.title ||
        previous.aspectRatio !== next.aspectRatio ||
        fieldSignature(previous) !== fieldSignature(next)
      ) {
        await gateway.saveProjectMeta(projectId, {
          title: next.title,
          aspectRatio: next.aspectRatio,
          fields: next.fields,
        });
      }

      const previousIds = previous.shots.map(({ id }) => id);
      const nextIds = next.shots.map(({ id }) => id);
      const added = nextIds.filter((id) => !previousIds.includes(id));
      const removed = previousIds.filter((id) => !nextIds.includes(id));
      if (added.length > 0) {
        await gateway.addShot(projectId);
      } else if (removed.length > 0) {
        for (const shotId of removed) {
          await gateway.deleteShot(projectId, shotId);
        }
      } else if (previousIds.join("|") !== nextIds.join("|")) {
        await gateway.reorderShots(projectId, nextIds);
      } else {
        for (const nextShot of next.shots) {
          const previousShot = previous.shots.find(({ id }) => id === nextShot.id);
          if (
            previousShot &&
            JSON.stringify(previousShot.values) !== JSON.stringify(nextShot.values)
          ) {
            attemptedShot = nextShot;
            const saved = await gateway.saveShot(
              projectId,
              nextShot,
              versions.current.get(nextShot.id) ?? 1,
            );
            versions.current.set(nextShot.id, saved.version);
            if (serverProject.current) {
              serverProject.current = replaceServerShot(
                serverProject.current,
                saved.shot,
              );
            }
            const currentShot = projectRef.current?.shots.find(({ id }) => id === nextShot.id);
            changeCellDrafts(draftKey, (drafts) => drafts.flatMap((draft) => {
              if (draft.shotId !== nextShot.id ||
                  (previousShot.values[draft.fieldId] ?? "") === (nextShot.values[draft.fieldId] ?? "")) {
                return [draft];
              }
              const savedValue = saved.shot.values[draft.fieldId] ?? "";
              if (draft.value === savedValue) return [];
              if (currentShot?.values[draft.fieldId] === draft.value &&
                  draft.baseValue === (previousShot.values[draft.fieldId] ?? "")) {
                return [{ ...draft, baseValue: savedValue }];
              }
              return [draft];
            }));
            Object.keys(nextShot.values).forEach((fieldId) => {
              const key = `${nextShot.id}:${fieldId}`;
              if (
                projectRef.current?.shots.find((shot) => shot.id === nextShot.id)
                  ?.values[fieldId] === nextShot.values[fieldId]
              ) {
                dirtyFields.current.delete(key);
              }
            });
          }
        }
      }
      setSaveStatus(cellSaveTimer.current === null ? "saved" : "saving");
      return true;
    } catch (caughtError) {
      const code =
        caughtError && typeof caughtError === "object" && "code" in caughtError
          ? caughtError.code
          : "error";
      if (code === "conflict" && attemptedShot) {
        // Reload the conflicting shot from the server without dropping drafts on other shots.
        for (const fieldId of Object.keys(attemptedShot.values)) {
          dirtyFields.current.delete(`${attemptedShot.id}:${fieldId}`);
        }
        const { id } = attemptedShot;
        reviewDrafts(readCellDrafts(draftKey).filter(({ shotId }) => shotId === id));
      }
      await reload();
      setSaveStatus(code === "conflict" ? "conflict" : "error");
      return false;
    }
  }

  function reviewDrafts(drafts: CellDraft[]) {
    setDraftsToReview((current) => [
      ...current.filter((entry) => !drafts.some((draft) => sameCell(draft, entry))),
      ...drafts,
    ]);
  }

  function flushCellEdits() {
    if (cellSaveTimer.current !== null) clearTimeout(cellSaveTimer.current);
    cellSaveTimer.current = null;

    cellSaves.current = cellSaves.current.then(async () => {
      const latest = projectRef.current;
      const server = serverProject.current;
      if (!latest || !server || latest.id !== projectId || server.id !== projectId) return false;

      const drafts = readCellDrafts(draftKey);
      const unchangedCells: CellDraft[] = [];
      const conflicts: CellDraft[] = [];
      const next = {
        ...server,
        shots: server.shots.map((shot) => {
          const edited = latest.shots.find((candidate) => candidate.id === shot.id);
          if (!edited) return shot;

          const values = { ...shot.values };
          for (const [fieldId, value] of Object.entries(edited.values)) {
            const key = `${shot.id}:${fieldId}`;
            if (!dirtyFields.current.has(key)) continue;
            const onlineValue = shot.values[fieldId] ?? "";
            if (onlineValue === value) {
              dirtyFields.current.delete(key);
              unchangedCells.push({ shotId: shot.id, fieldId, value, baseValue: value });
              continue;
            }
            const draft = drafts.find((entry) =>
              entry.shotId === shot.id && entry.fieldId === fieldId && entry.value === value,
            );
            if (draft && draft.baseValue !== onlineValue) {
              dirtyFields.current.delete(key);
              conflicts.push(draft);
              continue;
            }
            values[fieldId] = value;
          }
          return { ...shot, values };
        }),
      };
      if (unchangedCells.length) {
        changeCellDrafts(draftKey, (drafts) => drafts.filter((entry) =>
          !unchangedCells.some((cell) => sameCell(cell, entry) && cell.value === entry.value),
        ));
      }
      if (conflicts.length) {
        reviewDrafts(conflicts);
        const reconciled = {
          ...latest,
          shots: latest.shots.map((shot) => {
            const values = { ...shot.values };
            for (const draft of conflicts) {
              if (draft.shotId === shot.id) {
                values[draft.fieldId] = server.shots.find(({ id }) => id === shot.id)?.values[draft.fieldId] ?? "";
              }
            }
            return { ...shot, values };
          }),
        };
        projectRef.current = reconciled;
        setProject(reconciled);
      }
      const saved = await persistChange(server, next);
      if (saved && conflicts.length) {
        setSaveStatus("conflict");
        return false;
      }
      return saved;
    });
    return cellSaves.current;
  }

  useEffect(() => {
    let active = true;
    async function loadAndResume() {
      if (!projectRef.current) await reload();
      if (active && dirtyFields.current.size) void flushCellEdits();
    }
    void loadAndResume();
    window.addEventListener("online", loadAndResume);
    return () => {
      active = false;
      window.removeEventListener("online", loadAndResume);
      if (cellSaveTimer.current !== null) clearTimeout(cellSaveTimer.current);
      cellSaveTimer.current = null;
    };
  }, [reload]);

  async function returnToProjects() {
    if (leaving) return;
    if (dirtyFields.current.size === 0 && cellSaveTimer.current === null) {
      onBack();
      return;
    }
    setLeaving(true);
    try {
      let save = flushCellEdits();
      while (await save) {
        if (cellSaveTimer.current === null && cellSaves.current === save) {
          onBack();
          return;
        }
        save = flushCellEdits();
      }
    } finally {
      setLeaving(false);
    }
  }

  function updateProject(update: ProjectUpdate, immediate = false) {
    const current = projectRef.current;
    if (!current) return;
    const next = typeof update === "function" ? update(current) : update;
    const changedCells: CellDraft[] = [];
    const dirtyFieldsBeforeUpdate = new Set(dirtyFields.current);
    const imageFieldIds = new Set(next.fields.filter(({ type }) => type === "image").map(({ id }) => id));
    let cellsChanged = false;
    for (const shot of next.shots) {
      const previousShot = current.shots.find(({ id }) => id === shot.id);
      if (!previousShot || previousShot === shot) continue;

      const serverShot = serverProject.current?.shots.find(({ id }) => id === shot.id);
      for (const [fieldId, value] of Object.entries(shot.values)) {
        if (previousShot.values[fieldId] === value) continue;
        cellsChanged = true;
        dirtyFields.current.add(`${shot.id}:${fieldId}`);
        if (!imageFieldIds.has(fieldId)) {
          changedCells.push({
            shotId: shot.id,
            fieldId,
            baseValue: serverShot?.values[fieldId] ?? "",
            value,
          });
        }
      }
    }

    if (changedCells.length) {
      const stored = changeCellDrafts(draftKey, (drafts) => [
        ...drafts.filter((draft) => !changedCells.some((cell) => sameCell(draft, cell))),
        ...changedCells.map((cell) => ({
          ...cell,
          baseValue: dirtyFieldsBeforeUpdate.has(`${cell.shotId}:${cell.fieldId}`)
            ? drafts.find((draft) => sameCell(draft, cell))?.baseValue ?? cell.baseValue
            : cell.baseValue,
        })),
      ]);
      setDraftStorageFailed(!stored);
      if (stored) {
        setDraftsToReview((drafts) => drafts.filter((draft) =>
          !changedCells.some((cell) => sameCell(draft, cell)),
        ));
      }
    }
    projectRef.current = next;
    setProject(next);

    const onlyCellValuesChanged =
      cellsChanged &&
      current.title === next.title &&
      fieldSignature(current) === fieldSignature(next) &&
      current.shots.map(({ id }) => id).join("|") ===
        next.shots.map(({ id }) => id).join("|");
    if (onlyCellValuesChanged && !immediate) {
      setSaveStatus("saving");
      if (cellSaveTimer.current !== null) clearTimeout(cellSaveTimer.current);
      cellSaveTimer.current = setTimeout(() => void flushCellEdits(), 400);
    } else {
      void persistChange(current, next);
    }
  }

  function discardReviewedDraft(draft: CellDraft) {
    const removed = changeCellDrafts(draftKey, (drafts) => drafts.filter((entry) =>
      !sameCell(entry, draft) || entry.value !== draft.value || entry.baseValue !== draft.baseValue,
    ));
    setDraftStorageFailed(!removed);
    if (removed) setDraftsToReview((drafts) => drafts.filter((entry) => !sameCell(entry, draft)));
  }

  async function saveTemplate(name: string, snapshot: TemplateSnapshot) {
    setTemplateMessage("");
    await gateway.createTemplate(projectId, name, snapshot);
    setShowSaveTemplate(false);
    setTemplateMessage(`模板“${name}”已保存`);
  }

  const imageActions: StoryboardImageActions = {
    async upload(shotId, fieldId, currentImages, files) {
      const remaining = Math.max(
        0,
        (fieldId === "frame" || fieldId === "reference" ? 5 : 1) - currentImages.length,
      );
      const accepted = files.slice(0, remaining);
      const uploaded: RemoteImage[] = [];
      for (const [index, file] of accepted.entries()) {
        uploaded.push(
          await gateway.uploadImage({
            projectId,
            shotId,
            fieldId,
            file,
            position: currentImages.length + index,
          }),
        );
      }
      const nextImages = [...currentImages, ...uploaded];
      updateProject((current) => ({
        ...current,
        shots: current.shots.map((shot) =>
          shot.id === shotId
            ? {
                ...shot,
                values: {
                  ...shot.values,
                  [fieldId]: JSON.stringify(nextImages),
                },
              }
            : shot,
        ),
      }), true);
      return uploaded;
    },
    async remove(shotId, fieldId, currentImages, image) {
      await gateway.deleteImage(projectId, image.path);
      const nextImages = currentImages
        .filter((candidate) => candidate.path !== image.path)
        .map((candidate, position) => ({ ...candidate, position }));
      updateProject((current) => ({
        ...current,
        shots: current.shots.map((shot) =>
          shot.id === shotId
            ? {
                ...shot,
                values: {
                  ...shot.values,
                  [fieldId]: nextImages.length === 0 ? "" : JSON.stringify(nextImages),
                },
              }
            : shot,
        ),
      }), true);
    },
  };

  if (error) {
    return (
      <main className="centered-state">
        <section>
          <p role="alert">{error}</p>
          <button type="button" onClick={onBack}>返回项目</button>
        </section>
      </main>
    );
  }
  if (!project) {
    return <main className="centered-state" role="status">正在加载项目…</main>;
  }

  return (
    <main className="workbench-shell">
      <ProjectHeader
        onBack={() => void returnToProjects()}
        backPending={leaving}
        title={project.title}
        saveStatus={saveStatus}
        onTitleChange={(title) =>
          updateProject((current) => ({ ...current, title }))
        }
      >
        <ExportActions project={project} />
      </ProjectHeader>
      {restoredDraft && <p className="save-status" role="status">已恢复此浏览器的分镜草稿</p>}
      {draftStorageFailed && <p className="save-status" role="alert">浏览器无法保存本地草稿，请等待在线保存完成</p>}
      {draftsToReview.length > 0 && (
        <details className="workbench-drafts">
          <summary>有 {draftsToReview.length} 条本地草稿需要核对</summary>
          <ul>
            {draftsToReview.map((draft) => {
              const shot = project.shots.find(({ id }) => id === draft.shotId);
              const field = project.fields.find(({ id }) => id === draft.fieldId);
              return (
                <li key={JSON.stringify([draft.shotId, draft.fieldId])}>
                  <strong>镜头 {shot?.values.shotNumber || draft.shotId} · {field?.label ?? draft.fieldId}</strong>
                  <p>草稿内容：{draft.value || "（清空）"}</p>
                  <button type="button" onClick={() => discardReviewedDraft(draft)}>丢弃这条草稿</button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {templateMessage ? (
        <p
          aria-label="模板保存状态"
          className="save-status"
          role="status"
        >
          {templateMessage}
        </p>
      ) : null}
      <StoryboardTable
        accountId={user.id}
        tools={
          <div className="workbench-actions">
            {role === "owner" ? (
              <button type="button" onClick={() => setShowMemberManager(true)}>
                成员管理
              </button>
            ) : null}
            <button type="button" onClick={() => setShowFieldSettings(true)}>
              字段设置
            </button>
            <button type="button" onClick={() => setShowProjectSettings(true)}>
              项目设置
            </button>
            <button
              type="button"
              onClick={() => {
                setTemplateMessage("");
                setShowSaveTemplate(true);
              }}
            >
              保存为模板
            </button>
            <span title={user.email}>{user.email}</span>
          </div>
        }
        imageActions={imageActions}
        project={project}
        onChange={updateProject}
      />
      {showFieldSettings ? (
        <FieldSettings
          project={project}
          onChange={updateProject}
          onClose={() => setShowFieldSettings(false)}
        />
      ) : null}
      {showProjectSettings ? (
        <ProjectSettings
          project={project}
          onChange={updateProject}
          onClose={() => setShowProjectSettings(false)}
        />
      ) : null}
      {showMemberManager ? (
        <MemberManager
          gateway={gateway}
          projectId={projectId}
          onClose={() => setShowMemberManager(false)}
        />
      ) : null}
      {showSaveTemplate ? (
        <SaveTemplateDialog
          project={project}
          onClose={() => setShowSaveTemplate(false)}
          onSave={saveTemplate}
        />
      ) : null}
    </main>
  );
}
