/* FastAPI 客户端；默认仅开发服务和 Web 生产构建启用，Tiana 组件库构建保持原模式。 */
const viteEnv = import.meta.env;
export const API_BASE = viteEnv.VITE_API_BASE ?? '';
export const API_MODE =
  viteEnv.DEV ||
  viteEnv.MODE === 'web' ||
  viteEnv.VITE_API_MODE === 'api' ||
  viteEnv.VITE_API_BASE !== undefined;

const TOKEN_KEY = 'gj_api_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = token => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export function assetUrl(path) {
  if (!path) return '';
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  const value = String(path);
  if (value.startsWith('/uploads/')) return `${API_BASE}${value}`;
  const normalized = value.replace(/^assets\//, '').replace(/^\/?static\//, '');
  return `${API_BASE}/static/${normalized}`;
}

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, value);
  });
  const text = search.toString();
  return text ? `?${text}` : '';
}

export async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let body = options.body;
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const response = await fetch(`${API_BASE}/api${path}`, {
    method: options.method || 'GET',
    headers,
    body,
    credentials: 'omit',
  });

  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    const message = typeof detail === 'string'
      ? detail
      : Array.isArray(detail)
        ? detail.map(item => item.msg).filter(Boolean).join('；') || '请求参数有误'
        : `请求失败（${response.status}）`;
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export const api = {
  get: (path, params) => request(`${path}${buildQuery(params)}`),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  delete: path => request(path, { method: 'DELETE' }),
  upload: (path, formData) => request(path, { method: 'POST', body: formData }),
};
