import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { addShot, createProject, type StoryboardProject } from "../domain/storyboard";
import { ExportActions } from "./ExportActions";
import { buildExportModel, type ExportOptions } from "./storyboardExport";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

it("opens export settings and passes a temporary logo to the selected exporter", async () => {
  const project = createProject();
  const pending = deferred<void>();
  const exportExcel = vi.fn(() => pending.promise);
  const exportPdf = vi.fn(async () => {});
  const user = userEvent.setup();

  render(
    <ExportActions
      exportExcel={exportExcel}
      exportPdf={exportPdf}
      project={project}
    />,
  );

  expect(screen.getByRole("button", { name: "导出文件" })).toBeVisible();

  await user.click(screen.getByRole("button", { name: "导出文件" }));

  expect(screen.getByText(`项目名称：${project.title}`)).toBeVisible();
  expect(screen.getByText("画幅比例：16:9")).toBeVisible();
  expect(screen.getByText("镜头总数：1")).toBeVisible();
  const logo = new File(["logo"], "logo.png", { type: "image/png" });
  await user.upload(screen.getByLabelText("本次导出 Logo"), logo);
  expect(screen.getByText("logo.png")).toBeVisible();

  await user.click(screen.getByRole("button", { name: "导出 Excel" }));

  expect(exportExcel).toHaveBeenCalledWith(project, expect.objectContaining({
    logo: expect.objectContaining({ name: "logo.png", url: expect.any(String) }),
  }));
  expect(screen.getByRole("button", { name: "正在导出 Excel…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "导出 PDF" })).toBeDisabled();

  pending.resolve();
  expect(await screen.findByRole("button", { name: "导出文件" })).toBeEnabled();
});

it("uses the built-in 大拍档 logo when no temporary logo is selected", async () => {
  const project = createProject();
  const exportExcel = vi.fn(async () => {});
  const user = userEvent.setup();

  render(<ExportActions exportExcel={exportExcel} exportPdf={async () => {}} project={project} />);
  await user.click(screen.getByRole("button", { name: "导出文件" }));
  expect(screen.getByText("大拍档logo.png")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "导出 Excel" }));

  expect(exportExcel).toHaveBeenCalledWith(project, expect.objectContaining({
    logo: expect.objectContaining({ name: "大拍档logo.png", type: "image/png" }),
  }));
});

it("keeps settings open after an export error and clears the temporary logo when closed", async () => {
  const project = createProject();
  const pending = deferred<void>();
  const user = userEvent.setup();

  render(
    <ExportActions
      exportExcel={() => pending.promise}
      exportPdf={async () => {}}
      project={project}
    />,
  );

  await user.click(screen.getByRole("button", { name: "导出文件" }));
  const logo = new File(["logo"], "logo.png", { type: "image/png" });
  await user.upload(screen.getByLabelText("本次导出 Logo"), logo);
  await user.click(screen.getByRole("button", { name: "导出 Excel" }));
  pending.reject(new Error("download failed"));

  expect(await screen.findByRole("alert")).toHaveTextContent("导出失败，请稍后重试");
  expect(screen.getByRole("button", { name: "导出 Excel" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "导出 PDF" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "取消" }));
  await user.click(screen.getByRole("button", { name: "导出文件" }));
  expect(screen.queryByText("logo.png")).not.toBeInTheDocument();
});

it("exports the selected row range and columns in both formats without changing the project", async () => {
  const project = addShot(addShot(createProject()));
  project.shots[1].values.shotNumber = "20";
  project.fields.find(({ id }) => id === "scene")!.visible = false;
  const exportExcel = vi.fn(async (_project: StoryboardProject, _options?: ExportOptions) => {});
  const exportPdf = vi.fn(async (_project: StoryboardProject, _options?: ExportOptions) => {});
  const user = userEvent.setup();
  render(<ExportActions project={project} exportExcel={exportExcel} exportPdf={exportPdf} />);

  async function selectScope() {
    await user.click(screen.getByRole("button", { name: "导出文件" }));
    expect(screen.getByLabelText("起始行")).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: "内容" })).toBeChecked();
    await user.type(screen.getByLabelText("起始行"), "2");
    const last = screen.getByLabelText("结束行");
    await user.type(last, "1");
    expect(screen.getByRole("button", { name: "导出 PDF" })).toBeDisabled();
    await user.clear(last);
    await user.type(last, "2");
    await user.click(screen.getByRole("button", { name: "清空选择" }));
    expect(screen.getByRole("button", { name: "导出 Excel" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /场景/ }));
    await user.click(screen.getByRole("checkbox", { name: "镜号" }));
  }

  await selectScope();
  await user.click(screen.getByRole("button", { name: "导出 PDF" }));
  await selectScope();
  await user.click(screen.getByRole("button", { name: "导出 Excel" }));

  for (const exporter of [exportPdf, exportExcel]) {
    const [exportProject, options] = exporter.mock.calls[0];
    const model = buildExportModel(exportProject, options);
    expect(model.fields.map(({ id }) => id)).toEqual(["shotNumber", "scene"]);
    expect(model.shotCount).toBe(1);
    expect(model.rows[0].cells[0].text).toBe("20");
  }
  expect(project.shots).toHaveLength(3);
  expect(project.fields.find(({ id }) => id === "scene")!.visible).toBe(false);
});
