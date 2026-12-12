import { signal } from "@preact/signals";

export interface TokenConditionDef {
  id: string;
  label: string;
  color: number;
}

const DEFAULT_CONDITIONS: TokenConditionDef[] = [
  { id: "dead", label: "Muerto", color: 0xef4444 },
  { id: "prone", label: "Derribado", color: 0xf59e0b },
  { id: "poisoned", label: "Envenenado", color: 0x22c55e },
  { id: "stunned", label: "Aturdido", color: 0xeab308 },
  { id: "blinded", label: "Cegado", color: 0x64748b },
  { id: "burning", label: "Ardiendo", color: 0xf97316 },
  { id: "invisible", label: "Invisible", color: 0x38bdf8 },
  { id: "concentrating", label: "Concentrado", color: 0xa855f7 },
];

export const tokenConditions = signal<TokenConditionDef[]>(DEFAULT_CONDITIONS);

export function registerTokenCondition(def: TokenConditionDef): void {
  if (tokenConditions.value.some((c) => c.id === def.id)) return;
  tokenConditions.value = [...tokenConditions.value, def];
}

export function conditionColor(id: string): number {
  return tokenConditions.value.find((c) => c.id === id)?.color ?? 0x94a3b8;
}
