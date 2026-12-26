import type {
  AiAskRequest,
  AiAskResponse,
  AnnouncementCreate,
  AnnouncementItem,
  CheckinRequest,
  CheckinResult,
  ConferenceCreate,
  ConferenceOverview,
  ConferenceStats,
  ConferenceSummary,
  DeleteResponse,
  HealthResponse,
  MaterialCreate,
  MaterialItem,
  OrganizerVerifyResponse,
  RegistrationCreate,
  RegistrationItem,
  RegistrationStatus,
  RegistrationStatusResult,
  RegistrationStatusUpdate,
  SessionCreate,
  SessionItem,
  SessionUpdate,
} from "../types";

export const API_BASE = "/api/v1";
export const DEFAULT_CONFERENCE_CODE = "PTU-2026";
export const DEMO_ORGANIZER_TOKEN = "ptu-demo-2026";
export const ORGANIZER_TOKEN_STORAGE_KEY = "confmind_organizer_token_v1";

export function loadOrganizerToken(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    return window.sessionStorage.getItem(ORGANIZER_TOKEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveOrganizerToken(token: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(ORGANIZER_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function clearOrganizerToken(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(ORGANIZER_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function createEmptyConferenceStats(): ConferenceStats {
  return {
    registration_count: 0,
    checked_in_count: 0,
    session_count: 0,
    material_count: 0,
    announcement_count: 0,
    checkin_rate: 0,
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly isUnauthorized: boolean;
  readonly isConflict: boolean;
  readonly isNotFound: boolean;
  readonly isNetworkError: boolean;

  constructor(
    status: number,
    detail: string,
    options?: {
      isNetworkError?: boolean;
    }
  ) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.isUnauthorized = status === 401;
    this.isConflict = status === 409;
    this.isNotFound = status === 404;
    this.isNetworkError = Boolean(options?.isNetworkError);
  }
}

export function extractApiDetail(payload: unknown, fallback: string): string {
  if (typeof payload === "string") {
    const trimmed = payload.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (payload && typeof payload === "object" && "detail" in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === "string" && detail.trim().length > 0) {
      return detail.trim();
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const messages = detail
        .map((item) => {
          if (typeof item === "string") {
            return item;
          }
          if (item && typeof item === "object" && "msg" in item) {
            const msg = (item as { msg: unknown }).msg;
            if (typeof msg === "string" && msg.trim().length > 0) {
              const loc =
                "loc" in item && Array.isArray((item as { loc: unknown }).loc)
                  ? (item as { loc: unknown[] }).loc
                      .filter((part) => part !== "body")
                      .map((part) => String(part))
                      .join(".")
                  : "";
              return loc ? `${loc}: ${msg}` : msg;
            }
          }
          return "";
        })
        .filter((msg) => msg.length > 0);
      if (messages.length > 0) {
        return messages.join("；");
      }
    }
  }

  return fallback;
}

export function parseContentDispositionFilename(
  headerValue: string | null,
  fallback: string
): string {
  if (!headerValue) {
    return fallback;
  }

  let candidate = "";

  const utf8Match = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      candidate = decodeURIComponent(utf8Match[1].trim().replace(/^"(.*)"$/, "$1"));
    } catch {
      candidate = "";
    }
  }

  if (!candidate) {
    const basicMatch = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/i.exec(headerValue);
    candidate = (basicMatch?.[1] ?? basicMatch?.[2] ?? "").trim();
  }

  if (!candidate || candidate.includes("/") || candidate.includes("\\") || candidate.includes("..")) {
    return fallback;
  }

  return candidate;
}

export function buildQrCodeUrl(code: string, checkinCode: string): string {
  return `${API_BASE}/conferences/${encodeURIComponent(code)}/registrations/${encodeURIComponent(
    checkinCode
  )}/qrcode`;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: boolean;
  tokenOverride?: string;
}

function buildQueryString(params?: Record<string, string | undefined>): string {
  if (!params) {
    return "";
  }
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, value);
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

async function performFetch(path: string, options: RequestOptions = {}): Promise<Response> {
  const { method = "GET", body, auth = false, tokenOverride } = options;
  const headers = new Headers();

  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  if (auth) {
    const token = (tokenOverride ?? loadOrganizerToken()).trim();
    if (token) {
      headers.set("X-Organizer-Token", token);
    }
  }

  try {
    return await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : "无法连接到服务端，请检查网络或后端状态";
    throw new ApiError(0, message, { isNetworkError: true });
  }
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  const fallback = `请求失败（HTTP ${response.status}）`;
  const text = await response.text().catch(() => "");
  if (!text) {
    return new ApiError(response.status, fallback);
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return new ApiError(response.status, extractApiDetail(parsed, fallback));
  } catch {
    return new ApiError(response.status, extractApiDetail(text, fallback));
  }
}

async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await performFetch(path, options);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const text = await response.text();
  if (!text.trim()) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export function verifyOrganizerToken(token: string): Promise<OrganizerVerifyResponse> {
  return requestJson<OrganizerVerifyResponse>("/organizer/verify", {
    method: "POST",
    auth: true,
    tokenOverride: token,
  });
}

export function listConferences(): Promise<ConferenceSummary[]> {
  return requestJson<ConferenceSummary[]>("/conferences");
}

export function createConference(payload: ConferenceCreate): Promise<ConferenceSummary> {
  return requestJson<ConferenceSummary>("/conferences", {
    method: "POST",
    body: payload,
    auth: true,
  });
}

export function getConferenceOverview(code: string): Promise<ConferenceOverview> {
  return requestJson<ConferenceOverview>(`/conferences/${encodeURIComponent(code)}/overview`);
}

export function listSessions(
  code: string,
  params?: { track?: string; q?: string }
): Promise<SessionItem[]> {
  const qs = buildQueryString(params);
  return requestJson<SessionItem[]>(`/conferences/${encodeURIComponent(code)}/sessions${qs}`);
}

export function createSession(code: string, payload: SessionCreate): Promise<SessionItem> {
  return requestJson<SessionItem>(`/conferences/${encodeURIComponent(code)}/sessions`, {
    method: "POST",
    body: payload,
    auth: true,
  });
}

export function updateSession(
  code: string,
  sessionId: number,
  payload: SessionUpdate
): Promise<SessionItem> {
  return requestJson<SessionItem>(
    `/conferences/${encodeURIComponent(code)}/sessions/${encodeURIComponent(String(sessionId))}`,
    {
      method: "PUT",
      body: payload,
      auth: true,
    }
  );
}

export function deleteSession(code: string, sessionId: number): Promise<DeleteResponse> {
  return requestJson<DeleteResponse>(
    `/conferences/${encodeURIComponent(code)}/sessions/${encodeURIComponent(String(sessionId))}`,
    {
      method: "DELETE",
      auth: true,
    }
  );
}

export function createRegistration(
  code: string,
  payload: RegistrationCreate
): Promise<RegistrationItem> {
  return requestJson<RegistrationItem>(`/conferences/${encodeURIComponent(code)}/registrations`, {
    method: "POST",
    body: payload,
  });
}

export function listRegistrations(
  code: string,
  params?: { status?: RegistrationStatus | ""; q?: string }
): Promise<RegistrationItem[]> {
  const qs = buildQueryString(params);
  return requestJson<RegistrationItem[]>(
    `/conferences/${encodeURIComponent(code)}/registrations${qs}`,
    {
      auth: true,
    }
  );
}

export async function exportRegistrationsCsv(
  code: string,
  params?: { status?: RegistrationStatus | ""; q?: string }
): Promise<{ blob: Blob; filename: string }> {
  const qs = buildQueryString(params);
  const response = await performFetch(
    `/conferences/${encodeURIComponent(code)}/registrations/export.csv${qs}`,
    {
      method: "GET",
      auth: true,
    }
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const blob = await response.blob();
  const fallbackFilename = `confmind-${code}-registrations.csv`;
  const filename = parseContentDispositionFilename(
    response.headers.get("Content-Disposition"),
    fallbackFilename
  );

  return { blob, filename };
}

export function updateRegistrationStatus(
  code: string,
  registrationId: number,
  payload: RegistrationStatusUpdate
): Promise<RegistrationStatusResult> {
  return requestJson<RegistrationStatusResult>(
    `/conferences/${encodeURIComponent(code)}/registrations/${encodeURIComponent(
      String(registrationId)
    )}/status`,
    {
      method: "PATCH",
      body: payload,
      auth: true,
    }
  );
}

export function submitCheckin(code: string, payload: CheckinRequest): Promise<CheckinResult> {
  return requestJson<CheckinResult>(`/conferences/${encodeURIComponent(code)}/checkins`, {
    method: "POST",
    body: payload,
  });
}

export function listMaterials(code: string): Promise<MaterialItem[]> {
  return requestJson<MaterialItem[]>(`/conferences/${encodeURIComponent(code)}/materials`);
}

export function createMaterial(code: string, payload: MaterialCreate): Promise<MaterialItem> {
  return requestJson<MaterialItem>(`/conferences/${encodeURIComponent(code)}/materials`, {
    method: "POST",
    body: payload,
    auth: true,
  });
}

export function recordMaterialDownload(code: string, materialId: number): Promise<MaterialItem> {
  return requestJson<MaterialItem>(
    `/conferences/${encodeURIComponent(code)}/materials/${encodeURIComponent(
      String(materialId)
    )}/download`,
    {
      method: "POST",
    }
  );
}

export function listAnnouncements(code: string): Promise<AnnouncementItem[]> {
  return requestJson<AnnouncementItem[]>(
    `/conferences/${encodeURIComponent(code)}/announcements`
  );
}

export function createAnnouncement(
  code: string,
  payload: AnnouncementCreate
): Promise<AnnouncementItem> {
  return requestJson<AnnouncementItem>(
    `/conferences/${encodeURIComponent(code)}/announcements`,
    {
      method: "POST",
      body: payload,
      auth: true,
    }
  );
}

export function askAiAssistant(code: string, payload: AiAskRequest): Promise<AiAskResponse> {
  return requestJson<AiAskResponse>(`/conferences/${encodeURIComponent(code)}/ai/ask`, {
    method: "POST",
    body: payload,
  });
}
