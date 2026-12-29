# buscador-prop

Buscador de inmuebles con IA. El usuario le cuenta a un agente qué busca (texto, audio o fotos), el agente lo convierte en una **búsqueda guardada**, la búsqueda corre sola cada cierto tiempo y avisa por **Telegram** solo lo nuevo o lo que bajó de precio, con botones 👍/👎 que reordenan las próximas corridas.

**En producción:** https://buscador-prop.vercel.app · **Documentación:** [arquitectura y operación](docs/arquitectura.md) · [datos: inmuebles propios y sintéticos](docs/datos.md)

Plan y arquitectura: doc "Buscador de inmuebles con IA — Plan y arquitectura" (pestaña *Plan de implementación*).

## Estado

| Etapa | Qué incluye | Estado |
| --- | --- | --- |
| 0 · Spike de eve | eve **0.91.0** (última estable): agente por archivos, tools con zod, canal de Telegram propio, schedules, Next.js | Hecho: ver [Decisiones](#decisiones-de-la-etapa-0) |
| 1 · Esqueleto | Next.js + eve + Postgres/pgvector, esquema, proveedor mock, agente que arma y guarda criterios, Telegram de entrada, magic link | Hecho |
| 2 · Corridas | Despachador cada 15 min, catálogo → fuentes → dedup → puntaje → novedad → aviso con foto y botones, feedback | Hecho |
| 3 · Aprendizaje | Análisis de fotos (una vez por aviso), embeddings, puntaje con feedback, perfil de preferencias editable, panel completo | Hecho |
| 4 · Datos reales | Mercado Libre, catálogo compartido, Zonaprop/Argenprop | Pendiente (depende del acceso a los datos) |

Se pueden cargar inmuebles y fotos reales en `data/inmuebles.json` ([cómo](docs/datos.md)). Los portales actuales son **simulados** ("Portal Norte" y "Portal Sur"): un mercado determinista que agrega avisos, baja precios, da de baja y republica con el tiempo, con el mismo inmueble publicado en los dos portales para ejercitar la deduplicación. Las fotos son ilustraciones generadas (`npm run mock:photos`).

## Arquitectura

```
agent/            agente eve: instrucciones, 6 tools, canales (web y Telegram)
  tools/          propose_search, save_search, list_searches, update_search, run_search_now, get_panel_link
  channels/       eve.ts (chat del panel, auth por cookie), telegram.ts (/panel, notas de voz, 👍/👎)
app/              panel Next.js 16: login, búsquedas, detalle (resultados, perfil, criterios, log), chat
core/             lógica sin framework: criterios, normalización, proveedores, dedup, novedad,
                  puntaje, embeddings, fotos, perfil, avisos de Telegram, corrida (run.ts)
db/               esquema Drizzle (9 tablas, pgvector), migraciones, repositorio y consultas
lib/              sesión firmada (jose), wiring de dependencias
scripts/          migrate, seed, run-due, local-db (PGlite), set-telegram-webhook, generate-mock-photos
tests/            unit (core) e integration (corridas, feedback, despachador, tools, Telegram)
```

- **Next.js aloja al agente** (`withEve` en `next.config.ts`): `/eve/v1/*` va al agente, el resto al panel. Un solo proyecto de Vercel. Un cron externo llama a `POST /api/cron/runs` cada 15 minutos (Vercel Hobby solo permite crons diarios).
- **Corrida** (`core/run.ts`): abre el log → catálogo propio → proveedores → upsert + historial de precios + bajas/republicaciones → dedup en `properties` → enriquecimiento (fotos y embedding, acotado por corrida) → puntaje y orden → novedades → avisos (máx. 8 por corrida, el resto resumido con link al panel) → cierra el log. Cada paso es idempotente; el despachador reclama búsquedas con `FOR UPDATE SKIP LOCKED` y un lease de 30 min, y una corrida en curso bloquea cualquier otra de la misma búsqueda.
- **Novedad**: nunca mostrado en esta búsqueda, republicado después de mostrado, o bajó más de 1 % respecto del precio avisado. Lo marcado 👎 no se vuelve a avisar.
- **Puntaje**: filtros duros (operación, zona, tipo, presupuesto con conversión USD/ARS) + puntaje blando (opcionales, atributos de fotos, cercanía al presupuesto) + término aprendido: similitud al centroide de 👍 menos al de 👎, más el perfil, estandarizado dentro de la corrida (peso 0,2).
- **Sin clave de modelos** todo funciona salvo la conversación: los embeddings usan un hashing local determinista y los atributos de fotos los declara el mock. Con `AI_GATEWAY_API_KEY` se usan el modelo de visión, embeddings reales y el resumen del perfil por LLM; cada llamada queda en `ai_usage`.

## Desarrollo local

Requisitos: Node 24 (`/opt/homebrew/opt/node@24/bin` en esta máquina) y Postgres con pgvector.

```bash
npm install
cp .env.example .env.local        # completar AUTH_SECRET (>= 32 caracteres)

# Base de datos: Docker…
npm run db:up                     # pgvector/pgvector:pg17 en el puerto 5434
# …o, sin Docker, PGlite (Postgres en WASM con pgvector) en el puerto 5435:
npm run db:local                  # y en .env.local: DATABASE_URL=postgres://postgres@127.0.0.1:5435/postgres, DB_LOCAL_PGLITE=true

npm run db:migrate
npm run db:seed                   # usuario de prueba con 2 búsquedas
npm run runs:due                  # corre las búsquedas vencidas una vez
npm run dev                       # http://localhost:3000 (Next + agente eve)
```

En desarrollo, `/login` tiene un botón "Entrar como usuario de prueba". El despachador se dispara con `npm run runs:due`, o por HTTP con `curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/runs`.

Tests: `npm run test` (unit), `npm run test:integration`, `npm run test:all`. No necesitan base de datos externa.

## Puesta en producción (Vercel Hobby)

1. **Neon**: crear la base y migrar desde la máquina local con la URL directa: `DATABASE_URL='…' npm run db:migrate` (crea la extensión `vector`). No correr `db:seed`.
2. **Telegram**: crear el bot con @BotFather.
3. **Vercel**: importar el repo con Node 24 y Build Command `next build`. Variables de Production: `DATABASE_URL` (pooler), `APP_URL` (https del deploy), `AUTH_SECRET`, `CRON_SECRET`, `AI_GATEWAY_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET_TOKEN` y `TELEGRAM_ALLOWED_USER_IDS`. Cambiar una variable requiere redeployar.
4. **Webhook**: con las variables de Telegram de producción, `APP_URL=https://… npm run telegram:webhook`.
5. **Acceso**: escribirle al bot; responde con el ID de quien escribe. Ponerlo en `TELEGRAM_ALLOWED_USER_IDS` y redeployar.
6. **Cron externo** (por ejemplo cron-job.org): cada 15 minutos, `POST https://…/api/cron/runs` con el header `Authorization: Bearer <CRON_SECRET>`. Responde `202` y corre en segundo plano; los errores quedan en los logs de Vercel.

## Decisiones de la etapa 0

- **eve 0.91.0 fijada exacta** (la última estable; `latest` en npm apunta a `1.0.0-rc.6`). La API cambió bastante entre 0.91 y el RC: al subir, revisar `node_modules/eve/docs/guides/prepare-for-1-0.md`.
- **Agente y canales con eve**: tools tipadas con zod, memoria de sesión, canal web (`useEveAgent`) y canal de Telegram con webhook en `/eve/v1/telegram`. Las fotos llegan al modelo como imágenes; el modelo saca los atributos.
- **Notas de voz**: el canal de Telegram de 0.91 solo reenvía fotos y documentos; las notas de voz se transcriben en `onMessage` y la transcripción se escribe en el texto del mensaje (queda en el historial). En el panel, el audio se transcribe en `/api/transcribe` y va a la caja de texto.
- **Corridas como código, no como turnos del agente**: `POST /api/cron/runs`, llamado por un cron externo cada 15 minutos, hace de despachador sobre `next_run_at` en Postgres. No hace falta el modelo para correr una búsqueda.
- **Botones 👍/👎 propios**: los avisos se mandan con la Bot API directamente; los `callback_query` que no son de eve llegan a `onCallbackQuery`.
- **Drizzle + postgres-js** con `prepare: false` (compatible con el pooler de Neon).

## Limitaciones conocidas

- `pglite-socket` (la alternativa local sin Docker) multiplexa una sola conexión: por eso `DB_LOCAL_PGLITE=true` usa una conexión y desactiva `fetch_types`. Es solo para desarrollo.
- El chat necesita `AI_GATEWAY_API_KEY` (o `npx eve dev` + `/login`) para responder.
