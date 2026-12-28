import { Plus, X } from "lucide-react";
import { comparisons, noValue, type Condition, type ConditionGroup } from "./conditions";

export type RuleField = { field: string; label: string };
export function ConditionEditor({
  value,
  fields,
  change,
}: {
  value: ConditionGroup;
  fields: RuleField[];
  change: (g: ConditionGroup) => void;
}) {
  function update(index: number, c: Partial<Condition>) {
    change({
      ...value,
      conditions: value.conditions.map((v, i) => (i === index ? { ...v, ...c } : v)),
    });
  }
  return (
    <div className="av-stack">
      <label>
        Match
        <select
          value={value.matches}
          onChange={(e) =>
            change({ ...value, matches: e.target.value as ConditionGroup["matches"] })
          }
        >
          <option value="all">All conditions</option>
          <option value="any">Any condition</option>
          <option value="none">None of these</option>
          <option value="not_all">At least one is false</option>
        </select>
      </label>
      {value.conditions.map((condition, i) => (
        <div className="av-rule" key={i}>
          <select
            aria-label={"Condition " + (i + 1) + " field"}
            value={condition.field}
            onChange={(e) => update(i, { field: e.target.value })}
            required
          >
            <option value="">Select a field</option>
            {fields.map((f) => (
              <option value={f.field} key={f.field}>
                {f.label}
              </option>
            ))}
          </select>
          <select
            aria-label={"Condition " + (i + 1) + " comparison"}
            value={condition.operator}
            onChange={(e) =>
              update(i, { operator: e.target.value as Condition["operator"], values: [] })
            }
          >
            {Object.entries(comparisons).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
          {!noValue(condition.operator) && (
            <input
              aria-label={"Condition " + (i + 1) + " value"}
              required
              placeholder={
                condition.operator.includes("between")
                  ? "e.g. 1, 10"
                  : condition.operator.endsWith("_in")
                    ? "Separate with commas"
                    : "Value"
              }
              value={condition.values.join(",")}
              onChange={(e) =>
                update(i, {
                  values:
                    condition.operator.endsWith("_in") || condition.operator.includes("between")
                      ? e.target.value.split(",")
                      : [e.target.value],
                })
              }
            />
          )}
          {value.conditions.length > 1 && (
            <button
              type="button"
              aria-label="Remove condition"
              className="av-icon"
              onClick={() =>
                change({ ...value, conditions: value.conditions.filter((_, j) => i !== j) })
              }
            >
              <X />
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        className="start"
        disabled={value.conditions.length >= 16}
        onClick={() =>
          change({
            ...value,
            conditions: [
              ...value.conditions,
              { field: fields[0]?.field ?? "", operator: "equal", values: [] },
            ],
          })
        }
      >
        <Plus />
        Add condition
      </button>
    </div>
  );
}
