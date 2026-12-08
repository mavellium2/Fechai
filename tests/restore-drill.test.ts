import { afterEach, describe, expect, it, vi } from 'vitest'
import { recoveryDatabaseTarget } from '../scripts/restore-drill'
import { checkRecoveryLogin } from '../scripts/recovery-login'

const url = 'postgresql://fixture:password@127.0.0.1:5549/fechai_recovery_test_2'
const databaseEnv = { NODE_ENV: 'test' as const, RECOVERY_APP_DATABASE_URL: url }
const loginEnv = {
  NODE_ENV: 'test' as const,
  RECOVERY_LOGIN_ORIGIN: 'http://127.0.0.1:3002',
  RECOVERY_LOGIN_EMAIL: 'fixture@fechai.test',
  RECOVERY_LOGIN_PASSWORD: 'fixture-password',
}

afterEach(() => vi.unstubAllGlobals())

describe('destino do ensaio de recuperação', () => {
  it('usa ferramentas locais e valida o nome reservado de laboratório', () => {
    expect(recoveryDatabaseTarget('app', databaseEnv)).toMatchObject({
      db: 'fechai_recovery_test_2', databaseUrl: url, context: { mode: 'local' },
    })
  })

  it.each([
    'postgresql://user@remote.test:5549/fechai_recovery_test_2',
    'postgresql://user@127.0.0.1/fechai_recovery_test_2',
    'postgresql://user@127.0.0.1:5549/fechai_production',
    `${url}?host=remote.test`,
    `${url}?schema=public&options=override`,
  ])('recusa destino fora do laboratório: %s', (candidate) => {
    expect(() => recoveryDatabaseTarget('app', { ...databaseEnv, RECOVERY_APP_DATABASE_URL: candidate })).toThrow('loopback')
  })

  it('recusa coincidência com uma origem mesmo com outro usuário e alias de loopback', () => {
    expect(() => recoveryDatabaseTarget('app', {
      ...databaseEnv,
      DATABASE_URL: 'postgresql://other@localhost:5549/fechai_recovery_test_2?schema=public',
    })).toThrow('coincide')
  })
})

describe('conferência de login sintético', () => {
  it('submete a conta de teste e confirma o e-mail e o papel da sessão', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ csrfToken: 'fixture-token' }), {
        headers: { 'Set-Cookie': 'csrf=fixture; HttpOnly; Path=/' },
      }))
      .mockResolvedValueOnce(new Response(null, {
        status: 302, headers: { 'Set-Cookie': 'session=fixture; HttpOnly; Path=/' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ user: { email: loginEnv.RECOVERY_LOGIN_EMAIL, role: 'OWNER' } })))
    vi.stubGlobal('fetch', request)
    await checkRecoveryLogin(loginEnv)
    expect(request.mock.calls.map(([uri]) => uri.pathname)).toEqual([
      '/api/auth/csrf', '/api/auth/callback/credentials', '/api/auth/session',
    ])
    expect(request.mock.calls[1][1].body.get('csrfToken')).toBe('fixture-token')
    expect(request.mock.calls[2][1].headers.Cookie).toContain('session=fixture')
  })

  it('recusa origem externa antes de enviar a credencial', async () => {
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    await expect(checkRecoveryLogin({ ...loginEnv, RECOVERY_LOGIN_ORIGIN: 'https://remote.test:3344' })).rejects.toThrow('loopback')
    expect(request).not.toHaveBeenCalled()
  })
})
