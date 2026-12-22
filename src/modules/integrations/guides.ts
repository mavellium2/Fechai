/**
 * Conteúdo das páginas de detalhe de cada integração: o que é, o que precisa
 * e como conectar. Texto puro, sem regra de negócio — a tela só exibe.
 *
 * `videoUrl`: quando houver um tutorial gravado, coloque o link aqui e o cartão
 * "Assistir ao tutorial" aparece sozinho.
 */
export type GuideId = "whatsapp" | "whatsapp-oficial" | "widget" | "instagram" | "google" | "icloud" | "clinicorp" | "bitrix24";

export type Guide = {
  name: string;
  tagline: string;
  category: "Canais" | "Agendas" | "CRM e gestão";
  /** Tempo médio para conectar, em linguagem simples. */
  time: string;
  about: string[];
  /** O que a integração faz na prática, em itens curtos. */
  does: string[];
  requirements: string[];
  steps: { title: string; text: string }[];
  security: string;
  videoUrl?: string | null;
  /** Integrações que aparecem em "Relacionadas", no fim da página. */
  related: GuideId[];
};

export const INTEGRATION_GUIDES: Record<GuideId, Guide> = {
  whatsapp: {
    name: "WhatsApp por QR code",
    tagline: "Conecte o número que você já usa, lendo um código no celular",
    category: "Canais",
    time: "2 minutos",
    about: [
      "Conecte o número de WhatsApp da clínica para o agente conversar com os clientes, tirar dúvidas e marcar horários, e para você assumir a conversa quando quiser.",
      "É o jeito mais rápido: não precisa de cadastro na Meta nem de número novo. Você lê um código no celular, como no WhatsApp Web.",
    ],
    does: [
      "Responde as mensagens recebidas no número conectado, inclusive em grupos se você permitir",
      "Deixa você assumir qualquer conversa e devolver ao agente depois",
      "Envia lembretes de consulta e mensagens de acompanhamento",
    ],
    requirements: [
      "O celular com o WhatsApp do número que será conectado",
      "O celular precisa continuar com internet para a conexão ficar ativa",
    ],
    steps: [
      { title: "Abra o código", text: "A tela mostra um código QR assim que você abre a página." },
      { title: "Leia no celular", text: "No WhatsApp, vá em Aparelhos conectados, toque em Conectar um aparelho e aponte a câmera para o código." },
      { title: "Teste", text: "Mande uma mensagem de outro celular para o número e veja o agente responder em Conversas." },
    ],
    security: "A conexão é só da sua conta. Você desconecta quando quiser, e as mensagens ficam apenas nas conversas da sua conta.",
    related: ["whatsapp-oficial", "instagram", "widget"],
  },
  "whatsapp-oficial": {
    name: "WhatsApp API oficial",
    tagline: "Número oficial da Meta, para conversas e Disparos em massa",
    category: "Canais",
    time: "15 minutos",
    about: [
      "A API oficial é a forma que a própria Meta oferece para empresas. Com ela você faz os Disparos em massa com modelos aprovados e o número fica protegido contra bloqueios por uso automatizado.",
      "O número é próprio da API e também atende conversas com o agente. Se você só quer o agente respondendo, o QR code é mais simples.",
    ],
    does: [
      "Envia Disparos com modelos de mensagem aprovados pela Meta",
      "Atende as conversas do número oficial com o seu agente",
      "Mantém o número conectado sem depender do celular ligado",
    ],
    requirements: [
      "Uma conta no Facebook Business (portfólio empresarial)",
      "Um número de telefone que não esteja ativo no aplicativo do WhatsApp",
      "Acesso de administrador ao portfólio empresarial",
    ],
    steps: [
      { title: "Inicie a conexão", text: "Clique em conectar e entre com o Facebook da empresa." },
      { title: "Escolha ou crie o número", text: "Selecione o número da API oficial e confirme o código recebido por SMS ou ligação." },
      { title: "Aprove os modelos", text: "Para os Disparos, a Meta precisa aprovar os modelos de mensagem. Isso acontece em Disparos." },
    ],
    security: "O acesso é autorizado pela Meta e guardado cifrado. Você revoga quando quiser no portfólio empresarial.",
    related: ["whatsapp", "instagram", "widget"],
  },
  widget: {
    name: "Botão no site",
    tagline: "Atenda quem visita o seu site, sem sair da página",
    category: "Canais",
    time: "3 minutos",
    about: [
      "Um botão de conversa que aparece no seu site. Quem visita fala com o agente ali mesmo, e a conversa chega em Conversas junto com as do WhatsApp.",
      "Você personaliza cor, ícone e saudação, e cola um único código no site.",
    ],
    does: [
      "Mostra um botão flutuante com a saudação que você escolher",
      "Atende o visitante com o mesmo agente do WhatsApp",
      "Guarda a conversa como um contato novo no Fechai",
    ],
    requirements: ["Acesso para editar o site (ou alguém que cole o código para você)"],
    steps: [
      { title: "Personalize o botão", text: "Escolha cor, formato, ícone e a mensagem de boas-vindas." },
      { title: "Copie o código", text: "Use o botão de copiar da caixa de código." },
      { title: "Cole no site", text: "Cole antes do fechamento da tag body. Em WordPress, Wix ou construtores parecidos, use o campo de código personalizado." },
    ],
    security: "O código só mostra o botão. O visitante não tem acesso a nenhum dado da sua conta.",
    related: ["whatsapp", "instagram"],
  },
  instagram: {
    name: "Instagram Direct",
    tagline: "O mesmo agente respondendo as mensagens do Instagram",
    category: "Canais",
    time: "2 minutos",
    about: [
      "Conecte a conta do Instagram da clínica para o agente responder as mensagens do Direct, com o mesmo conhecimento e as mesmas regras do WhatsApp.",
      "As conversas do Instagram aparecem em Conversas, e você assume quando quiser.",
    ],
    does: [
      "Responde mensagens do Direct dentro da janela de 24 horas permitida pelo Instagram",
      "Cria o contato no Fechai quando alguém escreve pela primeira vez",
      "Deixa você assumir a conversa e responder pelo painel",
    ],
    requirements: [
      "Uma conta do Instagram profissional (comercial ou de criador de conteúdo)",
      "O login e a senha dessa conta para autorizar a conexão",
    ],
    steps: [
      { title: "Use uma conta profissional", text: "No Instagram, vá em Configurações, Tipo de conta e ferramentas, e mude para conta profissional se ainda não for." },
      { title: "Clique em Conectar", text: "Você vai para o Instagram, entra na conta e autoriza o Fechai a ler e responder mensagens." },
      { title: "Teste", text: "Mande uma mensagem para a conta, de outro perfil, e veja o agente responder." },
    ],
    security: "Você autoriza pelo próprio Instagram, sem passar a senha para o Fechai. O acesso é guardado cifrado e você desconecta quando quiser.",
    related: ["whatsapp", "widget"],
  },
  google: {
    name: "Google Agenda",
    tagline: "Os horários marcados aparecem na sua agenda do Google",
    category: "Agendas",
    time: "1 minuto",
    about: [
      "Cada horário marcado pelo agente vira um evento na sua Google Agenda, e fica fácil acompanhar pelo celular.",
    ],
    does: [
      "Cria o evento quando uma consulta é marcada",
      "Atualiza ou remove o evento quando a consulta muda ou é cancelada",
    ],
    requirements: ["Uma conta do Google com acesso à agenda que vai receber os horários"],
    steps: [
      { title: "Ligue a integração", text: "Use o interruptor da tela." },
      { title: "Entre com o Google", text: "Escolha a conta e autorize o acesso à agenda." },
      { title: "Escolha a agenda", text: "Defina em qual agenda os eventos serão criados." },
    ],
    security: "O acesso é pedido pelo Google, e você revoga quando quiser nas configurações da sua conta Google.",
    related: ["icloud", "clinicorp"],
  },
  icloud: {
    name: "Calendário da Apple",
    tagline: "Horários no iPhone e respeito ao que você já ocupou lá",
    category: "Agendas",
    time: "3 minutos",
    about: [
      "Envia os horários marcados para o Calendário do iPhone e lê o que você já ocupou lá, para o agente não marcar em cima de um compromisso.",
    ],
    does: [
      "Cria os horários no Calendário do iPhone",
      "Considera os compromissos que você já tem ao oferecer horários",
    ],
    requirements: [
      "Um Apple ID com verificação em duas etapas",
      "Uma senha específica de app, gerada em appleid.apple.com",
    ],
    steps: [
      { title: "Gere uma senha de app", text: "Em appleid.apple.com, entre em Segurança, Senhas de app, e crie uma para o Fechai." },
      { title: "Informe o Apple ID e a senha de app", text: "Use a senha de app, e não a senha do seu Apple ID." },
      { title: "Escolha o calendário", text: "Defina onde os horários serão criados e quais calendários o agente deve respeitar." },
    ],
    security: "Você usa uma senha de app, que dá acesso só ao calendário e pode ser apagada a qualquer momento. Ela é guardada cifrada.",
    related: ["google", "clinicorp"],
  },
  clinicorp: {
    name: "Clinicorp",
    tagline: "O agente marca na agenda do seu sistema da clínica",
    category: "Agendas",
    time: "5 minutos",
    about: [
      "Conecte o Clinicorp para o agente consultar os horários livres e enviar cada consulta marcada para a agenda da clínica.",
    ],
    does: [
      "Consulta o que já está ocupado na agenda do Clinicorp",
      "Envia os agendamentos feitos pelo agente",
    ],
    requirements: ["Acesso de administrador ao Clinicorp", "Os dados de integração do Clinicorp: usuário da API, token da API e Id do assinante"],
    steps: [
      { title: "Pegue as credenciais", text: "No Clinicorp, gere ou peça ao suporte deles as credenciais de integração da clínica." },
      { title: "Informe no Fechai", text: "Preencha usuário da API, token da API e Id do assinante, e conecte." },
      { title: "Escolha a clínica", text: "Se houver mais de uma, selecione a que o agente deve usar e o profissional padrão." },
    ],
    security: "As credenciais são guardadas cifradas e usadas só para falar com o Clinicorp.",
    related: ["google", "icloud", "bitrix24"],
  },
  bitrix24: {
    name: "Bitrix24",
    tagline: "Leads e agendamentos indo direto para o seu CRM",
    category: "CRM e gestão",
    time: "5 minutos",
    about: [
      "Envie os contatos e as oportunidades do Fechai para o CRM Bitrix24, sem digitar duas vezes.",
    ],
    does: [
      "Cria o lead no Bitrix24 quando alguém conversa com o agente",
      "Registra os agendamentos feitos",
    ],
    requirements: ["Um portal Bitrix24", "Um webhook de entrada criado no portal"],
    steps: [
      { title: "Crie o webhook no Bitrix24", text: "No portal, vá em Aplicativos, Recursos para desenvolvedores, Outros, Webhook de entrada, e libere o acesso ao CRM." },
      { title: "Cole o endereço no Fechai", text: "Copie o endereço do webhook para o campo da tela." },
      { title: "Teste", text: "Crie um contato de teste no Fechai e confira se ele aparece no Bitrix24." },
    ],
    security: "O endereço do webhook é guardado cifrado. Você pode revogá-lo no Bitrix24 a qualquer momento.",
    related: ["clinicorp"],
  },
};
