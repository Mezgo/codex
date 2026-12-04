# Fuentes de AI Radar

La versión compartida de la skill `ai-radar-news-signals` vive en
`.codex/skills/ai-radar-news-signals/`. Abre una nueva sesión de Codex desde el
repositorio para que descubra la skill del proyecto. Si ya existe una copia global
con el mismo nombre, mantenlas sincronizadas y comprueba cuál utiliza tu sesión.

La skill consulta la tabla `AI Radar Sources` de Notion al iniciar cada búsqueda.
Tras una lectura completa y exitosa, agrupa las fuentes activas por tipo, las ordena
por prioridad y actualiza `config/sources.json`. Si Notion falla, usa esa caché como
respaldo, informa su fecha y advierte que podrían faltar cambios posteriores. Una
lectura fallida o incompleta no debe actualizar la caché ni su fecha.

## Configuración

1. Conecta el MCP de Notion al entorno de Codex que hará la búsqueda y autoriza el
   acceso a la tabla `AI Radar Sources`. La conexión de una aplicación y la de una
   CLI pueden tener sesiones distintas.
2. La tabla necesita las propiedades `Source`, `URL`, `Active`, `Agent Type`,
   `Priority` y `Status`, con los tipos y opciones descritos en la skill.
3. Solicita una búsqueda con `$ai-radar-news-signals`. Con Notion disponible, la
   skill consulta las fuentes y regenera la caché. Comprueba su fecha `generatedAt`
   y que contenga las fuentes activas esperadas. No hay un comando independiente de
   regeneración en el repositorio.

`config/sources.example.json` muestra el formato sin identificadores de un espacio
de trabajo ni fuentes reales. Es una **plantilla**, no una caché de Notion: contiene
una fecha antigua, grupos vacíos y un ID de ejemplo. No la uses como si fuera un
catálogo actualizado. `config/sources.json` está en `.gitignore` porque contiene
datos de la conexión local y puede quedar desactualizado; no se deben incluir
credenciales ni tokens en ninguno de estos archivos.

## Instalación global opcional en WSL

La instalación global permite usar la skill fuera del repositorio. Desde la raíz del
proyecto en Ubuntu WSL, copia la carpeta versionada a la ubicación de skills de tu
usuario:

```bash
mkdir -p ~/.codex/skills/ai-radar-news-signals
cp -R .codex/skills/ai-radar-news-signals/. ~/.codex/skills/ai-radar-news-signals/
```

La copia sobrescribe archivos con el mismo nombre en la instalación global. Revisa
primero cualquier cambio local que quieras conservar y reinicia la sesión para que
Codex descubra la actualización. Para sincronizar una modificación, vuelve a ejecutar
la copia desde el repositorio. Esta skill menciona otras skills de análisis y de
persistencia; deben estar disponibles por separado para usar esos flujos completos.
