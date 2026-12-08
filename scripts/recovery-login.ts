const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

function input(env: NodeJS.ProcessEnv) {
  let origin: URL
  try {
    origin = new URL(env.RECOVERY_LOGIN_ORIGIN ?? '')
  } catch {
    throw new Error('Configure RECOVERY_LOGIN_ORIGIN com o painel do laboratório.')
  }
  const email = env.RECOVERY_LOGIN_EMAIL?.toLowerCase().trim()
  const password = env.RECOVERY_LOGIN_PASSWORD
  if (!['http:', 'https:'].includes(origin.protocol) || !LOOPBACK.has(origin.hostname) || !origin.port
    || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password
    || !email || !/^[^@\s]+@[^@\s]+\.test$/.test(email) || !password) {
    throw new Error('Use o painel em loopback com porta explícita e uma credencial sintética de domínio .test.')
  }
  return { origin, email, password }
}

/** Exercita o login por senha do painel isolado com cookie de sessão novo. */
export async function checkRecoveryLogin(env = process.env) {
  const { origin, email, password } = input(env)
  const cookies = new Map<string, string>()
  async function request(route: string, body?: URLSearchParams) {
    const response = await fetch(new URL(route, origin), {
      method: body ? 'POST' : 'GET',
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Cookie: [...cookies.values()].join('; '),
        ...(body && { 'X-Auth-Return-Redirect': '1' }),
      },
    })
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(';', 1)[0]
      const name = pair.split('=', 1)[0]
      if (name) cookies.set(name, pair)
    }
    return response
  }

  try {
    const csrf = await request('/api/auth/csrf')
    const data = csrf.ok ? await csrf.json() as { csrfToken?: unknown } : null
    if (typeof data?.csrfToken !== 'string') throw new Error()
    const login = await request('/api/auth/callback/credentials', new URLSearchParams({
      email, password, csrfToken: data.csrfToken, callbackUrl: new URL('/inicio', origin).href,
    }))
    await login.body?.cancel()
    if (!login.ok && (login.status < 300 || login.status >= 400)) throw new Error()
    const session = await request('/api/auth/session')
    const state = session.ok ? await session.json() as { user?: { email?: string; role?: string } } | null : null
    if (state?.user?.email?.toLowerCase() !== email || state.user.role !== 'OWNER') throw new Error()
  } catch {
    throw new Error('O painel isolado não confirmou a sessão da conta sintética.')
  }
}
