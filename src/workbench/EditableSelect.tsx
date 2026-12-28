type EditableSelectProps = {
  listId?: string;
  label: string;
  value: string;
  options: string[];
  allowCustomValue: boolean;
  onChange: (value: string) => void;
};

function listIdFor(label: string): string {
  return `options-${label.replace(/[^\p{L}\p{N}]+/gu, "-")}`;
}

export function EditableSelect({
  listId: sharedListId,
  label,
  value,
  options,
  allowCustomValue,
  onChange,
}: EditableSelectProps) {
  if (!allowCustomValue) {
    return (
      <select
        aria-label={label}
        data-allow-custom="false"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="" />
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }

  const listId = sharedListId ?? listIdFor(label);
  return (
    <>
      <input
        aria-label={label}
        data-allow-custom="true"
        autoComplete="off"
        list={listId}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {!sharedListId && (
        <datalist id={listId}>
          {options.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      )}
    </>
  );
}
