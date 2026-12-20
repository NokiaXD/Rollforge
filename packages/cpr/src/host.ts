import type { ClientExtensionAPI, ClientPreactAPI } from "@rollforge/extension-api";

let hostApi: ClientExtensionAPI | null = null;
let preactApi: ClientPreactAPI | null = null;

export function bindHost(api: ClientExtensionAPI): void {
  hostApi = api;
  preactApi = api.ui.preact;
}

export function getApi(): ClientExtensionAPI {
  if (!hostApi) throw new Error("[cpr] ClientExtensionAPI not bound yet");
  return hostApi;
}

function getPreact(): ClientPreactAPI {
  if (!preactApi) throw new Error("[cpr] Host preact not bound yet");
  return preactApi;
}

export const h: ClientPreactAPI["h"] = ((...args: Parameters<ClientPreactAPI["h"]>) =>
  getPreact().h(...args)) as ClientPreactAPI["h"];

export const Fragment: ClientPreactAPI["Fragment"] = ((
  ...args: Parameters<ClientPreactAPI["Fragment"]>
) => getPreact().Fragment(...args)) as ClientPreactAPI["Fragment"];

export const createContext: ClientPreactAPI["createContext"] = ((
  ...args: Parameters<ClientPreactAPI["createContext"]>
) => getPreact().createContext(...args)) as ClientPreactAPI["createContext"];

export const useState: ClientPreactAPI["useState"] = ((
  ...args: Parameters<ClientPreactAPI["useState"]>
) => getPreact().useState(...args)) as ClientPreactAPI["useState"];

export const useRef: ClientPreactAPI["useRef"] = ((
  ...args: Parameters<ClientPreactAPI["useRef"]>
) => getPreact().useRef(...args)) as ClientPreactAPI["useRef"];

export const useEffect: ClientPreactAPI["useEffect"] = ((
  ...args: Parameters<ClientPreactAPI["useEffect"]>
) => getPreact().useEffect(...args)) as ClientPreactAPI["useEffect"];

export const useMemo: ClientPreactAPI["useMemo"] = ((
  ...args: Parameters<ClientPreactAPI["useMemo"]>
) => getPreact().useMemo(...args)) as ClientPreactAPI["useMemo"];

export const useCallback: ClientPreactAPI["useCallback"] = ((
  ...args: Parameters<ClientPreactAPI["useCallback"]>
) => getPreact().useCallback(...args)) as ClientPreactAPI["useCallback"];

export const useContext: ClientPreactAPI["useContext"] = ((
  ...args: Parameters<ClientPreactAPI["useContext"]>
) => getPreact().useContext(...args)) as ClientPreactAPI["useContext"];
