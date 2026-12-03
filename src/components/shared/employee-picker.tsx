"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { employeeLabel, filterEmployees, type PickerEmployee } from "@/lib/employee-search";

/**
 * Type-to-find employee field. The visible box is a plain text input (name or number); the chosen employee's
 * id goes out through a hidden input named `name`, so forms and server actions are unchanged.
 */
export function EmployeePicker({
  employees,
  name = "employeeId",
  value,
  defaultValue,
  onValueChange,
  placeholder,
  disabled,
}: {
  employees: PickerEmployee[];
  name?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const id = value !== undefined ? value : inner;
  const chosen = employees.find((e) => e.id === id);
  const [text, setText] = useState(chosen ? employeeLabel(chosen) : "");
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  // the id can change from outside (e.g. a restored draft): show that employee's name in the box
  useEffect(() => {
    if (chosen) setText(employeeLabel(chosen));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const matches = useMemo(() => (chosen && text === employeeLabel(chosen) ? employees : filterEmployees(employees, text)), [employees, text, chosen]);

  function pick(e: PickerEmployee) {
    setInner(e.id);
    onValueChange?.(e.id);
    setText(employeeLabel(e));
    setOpen(false);
  }

  return (
    <div
      ref={wrap}
      className="relative"
      onBlur={(ev) => {
        if (!wrap.current?.contains(ev.relatedTarget as Node | null)) {
          setOpen(false);
          // leaving the box with nothing valid chosen: put the chosen employee's name back
          setText(chosen ? employeeLabel(chosen) : text);
        }
      }}
    >
      <input type="hidden" name={name} value={id} />
      <Input
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        onFocus={(ev) => { setOpen(true); ev.currentTarget.select(); }}
        onChange={(ev) => { setText(ev.target.value); setOpen(true); }}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" && open) {
            ev.preventDefault();
            const first = filterEmployees(employees, text)[0];
            if (first && matches.length > 0) pick(first);
          } else if (ev.key === "Escape") setOpen(false);
        }}
      />
      {open && (
        <ul className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-border bg-popover p-1 text-sm shadow-elevated" role="listbox">
          {matches.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">—</li>}
          {matches.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className={cn("w-full cursor-pointer rounded-sm px-2 py-1.5 text-start hover:bg-accent", e.id === id && "bg-accent")}
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => pick(e)}
              >
                {employeeLabel(e)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
