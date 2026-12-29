import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  addShot,
  deleteShot,
  moveShot,
  updateShotValue,
  type FieldDefinition,
  type ProjectUpdate,
  type StoryboardProject,
} from "../domain/storyboard";
import { ImageCell } from "./ImageCell";
import { EditableSelect } from "../workbench/EditableSelect";
import type { RemoteImage } from "../domain/models";
import { inputHistoryKey, readInputHistory, rememberInput } from "../storage/inputHistory";

export type StoryboardImageActions = {
  upload: (
    shotId: string,
    fieldId: string,
    currentImages: RemoteImage[],
    files: File[],
  ) => Promise<RemoteImage[]>;
  remove: (
    shotId: string,
    fieldId: string,
    currentImages: RemoteImage[],
    image: RemoteImage,
  ) => Promise<void>;
};

type StoryboardTableProps = {
  project: StoryboardProject;
  onChange: (update: ProjectUpdate) => void;
  tools?: React.ReactNode;
  imageActions?: StoryboardImageActions;
  accountId?: string;
};

export function parseRemoteImages(value: string): RemoteImage[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((image): image is RemoteImage =>
      Boolean(
        image &&
          typeof image === "object" &&
          "path" in image &&
          typeof image.path === "string" &&
          "url" in image &&
          typeof image.url === "string" &&
          "name" in image &&
          typeof image.name === "string" &&
          "position" in image &&
          typeof image.position === "number",
      ),
    );
  } catch {
    return [];
  }
}

function inputTypeFor(field: FieldDefinition): "date" | "number" | "text" {
  if (field.type === "date" || field.type === "number") {
    return field.type;
  }

  return "text";
}

function columnWidth(field: FieldDefinition): string {
  if (field.id === "shotNumber") return "4rem";
  if (field.id === "content") return "19rem";
  const minimum = field.type === "image" ? 14 : field.type === "number" ? 6 : field.type === "singleSelect" ? 7 : 11;
  return `${Math.max(minimum, field.label.length + 3)}rem`;
}

function maxImagesFor(field: FieldDefinition): number {
  return field.id === "frame" || field.id === "reference" ? 5 : 1;
}

