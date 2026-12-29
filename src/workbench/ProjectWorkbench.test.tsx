import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { FakeStoryboardGateway } from "../data/fakeGateway";
import { ProjectWorkbench } from "./ProjectWorkbench";

beforeEach(() => localStorage.clear());

async function setupProject() {
  const gateway = new FakeStoryboardGateway();
  const owner = await gateway.signUp("owner@example.com", "password123");
  const project = await gateway.createProject("广告片");
  return { gateway, owner, project };
}

it("loads the selected project and returns to the dashboard", async () => {
  const { gateway, owner, project } = await setupProject();
  const onBack = vi.fn();
  const user = userEvent.setup();
  render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={onBack}
      projectId={project.id}
      user={owner}
    />,
  );

  expect(await screen.findByDisplayValue("广告片")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "返回项目" }));
  expect(onBack).toHaveBeenCalledOnce();
});

it("shows export actions after the selected project loads", async () => {
  const { gateway, owner, project } = await setupProject();
  render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={vi.fn()}
      projectId={project.id}
      user={owner}
    />,
  );

  await screen.findByDisplayValue("广告片");

  expect(screen.getByRole("button", { name: "导出文件" })).toBeVisible();
});

it("saves the current project as a template without altering the project", async () => {
  const { gateway, owner, project } = await setupProject();
  const loaded = await gateway.loadProject(project.id);
  await gateway.saveShot(
    project.id,
    {
      ...loaded.shots[0],
      values: {
        ...loaded.shots[0].values,
        frame: JSON.stringify([{ path: `${project.id}/1/frame.png` }]),
      },
    },
    1,
  );
  const projectBeforeSaving = await gateway.loadProject(project.id);
  const createTemplate = vi.spyOn(gateway, "createTemplate");
  const user = userEvent.setup();
  render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={vi.fn()}
      projectId={project.id}
      user={owner}
    />,
  );

  await screen.findByDisplayValue("广告片");
  await user.click(screen.getByRole("button", { name: "保存为模板" }));
  await user.type(screen.getByLabelText("模板名称"), "拍摄模板");
  await user.click(screen.getByRole("button", { name: "保存模板" }));

  expect(createTemplate).toHaveBeenCalledWith(
    project.id,
    "拍摄模板",
    expect.objectContaining({
      shots: [
        expect.objectContaining({
          values: expect.not.objectContaining({ frame: expect.anything() }),
        }),
      ],
    }),
  );
  expect(await screen.findByRole("status", { name: "模板保存状态" })).toHaveTextContent(
    "模板“拍摄模板”已保存",
  );
  expect(await gateway.loadProject(project.id)).toEqual(projectBeforeSaving);
});

it("shows an error when saving the current project as a template fails", async () => {
  const { gateway, owner, project } = await setupProject();
  vi.spyOn(gateway, "createTemplate").mockRejectedValue(new Error("network"));
  const user = userEvent.setup();
  render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={vi.fn()}
      projectId={project.id}
      user={owner}
    />,
  );

  await screen.findByDisplayValue("广告片");
  await user.click(screen.getByRole("button", { name: "保存为模板" }));
  await user.type(screen.getByLabelText("模板名称"), "拍摄模板");
  await user.click(screen.getByRole("button", { name: "保存模板" }));

  const dialog = screen.getByRole("dialog", { name: "保存为模板" });
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "模板保存失败，请稍后重试",
  );
  expect(dialog).toBeVisible();
});

it("persists a title edit and project-specific notes options", async () => {
  const { gateway, owner, project } = await setupProject();
  const user = userEvent.setup();
  render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={vi.fn()}
      projectId={project.id}
      user={owner}
    />,
  );

  const title = await screen.findByLabelText("项目名称");
  await user.clear(title);
  await user.type(title, "新版广告片");
  await user.click(screen.getByRole("button", { name: "字段设置" }));
  await user.click(screen.getByRole("button", { name: "设置备注下拉选项" }));
  await user.type(screen.getByLabelText("新增备注选项"), "补拍");
  await user.click(screen.getByRole("button", { name: "添加备注选项" }));

  expect(await screen.findByDisplayValue("补拍")).toBeVisible();
  expect(await gateway.loadProject(project.id)).toMatchObject({
    title: "新版广告片",
    fields: expect.arrayContaining([
      expect.objectContaining({ id: "notes", options: ["补拍"] }),
    ]),
  });
});

