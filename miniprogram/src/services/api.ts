import { getApiBaseUrl } from '../config/env'
import type {
  AiAskResponse,
  CheckinRequest,
  CheckinResponse,
  ConferenceOverview,
  ConferenceSummary,
  MaterialItem,
  RegistrationCreate,
  RegistrationItem,
} from '../types'

export interface ApiErrorInfo {
  statusCode: number
  message: string
  isConflict: boolean
  isNotFound: boolean
  isNetworkError: boolean
}

function createApiError(statusCode: number, message: string, isNetworkError = false): ApiErrorInfo {
  return {
    statusCode,
    message,
    isConflict: statusCode === 409,
    isNotFound: statusCode === 404,
    isNetworkError,
  }
}

function extractErrorMessage(data: unknown, statusCode: number): string {
  if (typeof data === 'string' && data.trim()) {
    return data.trim()
  }
  if (data && typeof data === 'object' && 'detail' in data) {
    const detail = (data as { detail?: unknown }).detail
    if (typeof detail === 'string' && detail.trim()) {
      return detail.trim()
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: unknown }
      if (first && typeof first.msg === 'string') {
        return first.msg
      }
    }
  }
  return `请求失败（HTTP ${statusCode}）`
}

function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST'
    data?: Record<string, unknown> | object
  } = {}
): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`
  return new Promise<T>((resolve, reject) => {
    uni.request({
      url,
      method: options.method || 'GET',
      header: options.data ? { 'Content-Type': 'application/json' } : undefined,
      data: options.data as Record<string, unknown> | undefined,
      timeout: 15000,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data as T)
          return
        }
        reject(createApiError(res.statusCode, extractErrorMessage(res.data, res.statusCode)))
      },
      fail: () => {
        reject(
          createApiError(0, `暂未连接到会务后端服务（${getApiBaseUrl()}）`, true)
        )
      },
    })
  })
}

export function fetchConferences(): Promise<ConferenceSummary[]> {
  return requestJson<ConferenceSummary[]>('/api/v1/conferences')
}

export function fetchOverview(code: string): Promise<ConferenceOverview> {
  return requestJson<ConferenceOverview>(`/api/v1/conferences/${encodeURIComponent(code)}/overview`)
}

export function createRegistration(
  code: string,
  payload: RegistrationCreate
): Promise<RegistrationItem> {
  return requestJson<RegistrationItem>(
    `/api/v1/conferences/${encodeURIComponent(code)}/registrations`,
    { method: 'POST', data: payload }
  )
}

export function performCheckin(
  code: string,
  payload: CheckinRequest
): Promise<CheckinResponse> {
  return requestJson<CheckinResponse>(
    `/api/v1/conferences/${encodeURIComponent(code)}/checkins`,
    { method: 'POST', data: payload }
  )
}

export function fetchMaterials(code: string): Promise<MaterialItem[]> {
  return requestJson<MaterialItem[]>(`/api/v1/conferences/${encodeURIComponent(code)}/materials`)
}

export function recordMaterialDownload(code: string, materialId: number): Promise<MaterialItem> {
  return requestJson<MaterialItem>(
    `/api/v1/conferences/${encodeURIComponent(code)}/materials/${materialId}/download`,
    { method: 'POST' }
  )
}

export function askAi(code: string, question: string): Promise<AiAskResponse> {
  return requestJson<AiAskResponse>(`/api/v1/conferences/${encodeURIComponent(code)}/ai/ask`, {
    method: 'POST',
    data: { question },
  })
}

export function getQrCodeImageUrl(code: string, checkinCode: string): string {
  return `${getApiBaseUrl()}/api/v1/conferences/${encodeURIComponent(code)}/registrations/${encodeURIComponent(checkinCode)}/qrcode`
}
