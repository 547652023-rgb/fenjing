import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createProject } from "../domain/storyboard";
import { CallSheet } from "./CallSheet";
import { buildCallSheetSnapshot } from "../domain/callSheet";
import * as excel from "../export/excelExport";

it("creates a call-sheet preview from the selected shooting day", () => {
  const project = createProject();
  project.title = "夜景广告";
  project.scenes = [{ id: "scene-1", number: "1", name: "天台", intExt: "EXT", dayNight: "NIGHT", targetDurationSeconds: "15", shootDate: "2026-08-13", notes: "高空作业", collapsed: false }];
  project.shots = [{ id: "shot-1", sceneId: "scene-1", values: { shotNumber: "1", productionStatus: "待拍" } }];
  render(<CallSheet project={project} />);
  expect(screen.getByRole("heading", { name: "2026-08-13 拍摄通告" })).toBeVisible();
  expect(screen.getByText("场次 1 · 天台")).toBeVisible();
  expect(screen.getByText(/高空作业/)).toBeVisible();
  expect(screen.getByText("1 个镜头 · 15 秒")).toBeVisible();
});

it("publishes the current shooting-day snapshot and labels superseded versions", () => {
  const project = createProject();
  project.title = "夜景广告";
  project.scenes = [{ id: "scene-1", number: "1", name: "天台", intExt: "EXT", dayNight: "NIGHT", targetDurationSeconds: "15", shootDate: "2026-08-13", notes: "高空作业", collapsed: false }];
  project.shots = [{ id: "shot-1", sceneId: "scene-1", values: { shotNumber: "1", productionStatus: "待拍" } }];
  const onPublish = vi.fn();

  render(<CallSheet
    project={project}
    onPublish={onPublish}
    versions={[
      { id: "v2", projectId: "project", shootDate: "2026-08-13", versionNumber: 2, snapshot: {}, publishedBy: "producer@example.com", publishedAt: "2026-08-10T09:00:00.000Z" },
      { id: "v1", projectId: "project", shootDate: "2026-08-13", versionNumber: 1, snapshot: {}, publishedBy: "producer@example.com", publishedAt: "2026-08-10T08:00:00.000Z" },
    ]}
  />);

  fireEvent.click(screen.getByRole("button", { name: "发布 V3" }));
  expect(onPublish).toHaveBeenCalledWith("2026-08-13", expect.objectContaining({ projectTitle: "夜景广告" }));
  expect(screen.getByText("V1 · 已被 V2 替代")).toBeVisible();
});

it("exports the frozen date and text after live shots and scheduling have changed", async () => {
  const project = createProject();
  project.title = "原片名";
  project.scenes = [
    { id: "first", number: "1", name: "广场", intExt: "EXT", dayNight: "NIGHT", targetDurationSeconds: "15", shootDate: "2026-08-13", notes: "原集合点", collapsed: false },
    { id: "other", number: "2", name: "另一拍摄日", intExt: "INT", dayNight: "DAY", targetDurationSeconds: "10", shootDate: "2026-08-16", notes: "", collapsed: false },
  ];
  project.shots = [
    { id: "a", sceneId: "first", values: { shotNumber: "1", content: "原镜头", frame: "旧图片链接" } },
    { id: "b", sceneId: "other", values: { shotNumber: "2", content: "另一日镜头" } },
  ];
  const snapshot = buildCallSheetSnapshot(project, "2026-08-13");
  const version = {
    id: "v1", projectId: project.id, shootDate: "2026-08-13", versionNumber: 1, snapshot,
    publishedBy: "制片", publishedAt: "2026-08-10T08:00:00.000Z",
  };
  project.title = "新片名";
  project.scenes[0].shootDate = "2026-08-15";
  project.scenes[0].notes = "新集合点";
  project.shots[0].values.content = "新镜头";
  const exportExcel = vi.spyOn(excel, "exportStoryboardExcel").mockResolvedValue(undefined);

  try {
    render(<CallSheet project={project} versions={[version]} />);
    expect(screen.queryByRole("button", { name: "导出草稿" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "下载已发布 V1" }));
    fireEvent.click(screen.getByRole("button", { name: /Excel/ }));
    expect(exportExcel).toHaveBeenCalledWith(expect.objectContaining({
      title: "原片名", shots: [
        { id: "a", values: expect.objectContaining({ content: "原镜头", setup: expect.stringContaining("原集合点") }) },
      ],
    }), expect.objectContaining({ documentLabel: "拍摄通告 · 2026-08-13 · V1" }));
    expect(JSON.stringify(exportExcel.mock.calls[0][0])).not.toContain("旧图片链接");
    fireEvent.change(screen.getByRole("combobox", { name: "选择拍摄日" }), { target: { value: "2026-08-15" } });
    expect(await screen.findByRole("button", { name: "导出草稿" })).toBeVisible();
  } finally {
    exportExcel.mockRestore();
  }
});
