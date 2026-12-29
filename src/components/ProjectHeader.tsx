import type { SaveState } from "../domain/models";

type ProjectHeaderProps = {
  onBack: () => void;
  backPending?: boolean;
  children: React.ReactNode;
  title: string;
  onTitleChange: (title: string) => void;
  saveStatus: SaveState;
};

export function ProjectHeader({ title, onTitleChange, saveStatus, onBack, backPending, children }: ProjectHeaderProps) {
  return (
    <header className="project-header">
      <button className="project-back" type="button" disabled={backPending} onClick={onBack}>
        <span aria-hidden="true">←</span> 返回项目
      </button>
      <h1>分镜工作台</h1>
      <label className="project-title">
        <input
          aria-label="项目名称"
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
        />
      </label>
      <p className="save-status" role="status">
        {saveStatus === "saved"
          ? "已在线保存"
          : saveStatus === "saving"
            ? "正在保存…"
            : saveStatus === "offline"
              ? "当前离线，修改尚未保存"
              : saveStatus === "reconnecting"
                ? "正在重新连接…"
                : saveStatus === "conflict"
                  ? "内容已被其他成员更新"
                  : "保存失败，请检查网络后重试"}
      </p>
      {children}
    </header>
  );
}
