# Datos: inmuebles propios y sintéticos

Hay dos fuentes, y se pueden usar juntas:

| Fuente | De dónde sale | Para qué |
| --- | --- | --- |
| Inmuebles propios | `data/inmuebles.json` y `public/inmuebles/` | Inmuebles y fotos reales, o ficticios escritos a mano |
| Portal Norte y Portal Sur | Los genera `core/providers/mock/` | Volumen: altas, bajas y cambios de precio sin cargar nada |

## Cargar inmuebles reales

1. Copiar las fotos a `public/inmuebles/`, por ejemplo `ph-saavedra-01-frente.jpg`. JPG o PNG, de menos de 5 MB (el límite de Telegram para fotos por URL). Unos 1600 px de ancho alcanzan.
2. Agregar el inmueble a `data/inmuebles.json`. `data/inmuebles.ejemplo.json` tiene dos para copiar.
3. Correr `npm test`: avisa si falta un campo, hay un id repetido o no existe una foto.
4. Hacer commit y push a `main`. Cuando termina el deploy, entran en la próxima corrida de cada búsqueda que coincida.

| Campo | Obligatorio | Valores |
| --- | --- | --- |
| `id` | sí | Único y estable: minúsculas, números y guiones |
| `title`, `address`, `zone` | sí | Texto. `zone` es el barrio que se usa al buscar |
| `operation` | sí | `venta` o `alquiler` |
| `propertyType` | sí | `casa`, `ph` o `departamento` |
| `price`, `currency` | sí | Número sin puntos; `USD` o `ARS` |
| `rooms`, `areaM2`, `expenses` | no | Números. `expenses` en ARS. `rooms` son ambientes, no dormitorios |
| `garage`, `creditEligible` | no | `true` o `false` |
| `description` | no | Texto |
| `photos` | no | `/inmuebles/archivo.jpg` o una URL `https://`. Se analizan las 3 primeras |
| `url` | no | Aviso original. Si falta, el link abre una página de la app |

Qué pasa al editar el archivo:

- **Bajar `price` más de 1 %** genera un aviso de "Bajó de precio".
- **Borrar un inmueble** lo da de baja en la próxima corrida.
- **Cambiar las fotos** no las vuelve a analizar. Para eso, usar un `id` nuevo.

**Las fotos y la página de cada inmueble son públicas:** cualquiera con el link las ve, sin login. No publicar direcciones exactas, caras ni documentos sin permiso, y usar solo fotos propias o autorizadas.

## Generar más datos sintéticos

**A mano o con IA.** Pedirle a un modelo filas para `data/inmuebles.json`:

> Generá 20 inmuebles ficticios de CABA como un array JSON con la misma estructura que este ejemplo: *(pegar `data/inmuebles.ejemplo.json`)*. Precios verosímiles por barrio, ids únicos, `photos` vacío, sin `url`.

**Más volumen en los portales simulados.** Ya aparece una propiedad nueva por hora. Para sumar más, en `core/providers/mock/world.ts`:

- `BASE_INVENTORY`: cuántas hay desde el principio (300).
- `ARRIVALS_PER_TICK`: cuántas aparecen por hora (1).

Estos dos cambios agregan avisos sin alterar los que ya existen.

**Otros barrios, precios o fotos.** `ZONES` y `POOL` en `core/providers/mock/data.ts`. Después de tocar `POOL`, `npm run mock:photos` redibuja las ilustraciones. Esto, igual que cambiar `MOCK_SEED`, **sí altera los avisos existentes**: conviene vaciar el catálogo.

Más avisos significan más análisis de fotos, que gastan crédito de IA. El tope por corrida es `ENRICH_PER_RUN` (40).

## Quedarse solo con los inmuebles propios

1. En Vercel, `MOCK_ENABLED=false`, y redeployar.
2. Vaciar el catálogo. Sin esto, los avisos simulados ya guardados siguen apareciendo, porque nadie los da de baja.

## Vaciar el catálogo

En el SQL Editor de Neon. **Borra todos los avisos, resultados y votos, y no se puede deshacer.** Quedan los usuarios, las búsquedas y sus perfiles.

```sql
truncate listings, properties, price_history, search_matches;
```

La próxima corrida vuelve a cargar todo y avisa como si fuera nuevo.

## Conectar un portal real

Implementar `ListingProvider` (`core/providers/types.ts`) y sumarlo en `core/providers/index.ts`. `core/providers/own.ts` es el ejemplo más corto. Dos reglas: `externalId` tiene que ser estable, y `search` tiene que devolver **todo** lo vigente para esa zona y tipo, porque lo que falta se da de baja. Si la fuente falla, tiene que lanzar un error y no devolver una lista vacía.
