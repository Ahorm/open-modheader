interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  showState?: boolean;
  stateOn?: string;
  stateOff?: string;
  disabled?: boolean;
}

/** Accessible switch with visible text state (spec §15: color is never the only indicator). */
export function Toggle({ checked, onChange, label, showState, stateOn, stateOff, disabled }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="toggle"
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="track">
        <span className="thumb" />
      </span>
      {showState && <span className="state-text">{checked ? (stateOn ?? 'ON') : (stateOff ?? 'OFF')}</span>}
    </button>
  );
}
