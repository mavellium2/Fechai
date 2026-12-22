import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import bcrypt from "bcryptjs";
import { BCRYPT_COST } from "@/lib/password";
import { z } from "zod";
import { logProtectedFailure } from "@/lib/protected-log";
import { rateLimit, formatWait } from "@/lib/rate-limit";
import { createTenantWithOwner } from "@/modules/tenants/provision";
import { REFERRAL_COOKIE } from "@/modules/affiliates/config";
import { attachReferralToTenant, ensureAffiliate } from "@/modules/affiliates/service";
import { isValidPlan } from "@/modules/billing/service";
import {
  onlyDigits,
  isValidPhone,
  BRAZILIAN_STATES,
  BUSINESS_SEGMENTS,
  REFERRAL_SOURCES,
  JOB_FUNCTIONS,
  OTHER_VALUE,
  OTHER_DETAIL_MAX,
} from "@/lib/br-lead";
import { strongPassword } from "@/lib/password-schema";
import { LEGAL_VERSION } from "@/lib/legal";
import { passesTurnstile } from "@/lib/turnstile";
import { sendVerificationEmail } from "@/modules/auth/email-verification";
import { checkAnswers, flowOf } from "@/modules/signup/questions";
import { signupProfile, signupSuppliers } from "@/modules/signup/profile";
import { signupBlock, SIGNUP_BLOCK_MESSAGES } from "@/modules/signup/gate";
import { deleteDraft } from "@/modules/signup/draft";
import { fillSignupRecords } from "@/modules/signup/profile-service";

/**
 * Texto livre que acompanha a opção "Outro" de segmento e de origem. Opcional
 * no schema e exigido pelo `superRefine` abaixo só quando a escolha foi
 * "outro" — a obrigatoriedade depende de outro campo, coisa que `z.string()`
 * sozinho não sabe expressar.
 */
const otherDetail = z.string().trim().max(OTHER_DETAIL_MAX).optional();

const schema = z
  .object({
    email: z.string().email(),
    // A política inteira (tamanho, classes de caractere, sequências) mora em
    // lib/password — o formulário usa exatamente a mesma função.
    password: strongPassword(),
    // Quem está criando a conta.
    name: z.string().trim().min(2, "Informe seu nome.").max(120),
    jobFunction: z.enum(JOB_FUNCTIONS.map((f) => f.value) as [string, ...string[]], {
      message: "Selecione sua função.",
    }),
    jobFunctionOther: otherDetail,
    phone: z.string().refine(isValidPhone, "Telefone inválido — inclua o DDD."),
    businessName: z.string().trim().min(2, "Informe o nome do negócio.").max(120),
    city: z.string().trim().min(1, "Informe a cidade").max(120),
    state: z.enum(BRAZILIAN_STATES, { message: "Selecione um estado." }),
    // Conferidas contra as perguntas do tipo de negócio (`checkAnswers`).
    answers: z.record(z.string(), z.union([z.string(), z.array(z.string()).max(20)])),
    whatsappOptIn: z.boolean().default(false),
    turnstileToken: z.string().max(2048).optional(),
    businessSegment: z.enum(BUSINESS_SEGMENTS.map((s) => s.value) as [string, ...string[]], {
      message: "Selecione qual é o seu negócio.",
    }),
    businessSegmentOther: otherDetail,
    referralSource: z.enum(REFERRAL_SOURCES.map((r) => r.value) as [string, ...string[]], {
      message: "Selecione como conheceu o fechai.",
    }),
    referralSourceOther: otherDetail,
    /**
     * Papéis escolhidos no cadastro. "cliente" = usa o agente; "afiliado" = ganha
     * comissão indicando. Não são exclusivos: a mesma pessoa pode ser os dois, e
     * é justamente o caso mais comum (quem usa e gosta é quem melhor indica).
     *
     * A conta (tenant) nasce sempre — o painel, os planos e o próprio login
     * dependem dela. Marcar "afiliado" apenas ACRESCENTA o cadastro no programa.
     */
    roles: z
      .array(z.enum(["cliente", "afiliado"]))
      .min(1, "Escolha como você vai usar o fechai.")
      .default(["cliente"]),
  })
  .superRefine((data, ctx) => {
    if (data.jobFunction === OTHER_VALUE && !data.jobFunctionOther) {
      ctx.addIssue({ code: "custom", path: ["jobFunctionOther"], message: "Conte qual é a sua função." });
    }
    // "Outro" sem o detalhe é um dado que não qualifica ninguém — a mesma
    // regra que o formulário aplica, repetida aqui porque o cliente não é
    // quem decide o que entra no banco.
    if (data.businessSegment === OTHER_VALUE && !data.businessSegmentOther) {
      ctx.addIssue({
        code: "custom",
        path: ["businessSegmentOther"],
        message: "Conte qual é o seu negócio.",
      });
    }
    const flow = flowOf(data.businessSegment);
    if (flow && Object.keys(checkAnswers([...flow.company, ...flow.routine], data.answers).errors).length) {
      ctx.addIssue({ code: "custom", path: ["answers"], message: "Responda todas as perguntas sobre o seu negócio." });
    }
    if (data.referralSource === OTHER_VALUE && !data.referralSourceOther) {
      ctx.addIssue({
        code: "custom",
        path: ["referralSourceOther"],
        message: "Conte como você conheceu o fechai.",
      });
    }
  });

