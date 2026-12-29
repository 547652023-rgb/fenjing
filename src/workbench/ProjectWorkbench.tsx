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
          if (!localShot) return shot;

          const values = { ...shot.values };
          for (const field of loaded.fields) {
            if (dirtyFields.current.has(`${shot.id}:${field.id}`)) {
              values[field.id] = localShot.values[field.id] ?? "";
            }
          }
          return { ...shot, values };
        }),
      };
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
    } catch {
      setError("项目加载失败或你已失去访问权限");
    }
  }, [gateway, projectId]);

  useEffect(() => {
    void reload();
    return () => {
      if (cellSaveTimer.current !== null) clearTimeout(cellSaveTimer.current);
      cellSaveTimer.current = null;
    };
  }, [reload]);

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
      setProject((current) => {
        if (!current) return current;
        const next = {
          ...current,
          shots: current.shots.filter((shot) => shot.id !== event.shotId),
        };
        projectRef.current = next;
        return next;
      });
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
    setProject((current) => {
      if (!current) return current;
      const next = {
        ...current,
        shots: current.shots.map((shot) => {
          if (shot.id !== event.shot.shot.id) return shot;
          const values = { ...event.shot.shot.values };
          if (previousServerShot) {
            Object.keys(shot.values).forEach((fieldId) => {
              if (dirtyFields.current.has(`${shot.id}:${fieldId}`)) {
                values[fieldId] = shot.values[fieldId];
              }
            });
          }
          return { ...event.shot.shot, values };
        }),
      };
      projectRef.current = next;
      return next;
    });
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
      }
      await reload();
      setSaveStatus(code === "conflict" ? "conflict" : "error");
      return false;
    }
  }

  function flushCellEdits() {
    if (cellSaveTimer.current !== null) clearTimeout(cellSaveTimer.current);
    cellSaveTimer.current = null;

    cellSaves.current = cellSaves.current.then(async () => {
      const latest = projectRef.current;
      const server = serverProject.current;
      if (!latest || !server || latest.id !== projectId || server.id !== projectId) return false;

      const next = {
        ...server,
        shots: server.shots.map((shot) => {
          const edited = latest.shots.find((candidate) => candidate.id === shot.id);
          if (!edited) return shot;

          const values = { ...shot.values };
          for (const [fieldId, value] of Object.entries(edited.values)) {
            if (dirtyFields.current.has(`${shot.id}:${fieldId}`)) values[fieldId] = value;
          }
          return { ...shot, values };
        }),
      };
      return persistChange(server, next);
    });
    return cellSaves.current;
  }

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
    setProject((current) => {
      if (!current) return current;
      const next = typeof update === "function" ? update(current) : update;
      projectRef.current = next;
      const changedShots = next.shots.filter((nextShot) => {
        const previousShot = current.shots.find((shot) => shot.id === nextShot.id);
        return previousShot &&
          JSON.stringify(previousShot.values) !== JSON.stringify(nextShot.values);
      });
      changedShots.forEach((nextShot) => {
        const previousShot = current.shots.find((shot) => shot.id === nextShot.id)!;
        Object.keys(nextShot.values).forEach((fieldId) => {
          if (previousShot.values[fieldId] !== nextShot.values[fieldId]) {
            dirtyFields.current.add(`${nextShot.id}:${fieldId}`);
          }
        });
      });
      const onlyCellValuesChanged =
        changedShots.length > 0 &&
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
      return next;
    });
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
