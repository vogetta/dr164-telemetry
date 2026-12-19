export function getStoredUser() {
  try { return JSON.parse(localStorage.getItem('usuario') || '{}') } catch { return {} }
}

export function getUser() {
  return getStoredUser()?.user || null
}

export function getToken() {
  return getStoredUser()?.token || ''
}

export function authFetch(url, opts = {}) {
  const token = getToken()
  return fetch(url, {
    ...opts,
    headers: {
      ...opts.headers,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  }).then(res => {
    if (res.status === 401) {
      localStorage.removeItem('usuario')
      window.location.href = '/login'
    }
    return res
  })
}
