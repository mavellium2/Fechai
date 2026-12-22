# units

Unidades (filiais) da conta e o recorte de dados por unidade. Decisão em [ADR-006](../../../docs/decisions/ADR-006-organizacao-unidades-membros.md).

`units.ts` reúne:

- cadastro: `ensurePrimaryUnit`, `listUnits`, `createUnit`, `updateUnit`, `setUnitActive`;
- recorte de quem olha: `memberUnitScope`, `resolveUnitScope` e os filtros `conversationWhereForUnits`, `appointmentWhereForUnits`, `leadWhereForUnits`;
- integração: `tenantClinicorpBusinesses` e `agendaUnit`.

Toda conta tem a unidade principal, criada na primeira leitura. Fuso e expediente vêm do agente da unidade, não dela. O filtro de unidade soma ao `tenantId` e não o substitui.