/**
 * Freio por IP no cadastro.
 *
 * Cada requisição aqui roda um `bcrypt.hash` — caro em CPU de propósito — e
 * cria tenant + usuário. Sem limite, algumas requisições paralelas saturam a
 * VPS que também hospeda Postgres, Redis e o worker, derrubando o atendimento
 * de todos os tenants. O limite é generoso: ninguém cria 5 contas por hora do
 * mesmo IP de boa-fé, mas escritório com IP compartilhado não é bloqueado.
 */
const REGISTER_MAX_PER_IP = 5;
const REGISTER_WINDOW_SECONDS = 60 * 60;

async function clientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip")?.trim() ||
    "desconhecido"
  );
}

export async function POST(req: Request) {
  // Antes do parse e, principalmente, antes do bcrypt: quem está no limite não
  // deve custar a CPU que o ataque quer consumir (mesma ordem do login).
  const limit = await rateLimit(
    "register:ip",
    await clientIp(),
    REGISTER_MAX_PER_IP,
    REGISTER_WINDOW_SECONDS,
  );
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: `Muitas contas criadas deste endereço. Tente de novo em ${formatWait(
          limit.retryAfterSeconds,
        )}.`,
      },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos" },
      { status: 400 },
    );
  }

  const {
    email,
    password,
    name,
    jobFunction,
    jobFunctionOther,
    businessName,
    phone,
    city,
    state,
    answers: rawAnswers,
    whatsappOptIn,
    turnstileToken,
    businessSegment,
    businessSegmentOther,
    referralSource,
    referralSourceOther,
    roles,
  } = parsed.data;

  // Antes de dizer se o e-mail existe: robô não usa o cadastro como consulta.
  if (!(await passesTurnstile(turnstileToken, await clientIp()))) {
    return NextResponse.json(
      { error: "Não conseguimos confirmar que você não é um robô. Recarregue a página e tente de novo." },
      { status: 400 },
    );
  }

  const block = await signupBlock(email, jobFunction);
  if (block) {
    return NextResponse.json({ error: SIGNUP_BLOCK_MESSAGES[block], block }, { status: 409 });
  }

  const flow = flowOf(businessSegment)!;
  const { answers } = checkAnswers([...flow.company, ...flow.routine], rawAnswers);

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  const { tenant, user } = await createTenantWithOwner({
    tenantName: businessName,
    email,
    passwordHash,
    owner: {
      name,
      jobFunction,
      jobFunctionOther: jobFunction === OTHER_VALUE ? jobFunctionOther : undefined,
    },
    // Quem não marcou "usar no meu negócio" entra só como afiliado: o painel
    // esconde as telas do agente e o aviso de teste grátis.
    usesProduct: roles.includes("cliente"),
    answers,
    signup: { termsVersion: LEGAL_VERSION, whatsappOptIn },
    profile: signupProfile({
      segment: businessSegment,
      segmentOther: businessSegmentOther?.trim(),
      businessName,
      referralSource,
      answers,
    }),
    lead: {
      phone: onlyDigits(phone),
      city,
      state,
      businessSegment,
      // O detalhe só acompanha a opção "Outro": guardá-lo junto de um segmento
      // nomeado deixaria no banco um texto que a tela nunca mostra.
      businessSegmentOther:
        businessSegment === OTHER_VALUE ? businessSegmentOther?.trim() : undefined,
      referralSource,
      referralSourceOther:
        referralSource === OTHER_VALUE ? referralSourceOther?.trim() : undefined,
    },
  });

  // Indicação e programa de afiliados são EFEITOS COLATERAIS do cadastro: a
  // conta já existe e a pessoa já pode entrar. Uma falha aqui não pode
  // devolver erro — isso faria o formulário dizer "não deu certo" para quem
  // acabou de ter a conta criada, e a segunda tentativa bateria em
  // "e-mail já cadastrado".
  try {
    await fillSignupRecords({ tenantId: tenant.id, user, jobFunction, suppliers: signupSuppliers(businessSegment, answers) });
  } catch {
    logProtectedFailure("[register] falha ao completar a ficha do cliente");
  }

  try {
    await deleteDraft(email);
  } catch {
    logProtectedFailure("[register] falha ao apagar o rascunho do cadastro");
  }

  try {
    const sent = await sendVerificationEmail(user);
    if (!sent.ok) logProtectedFailure("[register] confirmação de e-mail não enviada");
  } catch {
    logProtectedFailure("[register] falha ao enviar a confirmação de e-mail");
  }

  const jar = await cookies();
  const refCode = jar.get(REFERRAL_COOKIE)?.value;
  if (refCode) {
    try {
      const planHint = jar.get(`${REFERRAL_COOKIE}_plano`)?.value?.toUpperCase();
      await attachReferralToTenant({
        code: refCode,
        tenantId: tenant.id,
        planKeyHint: planHint && isValidPlan(planHint) ? planHint : null,
      });
      // Crédito atribuído: o cookie cumpriu o papel e sai de cena, para uma
      // segunda conta no mesmo navegador não ser creditada de novo.
      jar.delete(REFERRAL_COOKIE);
      jar.delete(`${REFERRAL_COOKIE}_plano`);
    } catch {
      logProtectedFailure("[register] falha ao vincular indicação");
    }
  }

  if (roles.includes("afiliado")) {
    try {
      await ensureAffiliate(user.id);
    } catch {
      logProtectedFailure("[register] falha ao criar afiliado");
    }
  }

  return NextResponse.json({ ok: true, affiliate: roles.includes("afiliado") }, { status: 201 });
}
