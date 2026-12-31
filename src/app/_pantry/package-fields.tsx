"use client";

import { formatQuantity } from "@/modules/kitchen/ingredients";
import type { PackageSize } from "@/modules/kitchen/amounts";
import { unitLabels } from "@/modules/kitchen/vocabulary";
import { packageUnits } from "@/modules/pantry/vocabulary";
import { quantityField } from "./pantry-text";

/** As typed: an empty quantity means the size is not known. */
export type PackageFieldValue = { quantity: string; unit: string };

export const packageField = (size: PackageSize | null | undefined): PackageFieldValue =>
  size ? { quantity: quantityField(size.quantity), unit: size.unit } : { quantity: "", unit: "" };

/** "Opakowanie ma": how much one package holds. `suggestion`: the size this product had last, offered while the field is empty. */
export function PackageFields({ names, value, onChange, product, disabled = false, suggestion, refusedBy }: {
  names: { quantity: string; unit: string };
  value: PackageFieldValue;
  onChange: (value: PackageFieldValue) => void;
  /** Tells apart the fields of several products on one screen. */
  product?: string;
  disabled?: boolean;
  suggestion?: PackageSize;
  /** The id of the message that refuses this size. */
  refusedBy?: string;
}) {
  const of = product ? `: ${product}` : "";
  return (
    <div className="package-fields" role="group" aria-label={`Opakowanie ma${of}`}>
      <span className="package-fields-label" aria-hidden="true">Opakowanie ma <span className="optional">(opcjonalnie)</span></span>
      <span className="package-fields-row">
        <input data-field="package" aria-invalid={refusedBy !== undefined || undefined} aria-describedby={refusedBy} name={names.quantity} inputMode="decimal" maxLength={12} autoComplete="off" placeholder="np. 500" disabled={disabled}
          aria-label={`Ile ma opakowanie${of}`} value={value.quantity} data-controlled={value.quantity}
          onChange={(event) => onChange({ ...value, quantity: event.target.value })} />
        <select name={names.unit} aria-label={`Jednostka opakowania${of}`} required={value.quantity.trim() !== ""} disabled={disabled}
          value={value.unit} data-controlled={value.unit} onChange={(event) => onChange({ ...value, unit: event.target.value })}>
          <option value="">jednostka</option>
          {packageUnits.map((unit) => <option key={unit} value={unit}>{unitLabels[unit]}</option>)}
        </select>
      </span>
      {suggestion && value.quantity.trim() === "" && !disabled && (
        <button type="button" className="recipe-scaled-reset" onClick={() => onChange(packageField(suggestion))}>
          Ostatnio {formatQuantity(suggestion.quantity, suggestion.unit)}
        </button>
      )}
    </div>
  );
}
