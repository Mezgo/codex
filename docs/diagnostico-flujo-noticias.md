# Diagnóstico del flujo de noticias

## Intención de guardar

La petición completa debe acompañar a cada coordinador o nueva invocación de la CLI.
Si la solicitud original pide buscar y guardar, no se debe pasar solamente la frase
citada de búsqueda: también se transmite la intención de persistir, el destino y las
restricciones de la tarea. Los agentes de búsqueda no escriben en Supabase; el
coordinador entrega el resultado a `guardar-senales-airadar`. Si la petición solo
pide buscar, no se guardan señales sin una instrucción de persistencia.

La skill del proyecto está en `.codex/skills/ai-radar-news-signals/`. Si se usa una
copia global, hay que mantenerla sincronizada como indica `docs/ai-radar-sources.md`.
Estas reglas no pueden recuperar un contexto que se omitió antes de iniciar otra
sesión; el componente que lance esa sesión debe enviar la solicitud completa.

Si se necesita una sesión independiente de Codex, el punto de entrada del proyecto
es `npm run --silent search:news` desde la raíz del proyecto. Recibe por entrada estándar un objeto JSON
con la solicitud completa, una decisión explícita de persistencia y, cuando existan,
las restricciones. Por ejemplo, para solo buscar:

```json
{"request":"Busca noticias de IA","persistence":"none","constraints":[]}
```

Para una tarea que también solicita guardar, se usa `"persistence":"supabase"`.
El lanzador envía el contenido a `codex exec -` sin interpretarlo como un comando
de shell y rechaza entradas sin una decisión explícita. No incluyas credenciales en
la solicitud. La responsabilidad de aportar el contexto completo sigue siendo de
quien llama al lanzador: ninguna herramienta puede recuperar instrucciones que no
recibió.

Para comprobar la escritura y lectura de la API sin modificar Supabase real:

```bash
node --test tests/server/local-persistence-flow.test.js
```

La prueba usa un cliente en memoria, ejecuta el manejador real de la API y comprueba
la señal devuelta por la consulta pública. No verifica una búsqueda real ni una
escritura en la base remota.

### Guardado atómico y conflictos

El guardado preparado llama a `insert_daily_signals_atomic` en PostgreSQL. Recorre
las señales en el orden recibido y conserva la primera señal nueva cuyos ID y URL
primaria todavía no se hayan guardado. Las coincidencias se omiten sin modificar
señales ni fuentes existentes; una señal omitida no bloquea otra señal nueva. Las
URLs se comparan literalmente: variantes de una misma URL o noticias distintas
sobre un mismo evento requieren deduplicación adicional en la búsqueda.

La respuesta incluye `signalsInserted`, `signalsSkipped`, `sourcesInserted`,
`runId` y `executionAlreadyExists`. Si todas las señales son duplicadas, `runId`
es `null` y no se crea una ejecución vacía que oculte el último radar útil. Si ya
existe la ejecución con la misma fecha y petición, se devuelve su ID con
`executionAlreadyExists: true` y se omite el lote completo, incluso señales nuevas:
el reintento nunca modifica la ejecución anterior. Para una búsqueda nueva que
quiera guardar señales adicionales debe utilizarse una petición distinta.

La función procesa el lote en una sola transacción. Errores inesperados, como una
fuente corroborante duplicada dentro de una señal, revierten todo el lote.
Los bloqueos para URL e ID coordinan solicitudes que usan esta función; escrituras
directas o procesos antiguos que todavía usen el guardado anterior no los respetan.

La migración `supabase/migrations/20261210020817_atomic_daily_signal_insert.sql`
debe estar aplicada en la base antes de usar el código nuevo. Si falta la función,
el guardado falla sin recurrir al método anterior. El despliegue debe coordinar la
migración y la actualización o detención de cualquier proceso que use el método
anterior. No se han aplicado estos cambios en producción.

Para comprobar transacciones, duplicados y concurrencia en un Supabase local
desechable con la migración aplicada, configura explícitamente
`AI_RADAR_TEST_SUPABASE_URL` y `AI_RADAR_TEST_SUPABASE_KEY` para esa instancia, y
ejecuta:

```bash
node --test tests/atomic/persistence.integration.cjs tests/atomic/deduplication.integration.cjs
```

La prueba exige una URL de localhost y crea datos en la instancia indicada. No
utilices un túnel local hacia una base remota. Los datos existentes no se borran.

## Subagentes de la CLI

En la prueba local del 9 de diciembre de 2026, `codex-cli 0.160.0` no pudo iniciar
un subagente bajo `codex exec --ephemeral`: informó `no rollout found for thread id`.
La misma petición mínima funcionó con `codex exec` sin `--ephemeral`. Esto reproduce
una diferencia en esa versión y entorno, sin demostrar la causa interna ni garantizar
el comportamiento de otras versiones. Si no se pueden iniciar agentes, se debe
comunicar el fallo y si se usaron llamadas paralelas o trabajo secuencial. Una nueva
sesión no efímera puede servir como alternativa, pasando la petición completa.

## Error 500 al leer la última ejecución

El fallo inicial observado el 4 de diciembre no dejó detalles suficientes para
identificar su causa. La API sigue devolviendo un mensaje genérico al navegador; en
el servidor registra `daily_signals_latest_failed` con una categoría limitada y el
paso `find_latest_run`, `read_signals` o `unknown`. Los códigos reconocidos son
conexión rechazada, reiniciada, vencida, fallo DNS y permiso de base de datos;
otros errores se clasifican como `unknown`. No se registran el mensaje original,
la petición, credenciales ni el contenido de las señales. Una categoría desconocida
no identifica la causa; consulta el estado y los registros de la infraestructura
correspondiente sin copiar secretos.

Para probar recuperación y fecha mostrada usando respuestas simuladas:

```bash
npx playwright test tests/ui/recovery.spec.js
```

La prueba provoca un 500 y después responde con un fixture de fecha conocida;
comprueba la alerta, el botón de reintento y la fecha y señales recuperadas en
escritorio y móvil. La interfaz muestra también la hora de generación cuando la API
la proporciona, para distinguir ejecuciones del mismo día. No reproduce ni explica
el 500 histórico. Las pruebas aisladas
de UI y la prueba de integración de lectura real se describen por separado en
`docs/supabase-persistence.md`.
