import { useState } from "react";

/**
 * One setting, on or off. Still a checkbox to forms, keyboards and VoiceOver.
 * It moves at once; if onChange returns a promise, the saved value shows when that settles.
 */
export default function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => unknown;
}) {
  const [pending, setPending] = useState<boolean>();
  return (
    <label className="ms-toggle">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={pending ?? checked}
        disabled={disabled}
        onChange={async (e) => {
          const on = e.target.checked;
          setPending(on);
          try {
            await onChange(on);
          } finally {
            setPending(undefined);
          }
        }}
      />
    </label>
  );
}
