export type UserRole = "GM" | "AssistantGM" | "TrustedPlayer" | "Player";

export const ALL_USER_ROLES: readonly UserRole[] = [
  "GM",
  "AssistantGM",
  "TrustedPlayer",
  "Player",
];

export const ROLE_RANK: Record<UserRole, number> = {
  Player: 1,
  TrustedPlayer: 2,
  AssistantGM: 3,
  GM: 4,
};

export function isGmRole(role: UserRole | null | undefined): boolean {
  return role === "GM" || role === "AssistantGM";
}

export function isPrimaryGm(role: UserRole | null | undefined): boolean {
  return role === "GM";
}

export function roleAtLeast(role: UserRole | null | undefined, required: UserRole): boolean {
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[required];
}

export type PermissionKey =
  | "sendChat"
  | "sendWhisper"
  | "rollTables"
  | "drawAnnotations"
  | "placeNotes"
  | "openDoors"
  | "createTokens"
  | "uploadAssets"
  | "useScriptMacros"
  | "manageExtensions";

export type WorldPermissions = Record<PermissionKey, UserRole>;

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  sendChat: "Enviar mensajes al chat",
  sendWhisper: "Enviar susurros (/w)",
  rollTables: "Tirar en tablas aleatorias (/table)",
  drawAnnotations: "Dibujar y poner plantillas en el mapa",
  placeNotes: "Colocar pines de notas/diarios en el mapa",
  openDoors: "Abrir y cerrar puertas",
  createTokens: "Crear nuevos tokens en la escena",
  uploadAssets: "Subir imágenes al servidor",
  useScriptMacros: "Ejecutar macros de script (JS)",
  manageExtensions: "Gestionar extensiones (activar/desactivar/recargar)",
};

export const DEFAULT_WORLD_PERMISSIONS: WorldPermissions = {
  sendChat: "Player",
  sendWhisper: "Player",
  rollTables: "Player",
  drawAnnotations: "Player",
  placeNotes: "TrustedPlayer",
  openDoors: "Player",
  createTokens: "AssistantGM",
  uploadAssets: "TrustedPlayer",
  useScriptMacros: "TrustedPlayer",
  manageExtensions: "GM",
};

export const WORLD_PERMISSIONS_SETTING_KEY = "core.worldPermissions";

export function normalizeWorldPermissions(raw: unknown): WorldPermissions {
  const out: WorldPermissions = { ...DEFAULT_WORLD_PERMISSIONS };
  if (!raw || typeof raw !== "object") return out;
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_WORLD_PERMISSIONS) as PermissionKey[]) {
    const val = obj[key];
    if (
      val === "GM" ||
      val === "AssistantGM" ||
      val === "TrustedPlayer" ||
      val === "Player"
    ) {
      out[key] = val;
    }
  }
  return out;
}

export function roleHasPermission(
  role: UserRole | null | undefined,
  permission: PermissionKey,
  permissions: WorldPermissions = DEFAULT_WORLD_PERMISSIONS,
): boolean {
  if (!role) return false;
  if (role === "GM") return true;
  const required = permissions[permission] ?? DEFAULT_WORLD_PERMISSIONS[permission];
  return roleAtLeast(role, required);
}
