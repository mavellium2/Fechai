import NextAuth, { CredentialsSignin } from "next-auth";
import type { JWT } from "next-auth/jwt";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { systemScope } from "@/lib/tenant-scope";
import {
  clearLoginFailures,
  peekLoginBlock,
  registerLoginFailure,
} from "@/lib/login-throttle";
import { requestContext } from "@/lib/request-context";
import { recordLoginAttempt } from "@/modules/auth/attempts";
import { isIpBlocked } from "@/modules/auth/ip-block";
import { clearTotpChallenge, readTotpChallenge, TOTP_SETTINGS_PATH } from "@/modules/auth/totp-challenge";
import { beginGoogleTotpChallenge, beginTotpEnrollment, totpRequired, verifyLoginTotp } from "@/modules/auth/totp-login";
import {
  renewSessionToken,
  SESSION_IDLE_SECONDS,
  SESSION_UPDATE_SECONDS,
  touchLastSeen,
} from "@/modules/auth/session-state";

/**
 * Senha certa, acesso desativado pela clínica (SEG-06). Só quem acertou a
 * senha recebe este motivo: para os outros, o erro continua genérico e não
 * conta que o e-mail existe.
 */
class InactiveMember extends CredentialsSignin {
  code = "inactive";
}

class TotpSignInError extends CredentialsSignin {
  constructor(code: "totp_required" | "totp_invalid" | "totp_blocked" | "totp_expired" | "totp_setup") {
    super();
    this.code = code;
  }
}

/**
 * Sanidade de entrada do login — de propósito NÃO usa a política de senha
 * forte (`lib/password`). Ela vale para senha NOVA (cadastro, troca, criação
 * pelo admin); aplicá-la aqui trancaria para fora todo mundo que criou a conta
 * antes da regra, sem nenhum ganho de segurança: quem sabe a senha certa já
 * sabe a senha certa.
 */
const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  code: z.string().max(64).trim().optional(),
});

/**
 * Hash descartável comparado quando o e-mail não existe. Sem ele, "conta
 * inexistente" responde em ~1ms e "senha errada" em ~235ms (o custo do bcrypt),
 * e essa diferença sozinha já permite descobrir quem é cliente do produto.
 * É um bcrypt válido de uma senha aleatória — nunca vai bater com nada.
 *
 * O CUSTO DELE PRECISA ACOMPANHAR `BCRYPT_COST` (src/lib/password.ts). Um dummy
 * mais barato que os hashes reais responde mais rápido e reabre exatamente a
 * diferença de tempo que ele existe para esconder — medido: dummy custo 10
 * contra hash custo 12 vaza ~176ms, o mesmo custo vaza ~4ms. Para trocar:
 *   node -e "console.log(require('bcryptjs').hashSync(require('crypto').randomBytes(24).toString('hex'), 12))"
 */
const DUMMY_HASH = "$2b$12$9lmSi6lNXwxr03tpI4po4e9H1t5T/30TlyBgik3mGEFP7li9a84T2";

const GOOGLE_PROVIDER = "google";

/**
 * O produto já usava GOOGLE_CLIENT_ID/SECRET na integração com o Google Agenda.
 * AUTH_GOOGLE_* tem prioridade para quem quiser um cliente OAuth separado só
 * para o login; sem nenhum dos dois pares o provider não é registrado e o botão
 * "Entrar com Google" some da tela — em vez de quebrar em runtime.
 */
const googleClientId = process.env.AUTH_GOOGLE_ID ?? process.env.GOOGLE_CLIENT_ID;
const googleClientSecret =
  process.env.AUTH_GOOGLE_SECRET ?? process.env.GOOGLE_CLIENT_SECRET;

export const isGoogleAuthConfigured = Boolean(googleClientId && googleClientSecret);

const authUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  tenantId: true,
  teamRole: true,
  extraPermissions: true,
  active: true,
  sessionVersion: true,
} as const;

