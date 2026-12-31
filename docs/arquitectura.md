# Arquitectura y operación

Qué hace: una persona le cuenta a un agente qué inmueble busca, el agente guarda esa búsqueda, la búsqueda corre sola y avisa por Telegram solo lo nuevo o lo que bajó de precio. El 👍/👎 de cada aviso reordena las corridas siguientes.

## Dónde está cada cosa

| Pieza | Dónde | Para qué |
| --- | --- | --- |
| Código | GitHub, `sebcalcagno/buscador-prop` (privado) | Un push a `main` despliega producción |
| Panel y agente | Vercel (plan Hobby), https://buscador-prop.vercel.app | Next.js 16 y el agente eve, en un solo proyecto |
| Base de datos | Neon, AWS us-east-1 | Postgres con pgvector, 9 tablas |
| Modelos | Vercel AI Gateway | Clave propia, con tope de USD 5 por mes |
| Bot | Telegram, [@BuscadorInmueblesBot](https://t.me/BuscadorInmueblesBot) | Conversación, avisos y botones |
| Cron | cron-job.org, cada 15 minutos | Dispara las búsquedas vencidas |
| CI | GitHub Actions | Tipos, tests y `eve info` en cada push y PR. No frena el deploy |

El cron es externo porque Vercel Hobby solo permite crons diarios.

## Los tres recorridos

**1. Crear una búsqueda.** Telegram manda el mensaje a `/eve/v1/telegram`. El canal valida el secreto del webhook y que el ID esté en `TELEGRAM_ALLOWED_USER_IDS`. El agente (Claude Sonnet 5.5) completa los criterios con `propose_search`, pide confirmación y guarda con `save_search`. El chat del panel usa el mismo agente, con la cookie de sesión.

**2. Correr.** Hay tres disparadores: el cron (`POST /api/cron/runs`), el agente (`run_search_now`) y el botón del panel. Los tres llaman a `runSearch` en `core/run.ts`:

1. Reserva la búsqueda. Si ya hay una corrida en curso, no arranca otra.
2. Pide avisos a cada fuente y guarda altas, cambios de precio y bajas.
3. Agrupa el mismo inmueble publicado en varios portales.
4. Analiza fotos (con el modelo de `VISION_MODEL`, hoy Claude Haiku 5.5) y calcula embeddings, una vez por aviso y hasta 40 avisos por corrida.
5. Filtra por criterios, puntúa y ordena.
6. Manda hasta 8 avisos por Telegram; el resto queda en el panel.
7. Guarda el log en `search_runs` y programa la próxima corrida.

**3. Aprender.** El 👍/👎 se guarda en `search_matches`. Cada 3 votos se regenera el perfil de preferencias, salvo que se haya editado a mano. El perfil y los votos pesan en el orden de la corrida siguiente.

## Reserva de corridas

`openRun` bloquea la fila de la búsqueda, mira si hay una corrida sin terminar de menos de 10 minutos y, si no la hay, inserta la nueva en la misma transacción. Si la hay, lanza `RunInProgressError`: el cron la saltea, y el agente y el panel avisan que ya está corriendo. Una corrida cortada por Vercel deja de bloquear a los 10 minutos.

## Tablas

| Tabla | Guarda |
| --- | --- |
| `users` | Una persona por chat de Telegram |
| `searches` | Criterios, frecuencia, perfil y `next_run_at` |
| `listings` | Avisos de cada fuente, con fotos, atributos y embedding |
| `properties` | El inmueble que agrupa avisos repetidos |
| `price_history` | Cada precio observado |
| `search_matches` | Resultado por búsqueda: puntaje, aviso enviado y voto |
| `search_runs` | Log de cada corrida |
| `magic_links` | Links de acceso, guardados como hash |
| `ai_usage` | Cada llamada a modelos de las corridas, con tokens y errores |

## Seguridad

- **Bot:** solo los IDs de `TELEGRAM_ALLOWED_USER_IDS`. Vacío significa nadie. A los demás les responde con su ID.
- **Panel:** link de un solo uso que vence a los 15 minutos; la sesión dura 30 días. Sacar a alguien de la lista no cierra su sesión del panel.
- **Cron:** exige `Authorization: Bearer <CRON_SECRET>`.
- **Público sin login:** `/login`, las páginas de avisos `/mock/aviso/…` y todo lo que esté en `public/`, incluidas las fotos.

## Variables de producción

Se editan en Vercel → Settings → Environment Variables. **Un cambio necesita redeploy.** La lista comentada está en `.env.example`.

| Variable | Nota |
| --- | --- |
| `DATABASE_URL` | La carga la integración de Neon (con pooler) |
| `APP_URL` | URL pública, sin barra final |
| `AUTH_SECRET` | Firma las sesiones. Cambiarla cierra todas |
| `CRON_SECRET` | La misma en cron-job.org |
| `AI_GATEWAY_API_KEY` | Clave del gateway |
| `VISION_MODEL` | `anthropic/claude-haiku-5.5` |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | De @BotFather |
| `TELEGRAM_WEBHOOK_SECRET_TOKEN` | Si cambia, volver a registrar el webhook |
| `TELEGRAM_ALLOWED_USER_IDS` | IDs separados por coma |

`AGENT_MODEL` no tiene efecto: el modelo de la conversación está fijo en `agent/agent.ts`.

## Tareas comunes

- **Publicar un cambio:** push a `main`. Correr antes `npm run lint` y `npm run test:all`.
- **Cambio de esquema:** editar `db/schema.ts`, correr `npm run db:generate` y después `DATABASE_URL='<url directa>' npm run db:migrate`. El deploy no migra solo.
- **Dar acceso a alguien:** le escribe al bot, pasa su ID, se agrega a la variable y se redeploya.
- **Volver atrás:** Vercel → Deployments → un deploy anterior → Instant Rollback.
- **Cambiar los datos:** ver [datos.md](datos.md).

## Si algo falla

| Síntoma | Dónde mirar |
| --- | --- |
| El bot no contesta | Logs de Vercel en `/eve/v1/telegram`; `getWebhookInfo` de Telegram |
| "MODEL_CALL_FAILED" | Crédito y tope de la clave en AI Gateway |
| No llegan avisos | Log de corridas en el panel; historial de cron-job.org |
| El cron da 401 | `CRON_SECRET` distinto entre Vercel y cron-job.org |

## Límites conocidos

- Los portales son simulados. Conectar Mercado Libre, Zonaprop o Argenprop está pendiente.
- La primera corrida real tardó 2 minutos de los 5 que permite Vercel, y el cron procesa las búsquedas una tras otra. Con varias búsquedas nuevas a la vez puede cortarse; bajar `ENRICH_PER_RUN` lo evita.
