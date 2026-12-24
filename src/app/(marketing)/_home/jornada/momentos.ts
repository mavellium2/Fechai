/** Etapas do quadro de vendas que a conversa atravessa. */
export const ETAPAS = ["Novo contato", "Em conversa", "Agendado", "Compareceu", "Fechado"] as const;

/** A história de um contato só. `etapa` é a posição dele em `ETAPAS`. */
export const MOMENTOS = [
  {
    dia: "Quinta-feira",
    hora: "21:47",
    titulo: "Responde na hora",
    texto: "O contato escreve depois do expediente e recebe resposta em segundos, com as informações que você deu.",
    etapa: 1,
  },
  {
    dia: "Um minuto depois",
    hora: "21:48",
    titulo: "Marca na agenda",
    texto: "Entende o áudio, confere os horários livres e grava o compromisso no Google Agenda, na Apple ou no Clinicorp.",
    etapa: 2,
  },
  {
    dia: "Sexta-feira",
    hora: "08:00",
    titulo: "Lembra antes da hora",
    texto: "O lembrete sai sozinho e já pede a confirmação. Se a pessoa faltar, ele pode chamar para remarcar.",
    etapa: 2,
  },
  {
    dia: "Sexta-feira",
    hora: "11:30",
    titulo: "Chama gente quando é caso de gente",
    texto: "O grupo da equipe recebe o resumo. Alguém responde “assumo” e segue a conversa, sem pedir para repetir nada.",
    etapa: 3,
  },
  {
    dia: "Quatro dias depois",
    hora: "10:00",
    titulo: "Volta a falar com quem sumiu",
    texto: "A retomada vai em etapas, nos horários que você escolher, até a pessoa responder ou pedir para parar.",
    etapa: 4,
  },
  {
    dia: "Primeiro dia do mês",
    hora: "09:00",
    titulo: "Mostra o que deu resultado",
    texto: "Quantos chegaram, marcaram, compareceram e fecharam, e de qual anúncio cada um veio.",
    etapa: 4,
  },
] as const;

/** Primeiro momento do dia: antes dele a página é noite. */
export const AMANHECE = 2;