const totpLoginSelect = {
  ...authUserSelect,
  totpSecretCiphertext: true,
  totpRecoveryHashes: true,
  tenant: { select: { requireTotp: true } },
} as const;

/** O login ainda não sabe a conta: é o próprio e-mail que diz de quem é. */
async function findUserByEmail(email: string) {
  return systemScope("login: usuário pelo e-mail", () =>
    prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { ...totpLoginSelect, passwordHash: true },
    }),
  );
}

/**
 * Anota o vínculo com a conta Google. Não derruba o login se falhar: é metadado
 * (por onde a pessoa entrou), não autorização.
 */
async function linkGoogleAccount(userId: string, tenantId: string, googleSub: string) {
  try {
    await prisma.user.update({
      where: { id: userId, tenantId },
      data: { googleId: googleSub, googleLinkedAt: new Date(), emailVerificationPending: false },
    });
  } catch {
    logProtectedFailure("[auth] não foi possível vincular a conta Google");
  }
}

type AuthUser = {
  id: string;
  role: string;
  tenantId: string;
  teamRole: string;
  extraPermissions?: string[];
  sessionVersion: number;
  totpVerified?: boolean;
};

function authIdentity(user: AuthUser & { email: string; name: string | null }, totpVerified: boolean) {
  return {
    id: user.id, email: user.email, name: user.name ?? undefined, role: user.role,
    tenantId: user.tenantId, teamRole: user.teamRole, extraPermissions: user.extraPermissions,
    sessionVersion: user.sessionVersion, totpVerified,
  };
}

const TOTP_SETUP_DESTINATION = `${TOTP_SETTINGS_PATH}?ativar=1`;

