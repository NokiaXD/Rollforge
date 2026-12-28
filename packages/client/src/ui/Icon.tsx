import type { IconType } from "react-icons";
import {
  FaBoxArchive,
  FaChevronDown,
  FaChevronRight,
  FaComments,
  FaCrown,
  FaCube,
  FaFloppyDisk,
  FaFolderPlus,
  FaKeyboard,
  FaList,
  FaMap,
  FaMusic,
  FaPlus,
  FaPuzzlePiece,
  FaRulerVertical,
  FaShieldHalved,
  FaSliders,
  FaUser,
  FaUserGroup,
  FaVolumeHigh,
} from "react-icons/fa6";
import { LuCamera, LuDices, LuGlobe, LuPalette, LuPanelRight, LuSwords } from "react-icons/lu";
import { VscBook, VscSend, VscSettingsGear, VscWindow } from "react-icons/vsc";

const ICON_MAP: Record<string, IconType> = {
  "nf-cod-map": FaMap,
  "nf-fa-map": FaMap,
  "nf-fa-user_group": FaUserGroup,
  "nf-fa-comments": FaComments,
  "nf-fa-swords": LuSwords,
  "nf-cod-book": VscBook,
  "nf-fa-book": VscBook,
  "nf-fa-list": FaList,
  "nf-fa-music": FaMusic,
  "nf-fa-ruler_vertical": FaRulerVertical,
  "nf-cod-window": VscWindow,
  "nf-fa-shield_halved": FaShieldHalved,
  "nf-cod-gear": VscSettingsGear,
  "nf-fa-crown": FaCrown,
  "nf-fa-user": FaUser,
  "nf-fa-cube": FaCube,
  "nf-fa-box_archive": FaBoxArchive,
  "nf-fa-window_maximize": LuPanelRight,
  "nf-cod-send": VscSend,
  "nf-fa-folder_plus": FaFolderPlus,
  "nf-fa-plus": FaPlus,
  "nf-fa-chevron_down": FaChevronDown,
  "nf-fa-chevron_right": FaChevronRight,
  "nf-fa-floppy_disk": FaFloppyDisk,
  "nf-fa-dice_d20": LuDices,
  "nf-fa-sliders": FaSliders,
  "nf-fa-volume_high": FaVolumeHigh,
  "nf-fa-keyboard": FaKeyboard,
  "nf-fa-puzzle_piece": FaPuzzlePiece,
  "nf-fa-globe": LuGlobe,
  "nf-fa-palette": LuPalette,
  save: FaFloppyDisk,
  camera: LuCamera,
};

export const isIconClass = (icon: string) =>
  icon in ICON_MAP || icon.startsWith("nf-");

export function Icon({ icon, class: cls }: { icon: string; class?: string }) {
  const Component = ICON_MAP[icon];
  if (Component) {
    return <Component className={cls ?? ""} aria-hidden="true" />;
  }
  if (icon.startsWith("nf-")) {
    return <VscWindow className={cls ?? ""} aria-hidden="true" />;
  }
  return <span class={cls ?? ""}>{icon}</span>;
}
