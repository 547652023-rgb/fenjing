import type { SaveState } from "../domain/models";
import type { ReactNode } from "react";

type ProjectHeaderProps = {
  title: string;
  onTitleChange: (title: string) => void;
  saveStatus: SaveState;
  onBack: () => void;
  children?: ReactNode;
};

export function ProjectHeader({ title, onTitleChange, saveStatus, onBack, children }: ProjectHeaderProps) {
  return (
    <header className="project-header">
      <h1 className="sr-only">{title || "未命名项目"}</h1>
      <button type="button" className="project-header__back" onClick={onBack}>返回项目</button>
      <label className="project-title">
        <input
          aria-label="项目名称"
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
        />
      </label>
      <p className="save-status" role="status" data-status={saveStatus}>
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
      <div className="project-header__actions">{children}</div>
    </header>
  );
}
