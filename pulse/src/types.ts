export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS"
  | "WS";

export type ThemeMode = "blue" | "dark" | "light" | "glass" | "pearl" | "graphite" | "apple-dark";

export type BodyMode = "none" | "raw" | "json" | "form-urlencoded";
export type AuthType = "none" | "bearer" | "basic" | "apikey";
export type AuthApiKeyIn = "header" | "query";

export interface KeyValue {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  description?: string;
}

export interface AuthConfig {
  type: AuthType;
  bearerToken: string;
  basicUser: string;
  basicPass: string;
  apiKeyName: string;
  apiKeyValue: string;
  apiKeyIn: AuthApiKeyIn;
}

export interface RequestSnapshot {
  name: string;
  method: HttpMethod;
  url: string;
  params: KeyValue[];
  headers: KeyValue[];
  bodyMode: BodyMode;
  body: string;
  auth: AuthConfig;
  preScript?: string;
  postScript?: string;
}

export interface RequestItem {
  id: string;
  type: "request";
  name: string;
  method: HttpMethod;
  url: string;
  params: KeyValue[];
  headers: KeyValue[];
  bodyMode: BodyMode;
  body: string;
  auth: AuthConfig;
  preScript?: string;
  postScript?: string;
}

export interface FolderItem {
  id: string;
  type: "folder";
  name: string;
  children: TreeNode[];
  preScript?: string;
  postScript?: string;
}

export type TreeNode = RequestItem | FolderItem;

export interface Collection {
  id: string;
  name: string;
  description: string;
  children: TreeNode[];
  variables?: KeyValue[];
  preScript?: string;
  postScript?: string;
}

export interface Environment {
  id: string;
  name: string;
  variables: KeyValue[];
}

export interface TabState {
  id: string;
  requestId: string | null;
  collectionId: string | null;
  name: string;
  dirty: boolean;
  draft: RequestSnapshot;
}

export interface HistoryEntry {
  id: string;
  requestId?: string | null;
  timestamp: number;
  method: HttpMethod;
  url: string;
  status: number;
  time: number;
  ok: boolean;
  error: boolean;
  response?: Omit<ProxyResponse, "outbound">;
  responseTruncated?: boolean;
}

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export interface ProxyResponse {
  ok: boolean;
  error: boolean;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  time: number;
  size: number;
  testResults?: TestResult[];
  scriptLogs?: string[];
  outbound?: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body: string | null;
  };
}

export interface ConsoleLog {
  id: string;
  timestamp: number;
  type: "network" | "log" | "info" | "warn" | "error";
  title: string;
  method?: HttpMethod;
  url?: string;
  status?: number;
  statusText?: string;
  time?: number;
  size?: number;
  requestHeaders?: Record<string, string>;
  requestBody?: string;
  responseHeaders?: Record<string, string>;
  responseBody?: string;
  curl?: string;
}

export interface RunResult {
  requestId: string;
  name: string;
  method: HttpMethod;
  url: string;
  status: number;
  statusText: string;
  time: number;
  size: number;
  ok: boolean;
  error: boolean;
  body: string;
  headers?: Record<string, string>;
}

export interface AppData {
  collections: Collection[];
  environments: Environment[];
  activeEnvId: string | null;
  history: HistoryEntry[];
}

export const METHODS: HttpMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
  "WS",
];

export const METHOD_COLORS: Record<HttpMethod, string> = {
  GET: "method-get",
  POST: "method-post",
  PUT: "method-put",
  PATCH: "method-patch",
  DELETE: "method-delete",
  HEAD: "method-head",
  OPTIONS: "method-options",
  WS: "method-ws",
};

export function emptyAuth(): AuthConfig {
  return {
    type: "none",
    bearerToken: "",
    basicUser: "",
    basicPass: "",
    apiKeyName: "",
    apiKeyValue: "",
    apiKeyIn: "header",
  };
}

export function emptySnapshot(partial?: Partial<RequestSnapshot>): RequestSnapshot {
  return {
    name: "Untitled Request",
    method: "GET",
    url: "",
    params: [],
    headers: [],
    bodyMode: "none",
    body: "",
    auth: emptyAuth(),
    preScript: "",
    postScript: "",
    ...partial,
  };
}

export function requestToSnapshot(req: RequestItem): RequestSnapshot {
  return {
    name: req.name,
    method: req.method,
    url: req.url,
    params: req.params.map((p) => ({ ...p })),
    headers: req.headers.map((h) => ({ ...h })),
    bodyMode: req.bodyMode,
    body: req.body,
    auth: { ...req.auth },
    preScript: req.preScript || "",
    postScript: req.postScript || "",
  };
}

export function snapshotToRequest(
  id: string,
  snap: RequestSnapshot
): RequestItem {
  return {
    id,
    type: "request",
    name: snap.name,
    method: snap.method,
    url: snap.url,
    params: snap.params.map((p) => ({ ...p })),
    headers: snap.headers.map((h) => ({ ...h })),
    bodyMode: snap.bodyMode,
    body: snap.body,
    auth: { ...snap.auth },
    preScript: snap.preScript || "",
    postScript: snap.postScript || "",
  };
}

export interface IdeTheme {
  pulseTheme?: string;
  ideTheme?: string;
  themeAccent?: string;
  accent?: string;
  accentInk?: string;
  bg?: string;
  surface?: string;
  card?: string;
  text?: string;
  muted?: string;
  font?: string;
  mono?: string;
  ambientGlass?: string;
  ambientBackdrop?: string;
  ambientOpacity?: string;
}

export interface PulseSettingsPatch {
  theme?: ThemeMode;
  followIde?: boolean;
  panelLayout?: "response-bottom" | "response-right";
  fontSettings?: { fontSize?: number; fontFamily?: string; codeFontSize?: number; codeFontFamily?: string };
  requestTimeout?: number;
  action?: "resetPanelSizes" | "requestState";
}

declare global {
  interface Window {
    pulseDesktop?: {
      isDesktop: boolean;
      reportViewMode?: (mode: "dashboard" | "studio") => void;
      onViewMode?: (callback: (mode: "dashboard" | "studio") => void) => () => void;
      onTheme?: (callback: (theme: IdeTheme) => void) => () => void;
      sendSettings?: (state: unknown) => void;
      onSettingsUpdate?: (callback: (patch: PulseSettingsPatch) => void) => () => void;
      openSettings?: () => void;
      platform: string;
      readWorkspace?: () => string | null;
      writeWorkspace?: (data: string) => void;
      windowZoom?: {
        getFactor: () => number;
        setFactor: (factor: number) => void;
      };
      proxyRequest: (payload: {
        method: string;
        url: string;
        headers?: Record<string, string>;
        body?: string | null;
        timeout?: number;
        cancellationId?: string;
      }) => Promise<ProxyResponse>;
      cancelProxyRequest?: (cancellationId: string) => void;
      checkHealth?: () => Promise<{
        ok: boolean;
        service: string;
        platform?: string;
        timestamp: string;
      }>;
    };
  }
}
