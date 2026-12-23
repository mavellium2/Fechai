# Integrações de calendário — Telas

| Local | Componente | Configuração |
|---|---|---|
| `/integracoes/google-agenda`, `/integracoes/apple` e `/integracoes/clinicorp` | `CalendarFeatureToggles` | Habilita cada provedor e apresenta o formulário no próprio card pela prop `panels`. |
| Google Agenda | `GoogleCalendarCard` | Conectar por OAuth, ligar ou pausar envio e desconectar. |
| Clinicorp | `ClinicorpCard` | Autenticar com usuário e token de API, selecionar clínica, profissional e categoria e configurar envio e disponibilidade. |
| Histórico de pacientes | `ClinicorpCard` | Com acesso à conta inteira, mostra etapa, totais e próxima leitura. Permite atualizar o progresso e confirmar a releitura após a conclusão. A ficha em Contatos mostra o histórico individual. |
| Calendário da Apple | `IcloudCalendarCard` | Informar Apple ID e senha de app, escolher calendário de envio e calendários ocupados. Exibe falhas e estado da conexão. |
| `/agenda` | `CalendarSyncStatus`, `ClinicorpAppointmentItem`, `IcloudEventItem` | Estado com link para gerenciamento, itens externos e avisos de leitura. |

[Página de integrações](../../../src/app/(dashboard)/integracoes/page.tsx) · [Página da agenda](../../../src/app/(dashboard)/agenda/page.tsx)
