export type CellDraft = {
  shotId: string;
  fieldId: string;
  baseValue: string;
  value: string;
};

export function cellDraftKey(userId: string, projectId: string): string {
  return "storyboard:cell-drafts:" + JSON.stringify([userId, projectId]);
}

export function readCellDrafts(key: string): CellDraft[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((draft): draft is CellDraft =>
      draft &&
      typeof draft.shotId === "string" &&
      typeof draft.fieldId === "string" &&
      typeof draft.baseValue === "string" &&
      typeof draft.value === "string",
    );
  } catch {
    return [];
  }
}

export function changeCellDrafts(key: string, update: (drafts: CellDraft[]) => CellDraft[]): boolean {
  const drafts = update(readCellDrafts(key));
  try {
    if (drafts.length) localStorage.setItem(key, JSON.stringify(drafts));
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function sameCell(left: CellDraft, right: CellDraft): boolean {
  return left.shotId === right.shotId && left.fieldId === right.fieldId;
}