export function StoryboardTable({ project, onChange, imageActions, tools, accountId = "" }: StoryboardTableProps) {
  const [draggedShotId, setDraggedShotId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [focusedShotId, setFocusedShotId] = useState<string | null>(null);
  const searchTerm = search.trim().normalize("NFKC").toLocaleLowerCase();
  const matchingShots = searchTerm ? new Set(project.shots.filter(({ values }) =>
    ["shotNumber", "scene", "content", "notes"].some((fieldId) =>
      values[fieldId]?.normalize("NFKC").toLocaleLowerCase().includes(searchTerm),
    ),
  ).map(({ id }) => id)) : undefined;
  const filtering = Boolean(matchingShots);
  const historyKey = inputHistoryKey(accountId, project.id);
  const storedHistory = useMemo(() => readInputHistory(historyKey), [historyKey]);
  const [recent, setRecent] = useState<{ key: string; values: Map<string, string[]> }>();
  const history = recent?.key === historyKey ? recent.values : storedHistory;
  const [picker, setPicker] = useState<{ key: string; shotId: string; fieldId: string }>();
  const focusedInput = useRef<{ element: HTMLInputElement; value: string }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const visibleFields = project.fields
    .filter((field) => field.visible)
    .sort((left, right) => left.order - right.order);

  const tableId = useId();
  const lists = new Map<string, { id: string; values: Set<string> }>();
  for (const field of visibleFields) {
    if (
      inputTypeFor(field) !== "text" ||
      field.type === "image" ||
      (field.type === "singleSelect" && field.allowCustomValue === false)
    ) continue;

    const values = new Set(history.get(field.id));
    if (field.type === "singleSelect") field.options?.forEach((option) => values.add(option));
    for (const shot of project.shots) {
      const value = shot.values[field.id]?.trim();
      if (value) values.add(value);
    }
    lists.set(field.id, { id: tableId + "-" + lists.size, values });
  }

  const activePicker = picker?.key === historyKey ? picker : undefined;
  const pickerField = visibleFields.find(({ id }) => id === activePicker?.fieldId);
  const pickerShot = project.shots.find(({ id }) => id === activePicker?.shotId);
  const pickerList = pickerField && pickerShot ? lists.get(pickerField.id) : undefined;
  const pickerOpen = Boolean(pickerList);

  useEffect(() => {
    const element = dialog.current;
    if (!pickerOpen || !element || element.open) return;
    if (element.showModal) element.showModal();
    else element.open = true;
  }, [pickerOpen]);

  function closePicker() {
    if (dialog.current?.close) dialog.current.close();
    setPicker(undefined);
    opener.current?.focus();
  }

  function record(fieldId: string, ...values: string[]) {
    const entries = values.map((value) => value.trim()).filter(Boolean);
    if (!entries.length) return;
    setRecent({ key: historyKey, values: rememberInput(historyKey, history, fieldId, entries) });
  }

  function changeCell(shotId: string, fieldId: string, value: string) {
    onChange((latest) => updateShotValue(latest, shotId, fieldId, value));
  }

  return (
    <section className="storyboard-panel" aria-label="分镜表格区域">
      <div className="storyboard-toolbar">
        <p>{project.shots.length} 个镜头</p>
        <span>{project.aspectRatio || "16:9"}</span>
        <div className="storyboard-search">
          <input type="search" aria-label="搜索镜头" placeholder="搜索镜号、场景、内容或备注"
            value={search} onChange={(event) => {
              setDraggedShotId(null);
              setSearch(event.target.value);
            }} />
          {search && <button type="button" onClick={() => setSearch("")}>清除</button>}
        </div>
        {tools}
        <button type="button" onClick={() => {
          setSearch("");
          onChange(addShot(project));
        }}>
          <span aria-hidden="true">＋</span> 新增镜头
        </button>
      </div>
      {matchingShots && (
        <p className="storyboard-search-status" role="status">
          {matchingShots.size ? `找到 ${matchingShots.size} 个镜头` : "没有匹配的镜头"}
        </p>
      )}
      {Array.from(lists, ([fieldId, { id, values }]) => (
        <datalist key={fieldId} id={id}>
          {Array.from(values, (value) => <option key={value} value={value} />)}
        </datalist>
      ))}
      <div className="storyboard-table-scroll">
        <table className="storyboard-table">
          <thead>
            <tr>
              <th className="sticky-shot-actions" scope="col">
                操作
              </th>
              {visibleFields.map((field) => (
                <th
                  className={field.id === "shotNumber" ? "sticky-shot-number" : undefined}
                  data-field-type={field.type}
                  key={field.id}
                  scope="col"
                  style={{ minWidth: columnWidth(field) }}
                >
                  {field.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {project.shots.map((shot, shotIndex) => (
              matchingShots && !matchingShots.has(shot.id) && focusedShotId !== shot.id ? null : <tr
                aria-label={`镜头 ${shot.id}`}
                key={shot.id}
                onFocus={() => setFocusedShotId(shot.id)}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setFocusedShotId(null);
                }}
                onDragOver={(event) => {
                  if (!filtering) event.preventDefault();
                }}
                onDrop={() => {
                  if (filtering || draggedShotId === null) {
                    return;
                  }
                  onChange((latestProject) => {
                    const targetIndex = latestProject.shots.findIndex(
                      (latestShot) => latestShot.id === shot.id,
                    );
                    return moveShot(latestProject, draggedShotId, targetIndex);
                  });
                  setDraggedShotId(null);
                }}
              >
                <td className="sticky-shot-actions shot-actions">
                  <button
                    aria-label={`拖动镜头 ${shot.id}`}
                    className="shot-actions__drag"
                    draggable={!filtering}
                    disabled={filtering}
                    title={filtering ? "清除搜索后可排序" : "拖动排序"}
                    type="button"
                    onDragEnd={() => setDraggedShotId(null)}
                    onDragStart={() => setDraggedShotId(shot.id)}
                  >
                    ⋮⋮
                  </button>
                  <button
                    aria-label={`上移镜头 ${shot.id}`}
                    disabled={filtering || shotIndex === 0}
                    title="上移"
                    type="button"
                    onClick={() =>
                      onChange((latestProject) => {
                        const index = latestProject.shots.findIndex(
                          (latestShot) => latestShot.id === shot.id,
                        );
                        return moveShot(latestProject, shot.id, index - 1);
                      })
                    }
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`下移镜头 ${shot.id}`}
                    disabled={filtering || shotIndex === project.shots.length - 1}
                    title="下移"
                    type="button"
                    onClick={() =>
                      onChange((latestProject) => {
                        const index = latestProject.shots.findIndex(
                          (latestShot) => latestShot.id === shot.id,
                        );
                        return moveShot(latestProject, shot.id, index + 1);
                      })
                    }
                  >
                    ↓
                  </button>
                  <button
                    aria-label={`删除镜头 ${shot.id}`}
                    className="shot-actions__delete"
                    title="删除"
                    type="button"
                    onClick={() => {
                      if (window.confirm("确定删除这个镜头吗？")) {
                        onChange((latestProject) =>
                          deleteShot(latestProject, shot.id),
                        );
                      }
                    }}
                  >
                    ×
                  </button>
                </td>
                {visibleFields.map((field) => (
                  <td
                    className={
                      field.id === "shotNumber"
                        ? "sticky-shot-number"
                        : field.type === "image"
                          ? "image-table-cell"
                          : undefined
                    }
                    data-field-type={field.type}
                    key={field.id}
                  >
                    {field.type === "image" && imageActions ? (
                      <ImageCell
                        images={parseRemoteImages(shot.values[field.id] ?? "")}
                        label={`${field.label}-${shot.id}`}
                        maxImages={maxImagesFor(field)}
                        onUpload={(files) =>
                          imageActions.upload(
                            shot.id,
                            field.id,
                            parseRemoteImages(shot.values[field.id] ?? ""),
                            files,
                          )
                        }
                        onRemove={(image) =>
                          imageActions.remove(
                            shot.id,
                            field.id,
                            parseRemoteImages(shot.values[field.id] ?? ""),
                            image,
                          )
                        }
                      />
                    ) : field.type === "image" ? (
                      <ImageCell
                        label={`${field.label}-${shot.id}`}
                        maxImages={maxImagesFor(field)}
                        value={shot.values[field.id] ?? ""}
                        onChange={(value) =>
                          onChange((latestProject) =>
                            updateShotValue(latestProject, shot.id, field.id, value),
                          )
                        }
                      />
                    ) : (
                      <div
                        className="storyboard-cell-editor"
                        onFocus={(event) => {
                          if (lists.has(field.id) && event.target instanceof HTMLInputElement) {
                            focusedInput.current = { element: event.target, value: event.target.value };
                          }
                        }}
                        onBlur={(event) => {
                          const original = focusedInput.current;
                          if (original?.element === event.target) {
                            focusedInput.current = undefined;
                            const value = original.element.value;
                            if (value !== original.value) record(field.id, value, original.value);
                          }
                        }}
                      >
                        {field.type === "singleSelect" ? (
                          <EditableSelect
                            allowCustomValue={field.allowCustomValue ?? true}
                            label={`${field.label}-${shot.id}`}
                            listId={lists.get(field.id)?.id}
                            options={field.options ?? []}
                            value={shot.values[field.id] ?? ""}
                            onChange={(value) => changeCell(shot.id, field.id, value)}
                          />
                        ) : (
                          <input
                            aria-label={`${field.label}-${shot.id}`}
                            autoComplete={lists.has(field.id) ? "off" : undefined}
                            list={lists.get(field.id)?.id}
                            type={inputTypeFor(field)}
                            value={shot.values[field.id] ?? ""}
                            onChange={(event) => changeCell(shot.id, field.id, event.currentTarget.value)}
                          />
                        )}
                        {Boolean(lists.get(field.id)?.values.size) && (
                          <button
                            type="button"
                            className="storyboard-cell-history"
                            aria-label={`最近用过：${field.label}-${shot.id}`}
                            aria-haspopup="dialog"
                            onClick={(event) => {
                              opener.current = event.currentTarget;
                              setPicker({ key: historyKey, shotId: shot.id, fieldId: field.id });
                            }}
                          >
                            历史
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pickerList && pickerField && pickerShot && (
        <dialog
          ref={dialog}
          className="storyboard-history-dialog"
          aria-label={`${pickerField.label} · 最近用过`}
          onCancel={(event) => { event.preventDefault(); closePicker(); }}
        >
          <div className="storyboard-history-heading">
            <h2>{pickerField.label} · 最近用过</h2>
            <button type="button" onClick={closePicker}>关闭</button>
          </div>
          <ul>
            {Array.from(pickerList.values, (value) => (
              <li key={value}>
                <button type="button" onClick={() => {
                  record(pickerField.id, value, pickerShot.values[pickerField.id] ?? "");
                  changeCell(pickerShot.id, pickerField.id, value);
                  closePicker();
                }}>
                  {value}
                </button>
              </li>
            ))}
          </ul>
        </dialog>
      )}
    </section>
  );
}