it("shows member management only to the project owner", async () => {
  const gateway = new FakeStoryboardGateway();
  const editor = await gateway.signUp("editor@example.com", "password123");
  await gateway.signOut();
  await gateway.signUp("owner@example.com", "password123");
  const project = await gateway.createProject("共同项目");
  await gateway.inviteMember(project.id, editor.email);

  const ownerView = render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={vi.fn()}
      projectId={project.id}
      user={{ id: "user-2", email: "owner@example.com" }}
    />,
  );
  expect(await screen.findByRole("button", { name: "成员管理" })).toBeVisible();
  ownerView.unmount();

  await gateway.signOut();
  await gateway.signIn("editor@example.com", "password123");
  render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={vi.fn()}
      projectId={project.id}
      user={editor}
    />,
  );
  await screen.findByDisplayValue("共同项目");
  expect(screen.queryByRole("button", { name: "成员管理" })).not.toBeInTheDocument();
});

it("uploads frame images through the online gateway and persists their metadata", async () => {
  const { gateway, owner, project } = await setupProject();
  const uploaded = {
    path: `${project.id}/1/frame/a.png`,
    url: "blob:online-a",
    name: "a.png",
    position: 0,
  };
  vi.spyOn(gateway, "uploadImage").mockResolvedValue(uploaded);

  render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={vi.fn()}
      projectId={project.id}
      user={owner}
    />,
  );

  await userEvent.upload(
    await screen.findByLabelText("画面-1"),
    new File(["a"], "a.png", { type: "image/png" }),
  );

  expect(await screen.findByRole("img", { name: "画面-1-图片1" })).toHaveAttribute(
    "src",
    uploaded.url,
  );
  expect(gateway.uploadImage).toHaveBeenCalledWith(
    expect.objectContaining({
      projectId: project.id,
      shotId: "1",
      fieldId: "frame",
      position: 0,
    }),
  );
  expect(JSON.parse((await gateway.loadProject(project.id)).shots[0].values.frame))
    .toEqual([uploaded]);
});

it("persists five reference images selected together", async () => {
  const { gateway, owner, project } = await setupProject();
  render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={vi.fn()}
      projectId={project.id}
      user={owner}
    />,
  );

  const files = Array.from({ length: 5 }, (_, index) =>
    new File([`reference-${index}`], `reference-${index}.png`, { type: "image/png" }),
  );
  await userEvent.upload(await screen.findByLabelText("参考-1"), files);

  await waitFor(async () => {
    const saved = JSON.parse((await gateway.loadProject(project.id)).shots[0].values.reference);
    expect(saved).toHaveLength(5);
  });
});

it("uploads a frame after reloading a shot whose server version has advanced", async () => {
  const { gateway, owner, project } = await setupProject();
  const initial = await gateway.loadProject(project.id);
  await gateway.saveShot(
    project.id,
    {
      ...initial.shots[0],
      values: { ...initial.shots[0].values, content: "已由其他成员更新" },
    },
    1,
  );

  render(
    <ProjectWorkbench
      gateway={gateway}
      onBack={vi.fn()}
      projectId={project.id}
      user={owner}
    />,
  );

  await userEvent.upload(
    await screen.findByLabelText("画面-1"),
    new File(["frame"], "frame.png", { type: "image/png" }),
  );

  expect(await screen.findByRole("img", { name: "画面-1-图片1" })).toBeVisible();
  expect(JSON.parse((await gateway.loadProject(project.id)).shots[0].values.frame))
    .toHaveLength(1);
});

it("saves edits made during an in-flight save before returning to the project list", async () => {
  const { gateway, owner, project } = await setupProject();
  await gateway.addShot(project.id);
  const onBack = vi.fn();
  const user = userEvent.setup();
  const saveShot = gateway.saveShot.bind(gateway);
  let finishSave!: () => void;
  const pending = new Promise<void>((resolve) => { finishSave = resolve; });
  vi.spyOn(gateway, "saveShot").mockImplementation(async (...args) => {
    await pending;
    return saveShot(...args);
  });
  render(<ProjectWorkbench gateway={gateway} projectId={project.id} user={owner} onBack={onBack} />);

  await user.type(await screen.findByLabelText("场景-1"), "清晨街道");
  await waitFor(() => expect(gateway.saveShot).toHaveBeenCalledOnce());
  await user.type(screen.getByLabelText("场景-2"), "仓库内景");
  await user.click(screen.getByRole("button", { name: "返回项目" }));
  expect(gateway.saveShot).toHaveBeenCalledOnce();
  expect(onBack).not.toHaveBeenCalled();
  finishSave();

  await waitFor(() => expect(onBack).toHaveBeenCalledOnce());
  expect((await gateway.loadProject(project.id)).shots.map((shot) => shot.values.scene))
    .toEqual(["清晨街道", "仓库内景"]);
});

