export interface TextureEntry {
  name: string;
  composite: string;
  atlas?: string;
  source: string;
  bump: string;
  material?: string;
}

export interface ColorsetEntry {
  name: string;
  description?: string;
  category?: string;
  foreground: string | string[];
  background: string | string[];
  outline: string | string[];
  edge?: string | string[];
  texture: string | string[];
  material?: string;
  font?: string;
  fontScale?: Record<string, number>;
  visibility?: string;
}

export declare const TEXTURELIST: Record<string, TextureEntry>;
export declare const COLORSETS: Record<string, ColorsetEntry>;
export declare const DICE_SCALE: Record<string, number>;
