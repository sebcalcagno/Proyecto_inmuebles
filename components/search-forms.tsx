"use client";

import { useActionState, useState, useTransition } from "react";
import type { SearchCriteria } from "@/core/criteria";
import type { ActionState } from "@/app/(panel)/searches/[id]/actions";

function Flash({ state }: { state: ActionState }) {
  if (!state) return null;
  return <p className={`text-sm ${state.ok ? "text-brand-700" : "text-red-700"}`}>{state.message}</p>;
}

export function RunNowButton({ action }: { action: () => Promise<ActionState> }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button className="btn-primary" disabled={pending} onClick={() => start(async () => setState(await action()))}>
        {pending ? "Corriendo…" : "▶ Correr ahora"}
      </button>
      <Flash state={state} />
    </div>
  );
}

export function StatusToggle({ status, action }: { status: "active" | "paused"; action: (s: "active" | "paused") => Promise<void> }) {
  const [pending, start] = useTransition();
  const next = status === "active" ? "paused" : "active";
  return (
    <button className="btn-ghost" disabled={pending} onClick={() => start(() => action(next))}>
      {status === "active" ? "⏸ Pausar" : "▶ Reanudar"}
    </button>
  );
}

export function CriteriaForm({
  criteria: c,
  name,
  frequencyHours,
  action,
}: {
  criteria: SearchCriteria;
  name: string;
  frequencyHours: number;
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="grid grid-cols-2 gap-3">
      <div className="col-span-2">
        <label className="label">Nombre</label>
        <input className="input" name="name" defaultValue={name} />
      </div>
      <div>
        <label className="label">Operación</label>
        <select className="input" name="operation" defaultValue={c.operation}>
          <option value="venta">Compra</option>
          <option value="alquiler">Alquiler</option>
        </select>
      </div>
      <div>
        <label className="label">Frecuencia (horas, mín. 6)</label>
        <input className="input" name="frequencyHours" type="number" min={6} defaultValue={frequencyHours} />
      </div>
      <div className="col-span-2">
        <label className="label">Zonas (separadas por coma)</label>
        <input className="input" name="zones" defaultValue={c.zones.join(", ")} required />
      </div>
      <div>
        <label className="label">Presupuesto máximo</label>
        <input className="input" name="budgetMax" type="number" defaultValue={c.budget.max} required />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label">Mínimo</label>
          <input className="input" name="budgetMin" type="number" defaultValue={c.budget.min ?? ""} />
        </div>
        <div>
          <label className="label">Moneda</label>
          <select className="input" name="currency" defaultValue={c.budget.currency}>
            <option>USD</option>
            <option>ARS</option>
          </select>
        </div>
      </div>
      <fieldset className="col-span-2">
        <legend className="label">Tipo de propiedad</legend>
        <div className="flex gap-4 text-sm">
          {(["casa", "ph", "departamento"] as const).map((t) => (
            <label key={t} className="flex items-center gap-1.5">
              <input type="checkbox" name="propertyTypes" value={t} defaultChecked={c.propertyTypes.includes(t)} />
              {t === "ph" ? "PH" : t}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label">Ambientes mínimos</label>
        <input className="input" name="minRooms" type="number" min={1} defaultValue={c.minRooms ?? ""} />
      </div>
      <div>
        <label className="label">m² mínimos</label>
        <input className="input" name="minAreaM2" type="number" min={1} defaultValue={c.minAreaM2 ?? ""} />
      </div>
      <div>
        <label className="label">Expensas máximas (ARS)</label>
        <input className="input" name="maxExpenses" type="number" min={0} defaultValue={c.maxExpenses ?? ""} />
      </div>
      <div className="flex flex-col justify-end gap-1 text-sm">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" name="garage" defaultChecked={!!c.garage} /> Con cochera
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" name="creditEligible" defaultChecked={!!c.creditEligible} /> Apto crédito
        </label>
      </div>
      <div className="col-span-2">
        <label className="label">Atributos deseados (de las fotos o del pedido)</label>
        <input className="input" name="photoAttributes" defaultValue={c.photoAttributes?.join(", ") ?? ""} placeholder="luminoso, patio, estilo PH" />
      </div>
      <div className="col-span-2">
        <label className="label">Notas</label>
        <input className="input" name="notes" defaultValue={c.notes ?? ""} />
      </div>
      <div className="col-span-2 flex items-center gap-3">
        <button className="btn-primary" disabled={pending} type="submit">
          {pending ? "Guardando…" : "Guardar criterios"}
        </button>
        <Flash state={state} />
      </div>
    </form>
  );
}

export function ProfileForm({
  profile,
  editedByUser,
  saveAction,
  regenerateAction,
}: {
  profile: string | null;
  editedByUser: boolean;
  saveAction: (prev: ActionState, form: FormData) => Promise<ActionState>;
  regenerateAction: () => Promise<ActionState>;
}) {
  const [state, formAction, pending] = useActionState(saveAction, null);
  const [regen, setRegen] = useState<ActionState>(null);
  const [regenPending, start] = useTransition();
  return (
    <form action={formAction} className="space-y-2">
      <textarea
        className="input min-h-24"
        name="profile"
        defaultValue={profile ?? ""}
        key={profile ?? ""}
        placeholder="Se arma solo a partir de tus 👍 y 👎. También podés escribirlo vos."
      />
      <p className="text-xs text-stone-500">
        {editedByUser ? "Lo editaste a mano: el feedback no lo pisa." : "Se actualiza cada 3 respuestas de feedback."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={pending} type="submit">
          Guardar perfil
        </button>
        <button className="btn-ghost" type="button" disabled={regenPending} onClick={() => start(async () => setRegen(await regenerateAction()))}>
          Regenerar desde el feedback
        </button>
      </div>
      <Flash state={state ?? regen} />
    </form>
  );
}

export function FeedbackButtons({
  current,
  action,
}: {
  current: "like" | "dislike" | null;
  action: (f: "like" | "dislike") => Promise<void>;
}) {
  const [pending, start] = useTransition();
  const btn = (f: "like" | "dislike", label: string) => (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(() => action(f))}
      className={`btn ${current === f ? (f === "like" ? "bg-brand-600 text-white" : "bg-red-600 text-white") : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"}`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-1.5">
      {btn("like", "👍")}
      {btn("dislike", "👎")}
    </div>
  );
}
