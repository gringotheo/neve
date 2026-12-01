interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name, when no visible label is linked with `labelledBy`. */
  label?: string;
  /** id of the element that names the switch (e.g. a list row title). */
  labelledBy?: string;
  /** id of the element that describes it (e.g. a row subtitle). */
  describedBy?: string;
  id?: string;
}

/** On/off switch (iOS style): ink track when on, white knob that slides. */
export function Switch({ checked, onChange, label, labelledBy, describedBy, id }: Props) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" aria-hidden="true" />
    </button>
  );
}