it("keeps unsaved text in the workbench when saving before return fails", async () => {
  const { gateway, owner, project } = await setupProject();
  const onBack = vi.fn();
  const user = userEvent.setup();
  vi.spyOn(gateway, "saveShot").mockRejectedValueOnce(new Error("network"));
  render(<ProjectWorkbench gateway={gateway} projectId={project.id} user={owner} onBack={onBack} />);

  await user.type(await screen.findByLabelText("场景-1"), "清晨街道");
  await user.click(screen.getByRole("button", { name: "返回项目" }));
  expect(await screen.findByText("保存失败，请检查网络后重试")).toBeVisible();
  expect(onBack).not.toHaveBeenCalled();
  expect(screen.getByLabelText("场景-1")).toHaveValue("清晨街道");
  await user.click(screen.getByRole("button", { name: "返回项目" }));
  await waitFor(() => expect(onBack).toHaveBeenCalledOnce());
  expect((await gateway.loadProject(project.id)).shots[0].values.scene).toBe("清晨街道");
});

it("restores an edit after reopening before the automatic save and clears it once saved", async () => {
  const { gateway, owner, project } = await setupProject();
  const saveShot = vi.spyOn(gateway, "saveShot");
  const workbench = <ProjectWorkbench gateway={gateway} projectId={project.id} user={owner} onBack={vi.fn()} />;
  const first = render(workbench);
  fireEvent.change(await screen.findByLabelText("场景-1"), { target: { value: "清晨街道" } });
  first.unmount();
  expect(saveShot).not.toHaveBeenCalled();

  const reopened = render(workbench);
  expect(await screen.findByText("已恢复此浏览器的分镜草稿")).toBeVisible();
  expect(screen.getByLabelText("场景-1")).toHaveValue("清晨街道");
  await waitFor(() => expect(screen.getByText("已在线保存")).toBeVisible());
  reopened.unmount();

  render(workbench);
  expect(await screen.findByLabelText("场景-1")).toHaveValue("清晨街道");
  expect(screen.queryByText("已恢复此浏览器的分镜草稿")).not.toBeInTheDocument();
  expect(saveShot).toHaveBeenCalledOnce();
});

it("keeps the online value when someone edited the same cell while the local draft was closed", async () => {
  const { gateway, owner, project } = await setupProject();
  const workbench = <ProjectWorkbench gateway={gateway} projectId={project.id} user={owner} onBack={vi.fn()} />;
  const first = render(workbench);
  fireEvent.change(await screen.findByLabelText("场景-1"), { target: { value: "清晨街道" } });
  first.unmount();

  const { shots: [shot] } = await gateway.loadProject(project.id);
  await gateway.saveShot(project.id, { ...shot, values: { ...shot.values, scene: "仓库内景" } }, 1);
  const saveShot = vi.spyOn(gateway, "saveShot");
  render(workbench);

  expect(await screen.findByLabelText("场景-1")).toHaveValue("仓库内景");
  await userEvent.click(screen.getByText("有 1 条本地草稿需要核对"));
  expect(screen.getByText(/草稿内容：清晨街道/)).toBeVisible();
  expect(saveShot).not.toHaveBeenCalled();
});

it("keeps the workbench open when offline and retries saving when the browser comes back online", async () => {
  const { gateway, owner, project } = await setupProject();
  render(<ProjectWorkbench gateway={gateway} projectId={project.id} user={owner} onBack={vi.fn()} />);
  const input = await screen.findByLabelText("场景-1");
  vi.spyOn(gateway, "loadProject").mockRejectedValueOnce(new Error("offline"));
  vi.spyOn(gateway, "saveShot").mockRejectedValueOnce(new Error("offline"));
  fireEvent.change(input, { target: { value: "清晨街道" } });

  expect(await screen.findByText("保存失败，请检查网络后重试")).toBeVisible();
  expect(input).toHaveValue("清晨街道");
  fireEvent(window, new Event("online"));

  await waitFor(() => expect(screen.getByText("已在线保存")).toBeVisible());
  expect((await gateway.loadProject(project.id)).shots[0].values.scene).toBe("清晨街道");
});

it("scopes local drafts to the signed-in account and project", async () => {
  const { gateway, owner, project } = await setupProject();
  const otherProject = await gateway.createProject("另一项目");
  const open = (projectId: string, user = owner) => render(
    <ProjectWorkbench gateway={gateway} projectId={projectId} user={user} onBack={vi.fn()} />,
  );

  const first = open(project.id);
  fireEvent.change(await screen.findByLabelText("场景-1"), { target: { value: "清晨街道" } });
  first.unmount();

  const other = open(otherProject.id);
  expect(await screen.findByLabelText("场景-1")).toHaveValue("");
  other.unmount();

  open(project.id, { id: "other-account", email: "editor@example.com" });
  expect(await screen.findByLabelText("场景-1")).toHaveValue("");
});
