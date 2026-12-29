const historyLimit = 20;

export function inputHistoryKey(accountId: string, projectId: string): string {
  return "storyboard:input-history:" + JSON.stringify([accountId, projectId]);
}

export function readInputHistory(key: string): Map<string, string[]> {
  const history = new Map<string, string[]>();
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(entries)) return history;

    for (const entry of entries) {
      if (!Array.isArray(entry) || typeof entry[0] !== "string" || !Array.isArray(entry[1])) continue;
      const values = entry[1].filter((value): value is string =>
        typeof value === "string" && value.trim().length > 0,
      );
      history.set(entry[0], [...new Set(values)].slice(0, historyLimit));
    }
  } catch {
    // Reuse values in the current project when browser storage is unavailable.
  }
  return history;
}

export function rememberInput(
  key: string,
  fallback: Map<string, string[]>,
  fieldId: string,
  entries: string[],
): Map<string, string[]> {
  const history = new Map([...fallback, ...readInputHistory(key)]);
  const values = history.get(fieldId) ?? [];
  history.set(fieldId, [...new Set([...entries, ...values])].slice(0, historyLimit));
  try {
    localStorage.setItem(key, JSON.stringify([...history]));
  } catch {
    // Keep recent inputs available in the workbench for this session.
  }
  return history;
}
