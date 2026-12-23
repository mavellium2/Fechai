import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    role?: string;
    tenantId?: string;
    /** Papel na equipe da clínica (SEG-03). */
    teamRole?: string;
    extraPermissions?: string[];
    /** Versão das sessões no momento do login (SEG-04). */
    sessionVersion?: number;
    totpVerified?: boolean;
  }
  interface Session {
    user: {
      id: string;
      role: string;
      tenantId: string;
      /** Papel na equipe da clínica (SEG-03): OWNER, ADMIN, AGENT ou VIEWER. */
      teamRole: string;
      /** Permissões da pessoa além das do papel. */
      extraPermissions?: string[];
      /** O que a conta não liberou para o suporte (SEG-19). */
      deniedPermissions?: string[];
      sessionVersion?: number;
      totpVerified?: boolean;
      /** true quando o superadmin está vendo o painel de outro usuário. */
      impersonating?: boolean;
      /**
       * Na personificação, o admin real (o `id` acima é o do cliente). É quem
       * fica como autor de mensagem, responsável e trilha (SEG-08).
       */
      actorUserId?: string;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role?: string;
    tenantId?: string;
    teamRole?: string;
    extraPermissions?: string[];
    /** SEG-04: comparada com `User.sessionVersion` a cada renovação. */
    sessionVersion?: number;
    totpVerified?: boolean;
    /** Instante do login (ms): a sessão cai depois de 7 dias mesmo em uso. */
    loginAt?: number;
    /** Último "último acesso" gravado (ms). */
    seenAt?: number;
  }
}