/** Grava no token o que vale para a sessão inteira, no momento do login. */
function stampLogin(token: JWT, user: AuthUser, now: number): JWT {
  token.sub = user.id;
  token.role = user.role;
  token.tenantId = user.tenantId;
  token.teamRole = user.teamRole;
  token.extraPermissions = user.extraPermissions ?? [];
  token.sessionVersion = user.sessionVersion;
  token.totpVerified = user.totpVerified === true;
  token.loginAt = now;
  token.seenAt = now;
  void touchLastSeen(user.tenantId, user.id, new Date(now));
  return token;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  // A saída padrão inclui mensagem, causa e metadados do provedor.
  logger: { error: () => logProtectedFailure("[auth] falha na autenticação") },
  // SEG-04: sem uso por 12 h a sessão expira (`maxAge` é renovado a cada uso);
  // em uso contínuo, cai em 7 dias (`SESSION_ABSOLUTE_MS`, conferido no `jwt`).
  session: { strategy: "jwt", maxAge: SESSION_IDLE_SECONDS, updateAge: SESSION_UPDATE_SECONDS },
  // `error` aponta para /login: assim o erro do OAuth volta como ?error= na
  // própria tela de login, em português, em vez da página padrão do NextAuth.
  pages: { signIn: "/login", error: "/login" },
  providers: [
    Credentials({
      credentials: { email: {}, password: {}, code: {} },
      async authorize(raw) {
        const context = await requestContext();
        const parsed = credentialsSchema.safeParse(raw);

        if (!parsed.success) {
          await recordLoginAttempt({
            context,
            email: typeof raw?.email === "string" ? raw.email : null,
            success: false,
            provider: "credentials",
            reason: "invalid_payload",
          });
          return null;
        }

        const { email, password, code } = parsed.data;

        // Bloqueio do admin antes de tudo: é uma decisão humana e não depende
        // de contagem nenhuma. Vem antes até do freio automático porque não há
        // o que medir — esse IP não entra, ponto.
        const adminBlock = await isIpBlocked(context.ip);
        if (adminBlock) {
          await recordLoginAttempt({
            context,
            email,
            success: false,
            provider: "credentials",
            reason: "ip_blocked",
          });
          return null;
        }

        // O freio vem ANTES do bcrypt: quem está bloqueado não deve nem custar
        // CPU, que é justamente o recurso que um ataque quer consumir.
        const block = await peekLoginBlock(email, context.ip);
        if (block.blocked) {
          await recordLoginAttempt({
            context,
            email,
            success: false,
            provider: "credentials",
            reason: "blocked",
          });
          return null;
        }

        const user = await findUserByEmail(email);
        const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);

        if (!user?.passwordHash || !ok) {
          await registerLoginFailure(email, context.ip);
          await recordLoginAttempt({
            context,
            email,
            success: false,
            provider: "credentials",
            reason: user ? "bad_password" : "no_account",
          });
          return null;
        }

        // Senha certa, acesso desativado pela clínica: diz o motivo, porque só
        // chega aqui quem sabe a senha.
        if (!user.active) {
          await recordLoginAttempt({ context, email, success: false, provider: "credentials", reason: "inactive" });
          throw new InactiveMember();
        }
        const needsTotp = totpRequired(user);
        if (needsTotp) {
          if (!user.totpSecretCiphertext) {
            await beginTotpEnrollment(user);
            throw new TotpSignInError("totp_setup");
          }
          if (!code) throw new TotpSignInError("totp_required");
          if (!(await verifyLoginTotp(user, code))) {
            await registerLoginFailure(email, context.ip);
            await recordLoginAttempt({ context, email, success: false, provider: "credentials", reason: "totp_invalid" });
            throw new TotpSignInError("totp_invalid");
          }
        }
        await clearLoginFailures(email, context.ip);
        await recordLoginAttempt({ context, email, success: true, provider: "credentials" });
        return authIdentity(user, needsTotp);
      },
    }),
    ...(isGoogleAuthConfigured
      ? [
          Google({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
            // `select_account` evita o login silencioso na única conta logada no
            // navegador — em máquina compartilhada isso entrava na conta errada
            // sem a pessoa perceber que trocou de identidade.
            authorization: { params: { prompt: "select_account" } },
          }),
          Credentials({
            id: "mfa-google",
            credentials: { code: {} },
            async authorize(raw) {
              const challenge = await readTotpChallenge("google");
              if (!challenge) throw new TotpSignInError("totp_expired");
              const user = await prisma.user.findFirst({
                where: {
                  id: challenge.userId, tenantId: challenge.tenantId, active: true,
                  sessionVersion: challenge.sessionVersion, totpGoogleChallengeId: challenge.nonce,
                },
                select: totpLoginSelect,
              });
              if (!user?.totpSecretCiphertext) throw new TotpSignInError("totp_expired");
              const context = await requestContext();
              const { email } = user;
              if (await isIpBlocked(context.ip) || (await peekLoginBlock(email, context.ip)).blocked) {
                throw new TotpSignInError("totp_blocked");
              }
              const code = typeof raw?.code === "string" && raw.code.length <= 64 ? raw.code.trim() : "";
              if (!code || !(await verifyLoginTotp(user, code, challenge.nonce))) {
                await registerLoginFailure(email, context.ip);
                await recordLoginAttempt({ context, email, success: false, provider: "google", reason: "totp_invalid" });
                throw new TotpSignInError("totp_invalid");
              }
              await clearTotpChallenge("google");
              await clearLoginFailures(email, context.ip);
              await recordLoginAttempt({ context, email, success: true, provider: "google" });
              return authIdentity(user, true);
            },
          }),
        ]
      : []),
  ],
  callbacks: {
    /**
     * O Google aqui **não cria conta**: é outra porta para uma conta que já
     * existe. O /cadastro exige CNPJ, telefone, endereço e segmento —
     * dados que o Google não fornece — então um tenant criado por aqui nasceria
     * pela metade. Quem ainda não tem conta é mandado para o cadastro.
     */
    async signIn({ user, account, profile }) {
      if (account?.provider !== GOOGLE_PROVIDER) return true;

      const context = await requestContext();
      const email = user.email?.toLowerCase() ?? "";

      // O bloqueio do admin vale para as DUAS portas. Barrar só as credenciais
      // deixaria a porta do Google aberta para o mesmo IP — o bloqueio seria
      // um inconveniente, não uma barreira.
      if (await isIpBlocked(context.ip)) {
        await recordLoginAttempt({
          context,
          email: email || null,
          success: false,
          provider: "google",
          reason: "ip_blocked",
        });
        return "/login?error=ip_blocked";
      }

      // Sem e-mail verificado pelo Google, quem controla um domínio qualquer
      // poderia reivindicar o endereço de um cliente.
      if (!email || (profile as { email_verified?: boolean } | undefined)?.email_verified !== true) {
        await recordLoginAttempt({
          context,
          email: email || null,
          success: false,
          provider: "google",
          reason: "google_unverified",
        });
        return "/login?error=google_unverified";
      }

      const dbUser = await findUserByEmail(email);
      if (!dbUser) {
        await recordLoginAttempt({
          context,
          email,
          success: false,
          provider: "google",
          reason: "google_no_account",
        });
        return "/login?error=google_no_account";
      }

      if (!dbUser.active) {
        await recordLoginAttempt({ context, email, success: false, provider: "google", reason: "inactive" });
        return "/login?error=inactive";
      }

      if (totpRequired(dbUser)) {
        if ((await peekLoginBlock(email, context.ip)).blocked) return "/login?error=totp_blocked";
        if (!dbUser.totpSecretCiphertext) {
          await beginTotpEnrollment(dbUser);
          return TOTP_SETUP_DESTINATION;
        }
        if (!(await beginGoogleTotpChallenge(dbUser))) return "/login?error=totp_expired";
        await linkGoogleAccount(dbUser.id, dbUser.tenantId, account.providerAccountId);
        return "/login/segundo-fator";
      }

      await linkGoogleAccount(dbUser.id, dbUser.tenantId, account.providerAccountId);
      await clearLoginFailures(email, context.ip);
      await recordLoginAttempt({ context, email, success: true, provider: "google" });
      return true;
    },

    async jwt({ token, user, account }) {
      const now = Date.now();
      // No login pelo Google o `user` vem do perfil do Google, não do nosso
      // banco: `id` é o `sub` do Google e não existe role nem tenantId. Sem
      // esta releitura `session.user.id` viraria o id do Google e toda query
      // multi-tenant passaria a filtrar por um tenant que não existe.
      if (account?.provider === GOOGLE_PROVIDER) {
        const dbUser = user?.email ? await findUserByEmail(user.email) : null;
        if (!dbUser?.active || totpRequired(dbUser)) return null;
        token.name = dbUser.name;
        token.email = dbUser.email;
        return stampLogin(token, dbUser, now);
      }

      if (user?.id && user.tenantId) {
        return stampLogin(token, {
          id: user.id,
          role: user.role ?? "OWNER",
          tenantId: user.tenantId,
          teamRole: user.teamRole ?? "OWNER",
          extraPermissions: user.extraPermissions,
          sessionVersion: user.sessionVersion ?? 0,
          totpVerified: user.totpVerified === true,
        }, now);
      }
      if (user) return null;

      // Renovação (SEG-04): confere no banco, com cache curto, se a pessoa
      // segue ativa, na mesma conta e com a mesma versão de sessão. Divergiu,
      // `null` apaga a sessão e a próxima tela vai para o /login.
      return renewSessionToken(token, now);
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub as string;
        session.user.role = token.role as string;
        session.user.tenantId = token.tenantId as string;
        session.user.teamRole = (token.teamRole as string | undefined) ?? "OWNER";
        session.user.extraPermissions = (token.extraPermissions as string[] | undefined) ?? [];
        session.user.sessionVersion = token.sessionVersion ?? 0;
        session.user.totpVerified = token.totpVerified === true;
      }
      return session;
    },
  },
});
