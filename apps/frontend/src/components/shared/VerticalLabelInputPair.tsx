import { useId } from "react";

interface Props {
  label?: string
  bolded?: boolean
  value?: string
  readOnly?: boolean
  onChangeFunction?: (newValue: string) => void
}

export default function VerticalLabelInputPair({
  label,
  bolded = true,
  value = "",
  readOnly = false,
  onChangeFunction,
}: Props) {
  // The label names the box for screen readers, and clicking it puts the cursor in the box.
  const id = useId();
  return (
    <div className="flex flex-col gap-2 w-full">
      {label && (
        <div>
          <label htmlFor={id} className={`${bolded ? "font-semibold" : ""}`}>{label}</label>
        </div>
      )}

      <div className="flex-1 flex items-center">
        <textarea
          id={id}
          className="bg-background border border-input rounded-md w-full h-full p-2 text-foreground placeholder:text-muted-foreground"
          value={value}
          readOnly={readOnly}
          onChange={e => {
            if (onChangeFunction) onChangeFunction(e.target.value);
          }}
        />
      </div>
    </div>
  );
}
