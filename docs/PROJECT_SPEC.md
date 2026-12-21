# Especificación Técnica y Funcional — Cuaderno Alcores

> **Versión:** 2.2
> **Estado del documento:** Diseño cerrado — decisiones `DP-01` a `DP-19` confirmadas y listas como referencia para implementación.
> **Alcance de esta fase:** Documentación técnica y funcional únicamente. No se ha modificado ningún archivo de código fuente ni se han instalado o desinstalado dependencias.

---

## 1. Descripción general

**Cuaderno Alcores** es una aplicación web *local-first* (SPA 100 % en cliente) diseñada para docentes de Formación Profesional (FP) que permite gestionar grupos de alumnos y tareas evaluables, configurar instrumentos de evaluación (listas de cotejo o rúbricas), corregir individualmente a cada alumno con soporte de múltiples intentos, conservar el historial exacto en el navegador y exportar informes en PDF, sin servidor ni base de datos remota.

### 1.1 Diagnóstico del proyecto Angular existente

Del análisis del repositorio actual se desprenden los siguientes aspectos técnicos a alinear al comenzar la implementación:

| Aspecto | Estado actual del repositorio | Acción prevista al implementar |
| --- | --- | --- |
| Framework | Angular `^22.3.0` (`@angular/build: ^22.3.2`, `@angular/cli: ^22.3.2`) | Mantener arquitectura *standalone* nativa (`bootstrapApplication`, sin `NgModule`), Signals y rutas *lazy*. Sin `zone.js` en `dependencies`. |
| Lenguaje | TypeScript `~6.0.2` (`target: ES2022`, `module: preserve`) | Activar y verificar explícitamente `"strict": true` en `tsconfig.json` (`DP-15`). Mantener `noImplicitOverride`, `noPropertyAccessFromIndexSignature`, `noImplicitReturns`, `noFallthroughCasesInSwitch` e `isolatedModules`. |
| Estilos | CSS convencional (`src/styles.css`, `src/app/app.css`) | Mantener CSS plano sin SCSS (`DP-15`). |
| **SSR / Servidor** | Configurado actualmente (`@angular/ssr`, `@angular/platform-server`, `express`, `outputMode: "server"`, `src/main.server.ts`, `src/server.ts`, `src/app/app.config.server.ts`, `src/app/app.routes.server.ts`, `provideClientHydration()`) | **Eliminar SSR y pasar a SPA convencional (`DP-01`).** Retirar archivos de servidor, hidratación y dependencias asociadas. |
| Pruebas | `@angular/build:unit-test` con `vitest ^5.0.0` y `jsdom ^31.0.0` | Mantener Vitest (`DP-15`) para pruebas de lógica pura y servicios. |
| Formato de código | `.prettierrc` (`printWidth: 100`, `singleQuote: true`, parser `angular` para HTML) y `.editorconfig` (2 espacios, UTF-8) | Respetar estas convenciones en todo el desarrollo. |
| Presupuestos de bundle | Inicial: `500 kB` aviso / `1 MB` error; estilos de componente: `4 kB` aviso / `8 kB` error (`angular.json`) | Aplicar carga diferida (`import()`) a SheetJS (`xlsx`) y a `jsPDF` + `jsPDF-AutoTable` (`DP-15`). |
| Plantilla base | `src/index.html` tiene `<html lang="en">` y `<title>CuadernoAlcores</title>`; `src/app/app.routes.ts` está vacío; `src/app/app.ts` sigue convención Angular 22 sin sufijo `.component` | Cambiar a `lang="es"` y título `Cuaderno Alcores` al iniciar el desarrollo. |
| Estado Git | `angular.json` presenta una modificación local previa (campo `cli.analytics`) | Respetada sin cambios en esta fase. |
| Dependencias de terceros | Ninguna instalada para Excel/CSV ni PDF | Listadas en la sección 14 para instalarse en futuras fases. |

---

## 2. Requisitos funcionales

### 2.1 Gestión de grupos y alumnos
- **RF-01:** Permitir crear, consultar, editar y eliminar grupos de alumnos (`DP-13`), incluyendo su **curso académico** (p. ej. `2026-2027`, `DP-02`). La eliminación queda bloqueada si existen correcciones asociadas directa o indirectamente al grupo (`DP-16`).
- **RF-02:** Permitir crear, consultar, editar y eliminar alumnos manualmente (`DP-13`), asociados a un grupo concreto. La eliminación queda bloqueada si existen correcciones asociadas (`DP-16`).
- **RF-03:** Importar alumnos de un grupo desde archivos **Excel (`.xlsx`)** y **CSV (`.csv`)** (`DP-06`):
  - Campos obligatorios: `Nombre` y `Apellidos`.
  - Campo opcional: `DNI/NIE`.
- **RF-04:** Asignar a cada alumno un **identificador interno único**; detectar posibles duplicados por `nombre + apellidos` dentro del grupo mostrando avisos claros, **sin fusionar nunca automáticamente**, para que el usuario resuelva las coincidencias manualmente (`DP-05`).
- **RF-05:** Mostrar vista previa y validaciones antes de guardar una importación, advirtiendo errores y duplicados, permitiendo cancelar sin persistir cambios y ofreciendo una **plantilla Excel (`.xlsx`) descargable** (`DP-06`).
- **RF-06:** Persistir grupos y alumnos localmente en `IndexedDB`.

### 2.2 Gestión de tareas evaluables y criterios
- **RF-07:** Permitir crear, consultar, editar y eliminar tareas evaluables y sus criterios de forma manual (`DP-13`). La eliminación de una tarea queda bloqueada si existen correcciones asociadas (`DP-16`).
- **RF-07b (Protección frente a eliminaciones, `DP-16`):** Antes de eliminar cualquier grupo, alumno o tarea, comprobar si existen correcciones vinculadas en `IndexedDB`:
  - **En grupos:** comprobar correcciones asociadas **directamente** (`groupId`) o **indirectamente** a través de cualquiera de sus alumnos (`studentId`) o tareas (`taskId`). Si existen correcciones, **bloquear la eliminación**, mostrar el motivo y la cantidad de correcciones dependientes (deduplicadas por `id`) y permitir acceder al historial filtrado cuando sea posible. Si no existen correcciones asociadas, previa confirmación explícita, **eliminar en una única transacción atómica de `IndexedDB` el grupo junto con sus alumnos y tareas asociados** para evitar registros huérfanos.
  - **En alumnos y tareas individuales:** si existen correcciones vinculadas, **bloquear la operación** y mostrar un mensaje indicando que no puede eliminarse y **cuántas correcciones dependen** del elemento, identificándolas o enlazándolas al historial filtrado cuando sea posible. Si no existen correcciones asociadas, permitir la eliminación previa confirmación explícita.
  - Nunca se eliminarán correcciones en cascada ni de forma automática.
- **RF-08:** Asociar cada tarea a un **grupo** concreto y registrar el **módulo** formativo al que pertenece (`DP-02`).
- **RF-09:** Elegir el tipo de instrumento de evaluación de la tarea: **lista de cotejo** o **rúbrica**.
- **RF-10:** Importar criterios específicos desde archivos **Excel (`.xlsx`)** y **CSV (`.csv`)** (`DP-06`):
  - Campo obligatorio: `Descripción`.
  - Campo opcional: `Observaciones` / instrucciones adicionales.
  - Con vista previa, validación, advertencia de errores/duplicados, cancelación y **plantilla Excel (`.xlsx`) descargable**.
- **RF-11:** Guardar tareas y criterios en `IndexedDB` para reutilizarlos en futuras correcciones. Las ediciones posteriores **no deben alterar** las correcciones históricas ya creadas (`DP-04`, `DP-13`).

### 2.3 Listas de cotejo
- **RF-12:** Evaluar cada criterio de forma binaria: `Sí` (`10` puntos) / `No` (`0` puntos), además del estado inicial `Pendiente` (sin valorar).
- **RF-13:** Calcular la nota sobre 10 en tiempo real según la regla unificada de la sección 9.

### 2.4 Rúbricas
- **RF-14:** Disponer inicialmente de cuatro niveles predeterminados:
  - `0`: Mal o sin realizar.
  - `3,3`: Realizado con errores.
  - `6,6`: Correcto, pero mejorable.
  - `10`: Perfecto.
- **RF-15:** Permitir personalizar las etiquetas y puntuaciones de los niveles de rúbrica desde **Ajustes** (`DP-08`).
- **RF-16:** Permitir seleccionar un nivel por criterio (o dejarlo en estado `Pendiente`) y calcular la nota sobre 10 en tiempo real según la sección 9.
- **RF-17:** Conservar en cada corrección la instantánea de los niveles de rúbrica utilizados en ese momento (`DP-04`, `DP-08`).

### 2.5 Interfaz de corrección e intentos
- **RF-18:** Selector de grupo y selector de tarea evaluable (filtrado por grupo). El **curso académico** se hereda automáticamente del grupo y el **módulo** se hereda automáticamente de la tarea (`DP-02`).
- **RF-19:** Selector de alumno mediante desplegable filtrado por grupo, con posibilidad de seleccionar manualmente cualquier alumno en cualquier momento (`DP-10`).
- **RF-20:** Campo editable de fecha para cada intento de corrección.
- **RF-21:** Al seleccionar un alumno y una tarea, **nunca crear automáticamente un registro de corrección** (`DP-03`, `DP-17`):
  - **Si el alumno no tiene correcciones previas para esa tarea:** mostrar un estado vacío indicando que todavía no existe ninguna corrección y ofrecer una acción explícita denominada **«Iniciar corrección»**. Solo al pulsarla se crea el primer borrador (`attemptNumber = 1`) con los *snapshots* correspondientes (`DP-04`, `DP-08`).
  - **Si el alumno ya tiene correcciones previas para esa tarea:** recuperar y mostrar por defecto el intento más reciente (`attemptNumber` mayor), permitir consultar cualquier intento anterior y ofrecer una acción explícita denominada **«Nuevo intento»**. Solo al pulsarla se crea un nuevo borrador (`attemptNumber` correlativo), sin sobrescribir ni alterar nunca intentos anteriores.
- **RF-22:** Renderizar dinámicamente el formulario de evaluación según el instrumento de la tarea (`lista de cotejo` o `rúbrica`), usando la instantánea del intento cuando ya exista (`DP-04`).
- **RF-23:** Calcular y mostrar en tiempo real la **nota provisional** derivada únicamente de las valoraciones almacenadas (sin contar pendientes como `0` y sin persistir `finalScore`, `DP-07`, `DP-19`, sección 9), o `—` cuando no haya criterios evaluables o valorados.
- **RF-24:** Permitir **autoguardar y retomar** correcciones incompletas (estado `draft`) mediante **autoguardado en `IndexedDB` con *debounce*** sobre valoraciones y observaciones (`DP-07`, `DP-18`), cumpliendo:
  - Mostrar visualmente el estado del guardado: **cambios pendientes**, **guardando**, **guardado correctamente** o **error de guardado** (nunca indicar guardado correcto ante un fallo).
  - Asegurar que los cambios pendientes se guarden (*flush*) antes de cambiar de alumno, intento o pantalla.
  - El autoguardado no finaliza la corrección: **impedir finalizar** (estado `completed`) mientras queden criterios pendientes.
- **RF-25:** Permitir editar y actualizar correcciones guardadas respetando su historial e instantáneas (`DP-13`).
- **RF-26:** Disponer de área de texto para observaciones del docente en cada intento.
- **RF-27:** Botón **Reiniciar corrección**: tras confirmación, pone todas las valoraciones a `Pendiente` y borra las observaciones; conserva alumno, grupo, tarea, fecha y demás datos identificativos; no elimina la corrección ni afecta a otros intentos (`DP-09`).
- **RF-28:** Botón **Finalizar y pasar al siguiente alumno**: valida que no existan criterios pendientes, asegura el guardado inmediato del intento como finalizado (`completed`) y avanza al siguiente alumno **pendiente** del grupo para esa tarea; si no quedan alumnos pendientes, muestra un aviso; nunca crea automáticamente nuevos intentos para alumnos ya corregidos (`DP-10`, `DP-17`).
- **RF-29:** Conservar el historial completo de correcciones e intentos para poder consultarlo, filtrarlo, retomarlo o exportarlo.

### 2.6 Exportación PDF
- **RF-30:** Generar un **PDF individual por alumno y por intento** (`DP-12`), permitiendo exportar tanto **correcciones finalizadas (`completed`)** como **borradores (`draft`)**, con diseño limpio, cabecera de la aplicación (`Cuaderno Alcores`), tabla de criterios y los siguientes datos:
  - Nombre y apellidos del alumno (y DNI/NIE si está informado).
  - Grupo y curso académico (heredados).
  - Tarea y módulo (heredados).
  - Fecha e identificador/número de intento.
  - Todos los criterios y sus valoraciones (`Sí`/`No` o nivel y puntuación de rúbrica; los sin valorar en borrador marcados como **«Pendiente»**).
  - Nota sobre 10 (2 decimales): definitiva si está finalizada, o **nota provisional** con los criterios valorados si es borrador (sin mostrar nota numérica si todavía no hay valoraciones, indicando que no hay valoraciones todavía).
  - Observaciones existentes.
  - Cuando se exporte un borrador, mostrar claramente el texto **«BORRADOR — EVALUACIÓN INCOMPLETA»**. La exportación de un borrador es de solo lectura: **no finaliza la corrección, no modifica su estado, no impide seguir editándola y no altera `IndexedDB`**.

### 2.7 Ajustes, copias de seguridad y privacidad
- **RF-31:** Exportar todos los datos de la aplicación a un archivo **JSON versionado** que incluya grupos, alumnos, tareas, criterios, correcciones, intentos/historial y configuración de rúbrica (`DP-11`).
- **RF-32:** Importar una copia de seguridad `.json` validada para **sustituir** los datos actuales tras confirmación explícita del usuario (sin combinación/fusión de copias en v1, `DP-11`).
- **RF-33:** Mostrar advertencias claras de que los datos se almacenan únicamente en el navegador, pueden perderse al borrar los datos de navegación y se recomienda realizar copias de seguridad periódicas (`DP-14`).
- **RF-34:** Ofrecer una opción para **borrar todos los datos locales** de la aplicación con **doble confirmación** (`DP-14`).

---

## 3. Requisitos no funcionales

- **RNF-01 (Arquitectura SPA):** Angular 22 con arquitectura *standalone* y Angular Router, sin `NgModule`, sin SSR, sin Express y sin backend (`DP-01`, `DP-15`).
- **RNF-02 (Tipado estricto):** TypeScript con `"strict": true` activado, evitando `any` en modelos, persistencia y servicios de dominio (`DP-15`).
- **RNF-03 (Estilos):** CSS convencional (`.css`), sin SCSS ni otros preprocesadores (`DP-15`). Uso de variables CSS (`custom properties`) en `src/styles.css` para respetar los presupuestos de `4 kB` / `8 kB` por componente.
- **RNF-04 (Privacidad local):** Persistencia exclusiva en `IndexedDB`; ninguna llamada HTTP ni envío de datos de alumnado a servicios externos (`DP-14`).
- **RNF-05 (Reactividad y simplicidad):** Angular Signals para gestión de estado reactivo; arquitectura modular sencilla y proporcionada al tamaño del proyecto, sin librerías de estado complejas como NgRx (`DP-15`).
- **RNF-06 (Compatibilidad):** Navegadores modernos de escritorio y tablet con soporte ES2022, `crypto.randomUUID()` e `IndexedDB` (Chrome, Edge, Firefox y Safari actuales).
- **RNF-07 (Rendimiento y bundle):** Cálculo derivado de notas en tiempo real sin retardos perceptibles. Escrituras en `IndexedDB` durante la edición protegidas mediante *debounce* (`DP-18`). Carga diferida (`import()`) de SheetJS (`xlsx`) y de `jsPDF` + `jsPDF-AutoTable` para mantener el bundle inicial por debajo del presupuesto de `500 kB` / `1 MB` (`DP-15`).
- **RNF-08 (Usabilidad y accesibilidad):** Etiquetas `<label>` asociadas a todos los controles, soporte de navegación por teclado, contraste adecuado, idioma `es`, formato numérico español (coma decimal en presentación), indicador visible del estado de autoguardado (`DP-18`) y confirmaciones explícitas para acciones destructivas.
- **RNF-09 (Verificabilidad):** Pruebas unitarias con Vitest para cálculo derivado de notas (incluyendo parciales, equiponderación, precisión y ausencia de `finalScore` persistido), instantáneas, detección de duplicados, protección frente a eliminaciones —incluida la eliminación atómica de grupo sin correcciones y el bloqueo por correcciones directas o indirectas (`DP-16`)—, creación explícita de intentos con «Iniciar corrección» / «Nuevo intento» (`DP-17`), autoguardado con *debounce*/*flush*/errores (`DP-18`), exportación PDF de finalizadas y borradores (`DP-12`), validadores de importación/CSV y serialización/restauración de backups (`DP-15`).

---

## 4. Arquitectura propuesta

La arquitectura mantiene una separación clara en cuatro responsabilidades, evitando patrones innecesariamente complejos:

1. **Modelos (`models/`):** Interfaces, tipos y constantes puras de dominio (sin dependencias de Angular ni librerías externas).
2. **Persistencia (`core/persistence/`):** Acceso encapsulado a `IndexedDB` (`DatabaseService`), incluyendo operaciones atómicas multitabla (eliminación de grupo con sus alumnos y tareas cuando no hay correcciones, `DP-16`), exportación/restauración de copias JSON (`BackupService`) y borrado total de datos. Ningún componente accede directamente a `IndexedDB`.
3. **Lógica de negocio (`core/services/` y `features/*/services/`):** Servicios con Angular Signals para gestión de estado, cálculo derivado puro de notas (`ScoringService`, sin persistir `finalScore`), autoguardado con *debounce* y *flush* (`CorrectionsService`), comprobación de dependencias antes de eliminar (`DP-16`), generación de instantáneas (`snapshot`), detección de duplicados, importación/plantillas Excel-CSV y generación de PDF (ambos con carga diferida).
4. **Interfaz de usuario (`features/*` y `shared/`):** Componentes *standalone* con CSS convencional enfocados en presentación e interacción.

### Diagrama de capas

```mermaid
flowchart TD
    UI["Interfaz (features pages y shared components)"]
    Logic["Lógica de negocio (servicios con Signals y funciones puras)"]
    IO["Adaptadores E/S con carga diferida (xlsx y jsPDF/AutoTable)"]
    Persist["Persistencia (DatabaseService y BackupService)"]
    DB["IndexedDB local (cuaderno-alcores-db)"]
    Models["Modelos de datos (models/)"]

    UI --> Logic
    UI --> IO
    Logic --> Persist
    IO --> Persist
    Persist --> DB
    UI -. usa tipos .-> Models
    Logic -. usa tipos .-> Models
    IO -. usa tipos .-> Models
    Persist -. usa tipos .-> Models
```

**Principios de diseño:**
- SPA 100 % cliente con rutas *lazy* (`loadComponent`).
- Sin capas superfluas (sin CQRS, *reducers* ni repositorios intermedios abstractos).
- Toda entidad histórica expuesta en una corrección o PDF se lee desde las **instantáneas** embebidas en `Correction`, garantizando inmutabilidad histórica frente a cambios posteriores en grupos, alumnos, tareas o niveles de rúbrica.

---

## 5. Estructura de carpetas

Respeta la convención Angular 22 existente en el repositorio (`nombre.ts`, `nombre.html`, `nombre.css`, `nombre.spec.ts`):

```text
src/
├── index.html                           # lang="es", title="Cuaderno Alcores"
├── main.ts                              # bootstrapApplication (SPA pura)
├── styles.css                           # Reset ligero, variables CSS y estilos globales
└── app/
    ├── app.ts                           # Shell principal (navegación, aviso local-only, router-outlet)
    ├── app.html
    ├── app.css
    ├── app.config.ts                    # Providers raíz (Router, sin provideClientHydration)
    ├── app.routes.ts                    # Rutas lazy de la SPA
    │
    ├── models/                          # Contratos e interfaces puras
    │   ├── group.model.ts
    │   ├── student.model.ts
    │   ├── task.model.ts                # EvaluableTask, Criterion, EvaluationType
    │   ├── correction.model.ts          # Correction, CriterionEvaluation y snapshots
    │   ├── settings.model.ts            # AppSettings, RubricLevel, DEFAULT_RUBRIC_LEVELS
    │   ├── backup.model.ts              # BackupPayload versionado
    │   └── index.ts
    │
    ├── core/                            # Infraestructura y lógica transversal
    │   ├── persistence/
    │   │   ├── database.service.ts      # Apertura IndexedDB, esquema v1, CRUD y wipe total
    │   │   └── backup.service.ts        # Exportar/importar JSON (sustitución transaccional)
    │   ├── services/
    │   │   ├── scoring.service.ts       # Cálculo puro en tiempo real (parcial y definitivo)
    │   │   ├── correction-snapshot.service.ts # Construcción de instantáneas históricas
    │   │   ├── excel-import.service.ts  # Importación xlsx/csv + plantillas descargables (import diferido)
    │   │   ├── pdf-export.service.ts    # PDF individual por intento (import diferido jsPDF)
    │   │   ├── settings.service.ts      # Estado reactivo de niveles de rúbrica
    │   │   └── notification.service.ts  # Avisos de éxito, advertencia y error
    │   └── utils/
    │       ├── date.utils.ts
    │       ├── id.utils.ts              # crypto.randomUUID()
    │       ├── normalize.utils.ts       # Normalización para detección de duplicados
    │       └── number.utils.ts          # Formato decimal español (2 decimales)
    │
    ├── shared/                          # Componentes y pipes reutilizables
    │   ├── components/
    │   │   ├── confirm-dialog/          # Confirmaciones simples y de doble paso (borrado total)
    │   │   ├── file-dropzone/           # Selector de archivos .xlsx / .csv / .json
    │   │   ├── empty-state/             # Estado vacío reutilizable
    │   │   ├── privacy-notice/          # Aviso discreto de almacenamiento local y copias
    │   │   ├── save-status/             # Indicador de autoguardado (pendiente/guardando/guardado/error)
    │   │   └── score-badge/             # Insignia de nota derivada (definitiva vs. provisional)
    │   └── pipes/
    │       └── score-format.pipe.ts     # 2 decimales con coma española (ej. 6,60) o '—'
    │
    └── features/                        # Módulos funcionales (lazy-loaded)
        ├── groups/                      # CRUD de grupos (con curso académico)
        │   ├── groups-page/
        │   ├── group-form-dialog/
        │   └── groups.service.ts
        ├── students/                    # CRUD de alumnos, importación xlsx/csv y duplicados
        │   ├── students-page/
        │   ├── student-form-dialog/
        │   ├── student-import-panel/
        │   └── students.service.ts
        ├── tasks/                       # CRUD de tareas/criterios e importación xlsx/csv
        │   ├── tasks-page/
        │   ├── task-form-dialog/
        │   ├── task-import-panel/
        │   └── tasks.service.ts
        ├── corrections/                 # Flujo de corrección, intentos e historial
        │   ├── correction-page/         # Selector grupo/tarea/alumno/intento/fecha + acciones
        │   ├── checklist-form/          # Formulario dinámico para lista de cotejo
        │   ├── rubric-form/             # Formulario dinámico para rúbrica (desde snapshot)
        │   ├── correction-history-page/ # Filtros, historial de intentos y exportación PDF
        │   └── corrections.service.ts
        └── settings/                    # Ajustes de rúbrica, backups JSON y borrado total
            ├── settings-page/
            ├── rubric-settings-panel/
            └── backup-panel/
```

**Archivos del repositorio actual a eliminar en la fase de implementación (`DP-01`):**
- `src/main.server.ts`
- `src/server.ts`
- `src/app/app.config.server.ts`
- `src/app/app.routes.server.ts`

---

## 6. Modelos de datos propuestos y relaciones

### 6.1 Diagrama entidad-relación

```mermaid
erDiagram
    GROUP ||--o{ STUDENT : "contiene"
    GROUP ||--o{ TASK : "tiene asignadas"
    TASK ||--|{ CRITERION : "define (embebido)"
    STUDENT ||--o{ CORRECTION : "acumula intentos"
    TASK ||--o{ CORRECTION : "se evalúa en"
    CORRECTION ||--|{ CRITERION_EVALUATION : "contiene snapshot"
    APP_SETTINGS {
        string id PK "default"
        json rubricLevels "niveles actuales"
        string updatedAt
    }

    GROUP {
        string id PK "UUID interno"
        string name
        string academicYear "ej. 2026-2027"
        string createdAt
        string updatedAt
    }

    STUDENT {
        string id PK "UUID interno"
        string groupId FK
        string firstName "obligatorio"
        string lastName "obligatorio"
        string dniNie "opcional"
        number listOrder
        string createdAt
        string updatedAt
    }

    TASK {
        string id PK "UUID interno"
        string groupId FK
        string module "módulo FP"
        string title
        string description "opcional"
        string evaluationType "checklist | rubric"
        string createdAt
        string updatedAt
    }

    CRITERION {
        string id PK "UUID interno"
        string description "obligatoria"
        string notes "opcional"
        number order
    }

    CORRECTION {
        string id PK "UUID intento"
        string groupId FK
        string taskId FK
        string studentId FK
        number attemptNumber "1, 2, 3..."
        string date "YYYY-MM-DD"
        string status "draft | completed"
        string observations
        json studentSnapshot
        json groupSnapshot
        json taskSnapshot
        json rubricLevelsSnapshot "si rubric"
        string createdAt
        string updatedAt
    }

    CRITERION_EVALUATION {
        string criterionId "id original"
        number order
        string descriptionSnapshot
        string notesSnapshot "opcional"
        boolean checklistValue "true | false | null"
        number rubricScore "number | null"
        string rubricLabelSnapshot "opcional"
    }
```

### 6.2 Definiciones TypeScript de referencia

```ts
export type EvaluationType = 'checklist' | 'rubric';

export interface RubricLevel {
  score: number;       // Iniciales: 0 | 3.3 | 6.6 | 10 (editables en Ajustes)
  label: string;       // Iniciales: "Mal o sin realizar", etc.
  description?: string;
}

export const DEFAULT_RUBRIC_LEVELS: readonly RubricLevel[] = [
  { score: 0, label: 'Mal o sin realizar' },
  { score: 3.3, label: 'Realizado con errores' },
  { score: 6.6, label: 'Correcto, pero mejorable' },
  { score: 10, label: 'Perfecto' },
];

export interface AppSettings {
  id: 'default';
  rubricLevels: RubricLevel[];
  updatedAt: string;
}

export interface Group {
  id: string;           // UUID interno
  name: string;
  academicYear: string; // Curso académico (ej. "2026-2027") — DP-02
  createdAt: string;
  updatedAt: string;
}

export interface Student {
  id: string;           // UUID interno único — DP-05
  groupId: string;
  firstName: string;    // Obligatorio — DP-06
  lastName: string;     // Obligatorio — DP-06
  dniNie?: string;      // Opcional — DP-05, DP-06
  listOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Criterion {
  id: string;           // UUID interno estable
  description: string;  // Obligatoria — DP-06
  notes?: string;       // Observaciones o instrucciones adicionales — DP-06
  order: number;
}

export interface EvaluableTask {
  id: string;           // UUID interno
  groupId: string;      // Asociada a un grupo concreto
  module: string;       // Módulo de FP — DP-02
  title: string;
  description?: string;
  evaluationType: EvaluationType;
  criteria: Criterion[];
  createdAt: string;
  updatedAt: string;
}

export type CorrectionStatus = 'draft' | 'completed';

export interface StudentSnapshot {
  firstName: string;
  lastName: string;
  dniNie?: string;
}

export interface GroupSnapshot {
  name: string;
  academicYear: string;
}

export interface TaskSnapshot {
  title: string;
  module: string;
  description?: string;
  evaluationType: EvaluationType;
}

export interface CriterionEvaluation {
  criterionId: string;          // Referencia al criterio original en el momento de crear el intento
  order: number;
  descriptionSnapshot: string;  // Instantánea exacta de la descripción — DP-04
  notesSnapshot?: string;       // Instantánea de observaciones/instrucciones — DP-04
  checklistValue: boolean | null; // null = pendiente (DP-07)
  rubricScore: number | null;     // null = pendiente (DP-07)
  rubricLabelSnapshot?: string;   // Etiqueta del nivel elegido en ese momento — DP-08
}

export interface Correction {
  id: string;                   // UUID interno único del intento
  groupId: string;              // Referencia para filtros/consultas
  taskId: string;               // Referencia para filtros/consultas
  studentId: string;            // Referencia para filtros/consultas
  attemptNumber: number;        // 1, 2, 3... secuencial por (taskId, studentId) — DP-03
  date: string;                 // YYYY-MM-DD
  status: CorrectionStatus;     // 'draft' = incompleta/en curso, 'completed' = finalizada
  evaluations: CriterionEvaluation[];
  // Nota: NO se persiste `finalScore` (DP-19). La nota se deriva siempre de `evaluations`
  // mediante ScoringService para evitar desincronizaciones.
  observations: string;
  // Instantáneas obligatorias para reconstrucción histórica exacta e independiente (DP-02, DP-04, DP-08, DP-12)
  studentSnapshot: StudentSnapshot;
  groupSnapshot: GroupSnapshot;
  taskSnapshot: TaskSnapshot;
  rubricLevelsSnapshot?: RubricLevel[]; // Solo cuando taskSnapshot.evaluationType === 'rubric'
  createdAt: string;
  updatedAt: string;
}

export interface BackupPayload {
  schemaVersion: number;
  exportedAt: string;
  app: 'cuaderno-alcores';
  data: {
    groups: Group[];
    students: Student[];
    tasks: EvaluableTask[];
    corrections: Correction[];
    settings: AppSettings;      // Incluye niveles personalizados de rúbrica
  };
}
```

### 6.3 Reconstrucción exacta de correcciones históricas
Con las instantáneas embebidas en `Correction`:
- Editar o renombrar un **grupo** o cambiar su `academicYear` no altera `groupSnapshot` en intentos existentes.
- Editar un **alumno** (nombre, apellidos, DNI/NIE) no altera `studentSnapshot` en intentos existentes.
- Editar una **tarea** (título, módulo, descripción, instrumento o criterios) no altera `taskSnapshot` ni `evaluations` en intentos existentes.
- Modificar las etiquetas o puntuaciones de la **rúbrica** en Ajustes no altera `rubricLevelsSnapshot` ni `rubricLabelSnapshot` en intentos existentes.
- Cualquier **PDF** regenerado desde el historial produce exactamente el mismo contenido y la misma calificación (derivada por `ScoringService` a partir de `evaluations`, `rubricLevelsSnapshot` y `taskSnapshot.evaluationType`) con los que fue corregido ese intento.

### 6.4 Identificadores internos, relaciones e integridad
- **Generación de IDs:** todas las entidades (`Group`, `Student`, `EvaluableTask`, `Criterion`, `Correction`) reciben un UUID interno mediante `crypto.randomUUID()`, evitando depender de datos mutables como DNI/NIE o nombres.
- **Relación `Student` – `Group`:** cardinalidad `1:N` mediante `Student.groupId`. Un mismo alumno en dos grupos distintos se gestiona como registros independientes con su propio `id` interno.
- **Relación `Student` / `Task` – `Correction` (intentos):** cardinalidad `1:N` en ambos lados. Cada par `(taskId, studentId)` puede tener `0..N` intentos numerados secuencialmente (`attemptNumber = maxExistente + 1`). Seleccionar un alumno y una tarea **nunca crea automáticamente** un registro (`DP-17`): si no hay intentos se muestra estado vacío con **«Iniciar corrección»** (crea el intento `1`); si ya existen, se recupera por defecto el intento con `attemptNumber` más alto y solo la acción explícita **«Nuevo intento»** crea un registro nuevo, sin sobrescribir nunca intentos anteriores.
- **Fuente única de verdad para la nota (`DP-19`):** `Correction` no almacena `finalScore` como campo persistido. Tanto en pantalla como en el historial o en el PDF, la calificación se calcula al vuelo desde `evaluations`, garantizando consistencia absoluta incluso tras ediciones o restauraciones de backup.
- **Duplicados de alumnos (`DP-05`):** se comparan dentro del mismo `groupId` normalizando `firstName` y `lastName` (recorte de espacios, minúsculas, colapso de espacios dobles; opcionalmente ignorando diacríticos). Solo genera advertencias para resolución manual del usuario.
- **Protección frente a eliminaciones (`DP-16`):** no se implementa borrado en cascada ni eliminación automática de correcciones.
  - **Alumnos y tareas individuales:** antes de eliminar un `Student` o `EvaluableTask`, se consultan los índices `studentId` o `taskId` de `corrections`; si el recuento es mayor que `0`, se bloquea la eliminación, se indica cuántas correcciones dependen de ese elemento y se identifican/enlazan para consulta; solo si es `0` se permite eliminar previa confirmación.
  - **Grupos:** antes de eliminar un `Group`, se verifica que no tenga ninguna corrección vinculada **ni directamente** (`groupId`) **ni indirectamente** a través de sus `students` (`studentId`) o `tasks` (`taskId`), deduplicando por `correction.id` para informar un recuento exacto. Si existen correcciones, se bloquea y se facilita el acceso al historial. Si no existen, previa confirmación explícita, se eliminan el grupo, sus alumnos y sus tareas en una **única transacción atómica de `IndexedDB`** (ver sección 7.6), evitando registros huérfanos.

---

## 7. Estrategia de persistencia

### 7.1 Motor: IndexedDB
- **Base de datos:** `cuaderno-alcores-db`.
- **Versión inicial:** `schemaVersion = 1` con lógica `onupgradeneeded` preparada para futuras migraciones incrementales.
- **Implementación:** wrapper fino promisificado sobre la API nativa de `IndexedDB` (cero dependencias adicionales; ver nota en sección 12.2). Al ser una SPA pura (`DP-01`), no se requieren guardas de SSR.

### 7.2 Almacenes de objetos (*object stores*) e índices

| Object Store | `keyPath` | Índices | Propósito |
| --- | --- | --- | --- |
| `groups` | `id` | `academicYear`, `name` | Listado y filtrado por curso académico o nombre. |
| `students` | `id` | `groupId`, `[groupId+listOrder]` | Carga ordenada de alumnos de un grupo. |
| `tasks` | `id` | `groupId`, `module`, `evaluationType` | Selector de tareas por grupo y filtros de historial. |
| `corrections` | `id` | `studentId`, `taskId`, `groupId`, `[taskId+studentId]`, `[taskId+studentId+attemptNumber]` *(único)*, `status`, `date` | Recuperar intentos de un alumno en una tarea (ordenados por `attemptNumber`), impedir colisiones de `attemptNumber`, detectar alumnos pendientes, bloquear eliminaciones con correcciones asociadas (`DP-16`) y filtrar historial. |
| `settings` | `id` | *(ninguno; clave fija `'default'`)* | Persistir los niveles personalizables de rúbrica (`AppSettings`). |

### 7.3 Soporte de borradores (`draft`) y autoguardado (`DP-18`, `DP-19`)
El esquema de `IndexedDB` y el tipo `Correction` están diseñados para persistir borradores autoguardados sin fricción ni datos redundantes:
- `status: 'draft'` permite persistir un intento en cualquier momento aunque queden criterios en `null`.
- `checklistValue` y `rubricScore` admiten explícitamente `null` (estado `Pendiente`).
- No existe campo `finalScore` persistido en el *object store* `corrections` (`DP-19`): la nota se calcula en memoria desde `evaluations`.
- Al editar valoraciones u observaciones, `CorrectionsService` programa un autoguardado con un pequeño *debounce* (p. ej. `400–600 ms`) y actualiza un Signal de estado: `pending` (*cambios pendientes*) → `saving` (*guardando*) → `saved` (*guardado correctamente*) o `error` (*error al guardar*, informando al usuario y nunca simulando éxito).
- Antes de cambiar de alumno, de intento o abandonar la ruta (`canDeactivate` guard), se ejecuta un *flush* inmediato de los cambios pendientes; si la escritura falla, se informa del error y se impide perder datos silenciosamente.
- Al pasar a `status: 'completed'`, `CorrectionsService` valida que no quede ningún criterio en `null` (y que exista al menos 1 criterio evaluable) y persiste inmediatamente.

### 7.4 Copias de seguridad JSON (`DP-11`)
- **Exportación:** lectura consistente de los 5 *object stores* (`groups`, `students`, `tasks`, `corrections`, `settings`) en una única transacción `readonly`; generación de `BackupPayload` con `schemaVersion`, `exportedAt` y `app: 'cuaderno-alcores'` (sin campo `finalScore` en las correcciones, `DP-19`); descarga como `cuaderno-alcores-backup-YYYY-MM-DD.json`.
- **Importación (solo sustitución completa en v1):**
  1. Parsear y validar estructura (`app`, `schemaVersion` compatible, tipos y claves mínimas de cada colección).
  2. Mostrar resumen previo al usuario (recuento de grupos, alumnos, tareas, correcciones/intentos y si incluye ajustes personalizados de rúbrica).
  3. Solicitar **confirmación explícita** advirtiendo que **todos los datos actuales serán reemplazados** (y ofreciendo descargar antes una copia de seguridad).
  4. Ejecutar `clear()` + `put()` de todos los *object stores* dentro de una **única transacción `readwrite`**: si ocurre cualquier error, la transacción se revierte por completo (*rollback* atómico).

### 7.5 Privacidad, durabilidad y borrado total (`DP-14`)
- Mostrar un aviso visible (discreto y no intrusivo) recordando que los datos viven solo en este navegador, pueden perderse al limpiar datos de navegación y conviene exportar copias `.json` periódicas.
- Solicitar opcionalmente `navigator.storage?.persist?.()` cuando el navegador lo soporte.
- **Borrar todos los datos locales:** botón en `Ajustes` protegido con **doble confirmación** (primer diálogo informativo con recomendación de exportar copia JSON + segundo paso de confirmación explícita) que limpia todos los *object stores* y restablece `settings` a `DEFAULT_RUBRIC_LEVELS`.

### 7.6 Eliminación atómica de grupos (`DP-16`)
Para impedir registros huérfanos en `IndexedDB` y evitar condiciones de carrera entre la comprobación y el borrado:
1. Abrir una **única transacción `readwrite`** sobre los almacenes `['groups', 'students', 'tasks', 'corrections']`.
2. Obtener dentro de la misma transacción los `students` del grupo (índice `groupId`) y las `tasks` del grupo (índice `groupId`).
3. Comprobar si existe cualquier registro en `corrections` que coincida por `groupId`, por cualquiera de los `studentId` obtenidos o por cualquiera de los `taskId` obtenidos, deduplicando las coincidencias por `correction.id`.
4. Si existe **una o más** correcciones dependientes: abortar sin borrar nada y devolver el recuento e identificadores para mostrar el aviso bloqueante y enlazar al historial filtrado.
5. Si existen **cero** correcciones dependientes (y el usuario confirmó explícitamente): borrar en esa misma transacción todos los `students` del grupo, todas las `tasks` del grupo y finalmente el registro de `groups`. Ante cualquier fallo, la transacción hace *rollback* automático y la base de datos permanece íntegra.
6. Nunca se ejecuta `delete` sobre el almacén `corrections` en esta operación.

---

## 8. Estrategia de importación de Excel y CSV (`DP-06`, `DP-15`)

### 8.1 Motor técnico
- **Librería:** **SheetJS (`xlsx`)**, cargada exclusivamente mediante importación dinámica (`const XLSX = await import('xlsx')`) al entrar al flujo de importación o descarga de plantillas, evitando penalizar el bundle inicial.
- **Formatos admitidos:** `.xlsx` y `.csv`.
- **Codificación y delimitadores CSV:** considerar exportación regional española con `;` o `,`, BOM UTF-8 y posible codificación `Windows-1252` / `ISO-8859-1` para tildes y `ñ`.

### 8.2 Plantillas Excel descargables
El servicio `ExcelImportService` generará bajo demanda dos plantillas `.xlsx` limpias con cabeceras exactas y una fila de ejemplo orientativa (o instrucciones en nota):
1. **Plantilla de alumnos (`plantilla-alumnos.xlsx`):** columnas `Nombre`, `Apellidos`, `DNI/NIE`.
2. **Plantilla de criterios (`plantilla-criterios.xlsx`):** columnas `Descripción`, `Observaciones`.

### 8.3 Flujo de importación (común para alumnos y criterios)
1. El usuario selecciona el destino (grupo para alumnos; nueva tarea o tarea existente para criterios).
2. Selecciona un archivo `.xlsx` o `.csv`.
3. Se parsea localmente en memoria (`arrayBuffer()`), se lee la primera hoja y se normalizan cabeceras y valores (recorte de espacios, omisión de filas vacías).
4. **Validación por fila:**
   - **Alumnos:** `Nombre` y `Apellidos` obligatorios; `DNI/NIE` opcional. Se detectan posibles duplicados por `nombre + apellidos` normalizados dentro del grupo (y también duplicados internos dentro del propio archivo) **sin fusionar automáticamente**.
   - **Criterios:** `Descripción` obligatoria; `Observaciones` opcional. Se detectan posibles descripciones repetidas como advertencia.
5. **Vista previa interactiva:** muestra tabla con filas válidas, filas con errores bloqueantes y filas marcadas como posibles duplicados. El usuario puede decidir manualmente qué filas importar/omitir o corregir en origen.
6. **Confirmar o cancelar:** el botón *Cancelar* descarta la vista previa sin tocar `IndexedDB`; al confirmar, se persisten únicamente los registros aceptados.

---

## 9. Estrategia de cálculo de notas

Toda la lógica reside en funciones puras dentro de `ScoringService` (sin dependencias de UI ni de `IndexedDB`), cubiertas por pruebas unitarias con Vitest.

### 9.1 Regla general acordada
- **Equiponderación:** todos los criterios de evaluación tienen exactamente el mismo peso.
- **Criterios pendientes (`DP-07`):** los criterios sin valorar (`null`) **no cuentan como `0`** y se excluyen del cálculo provisional.
- **Fórmula común:** la nota sobre 10 es la media aritmética de los criterios **valorados**:

$$\text{Nota} = \frac{1}{N_{\text{valorados}}} \sum_{i \in V} v_i$$

donde $V$ es el conjunto de criterios con valoración asignada (`!== null`) y $N_{\text{valorados}} = |V|$.

- **Actualización en tiempo real:** se recalcula al instante ante cada cambio en la interfaz.
- **Sin criterios evaluables o sin criterios valorados:** si `N_total = 0` o `N_valorados = 0`, no se calcula ninguna nota (`null`).
- **Nota provisional vs. definitiva:**
  - Si `0 < N_valorados < N_total`: la nota es **provisional** (se muestra etiquetada como tal). Permite guardar como borrador (`draft`), pero **impide finalizar** (`completed`).
  - Si `N_valorados = N_total` (y `N_total > 0`): la nota es **definitiva** y se permite finalizar la corrección.

### 9.2 Equivalencia numérica por instrumento

| Instrumento | Valores permitidos ($v_i$) | Origen de los niveles |
| --- | --- | --- |
| **Lista de cotejo** | `Sí` = `10` puntos · `No` = `0` puntos · `Pendiente` = `null` | Fijo |
| **Rúbrica** | Inicialmente `0`, `3.3`, `6.6`, `10` · `Pendiente` = `null` | `AppSettings.rubricLevels` al crear el intento; después, `Correction.rubricLevelsSnapshot` (`DP-08`) |

### 9.3 Fuente única de verdad, precisión y presentación (`DP-19`)
- **Sin `finalScore` persistido:** la nota **no se almacena** como campo independiente en `IndexedDB` ni en las copias de seguridad `.json`. Se deriva siempre bajo demanda con `ScoringService` a partir de las valoraciones guardadas en `Correction.evaluations` cada vez que se muestra la corrección, se consulta el historial o se exporta el PDF, aplicando exactamente la misma regla a listas de cotejo y rúbricas.
- **Cálculo en memoria:** se conserva toda la precisión numérica de coma flotante (`number`) sin redondeos intermedios.
- **Presentación en UI y PDF:** se muestra con **dos decimales** y separador decimal español (coma) mediante `ScoreFormatPipe` / `Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })` (p. ej. `6,60` o `3,33`). Si no hay criterios evaluables o valorados (`null`), en la interfaz se muestra `—`, y en un PDF de borrador se indica explícitamente que todavía no hay valoraciones (sin mostrar nota numérica, ver sección 10.2).

---

## 10. Estrategia de generación de PDF (`DP-12`, `DP-15`)

### 10.1 Motor técnico
- **Librerías:** **`jsPDF` + `jsPDF-AutoTable`**, cargadas mediante importación dinámica (`import()`) exclusivamente cuando el docente solicita descargar el PDF.

### 10.2 Contenido y estructura del documento
Cada exportación genera un **PDF individual por alumno y por intento**, construido exclusivamente a partir del objeto `Correction` y sus **instantáneas**, garantizando fidelidad histórica incluso si los datos maestros cambiaron después. Se permite exportar tanto correcciones **finalizadas (`completed`)** como **borradores (`draft`)**:

1. **Cabecera de la aplicación:** nombre `Cuaderno Alcores` y título del informe.
   - Si el estado es **`draft`**, mostrar un distintivo bien visible con el texto exacto: **«BORRADOR — EVALUACIÓN INCOMPLETA»**.
   - Si el estado es **`completed`**, mostrar indicador de evaluación finalizada.
2. **Bloque de datos identificativos:**
   - Alumno: `studentSnapshot.firstName + studentSnapshot.lastName` (y `dniNie` si existe).
   - Grupo y curso académico: `groupSnapshot.name` · `groupSnapshot.academicYear`.
   - Tarea y módulo: `taskSnapshot.title` · `taskSnapshot.module`.
   - Fecha (`DD/MM/YYYY`) y número de intento (`Intento N`).
   - Instrumento: Lista de cotejo o Rúbrica.
3. **Tabla de criterios (`jsPDF-AutoTable`):**
   - N.º / orden.
   - Descripción del criterio (`descriptionSnapshot`) y observaciones/instrucciones si existen (`notesSnapshot`).
   - Valoración: `Sí` / `No` (o puntuación + etiqueta `rubricLabelSnapshot`); cuando el criterio siga sin valorar en un borrador, mostrar claramente **«Pendiente»**.
   - Salto de página automático con cabecera de tabla repetida en tareas largas.
4. **Resumen de calificación:** nota derivada en ese momento con `ScoringService` (`DP-19`) sobre `10` con 2 decimales y coma española:
   - En corrección **`completed`**: nota final sobre 10.
   - En corrección **`draft`** con al menos un criterio valorado: **nota provisional** calculada únicamente con los criterios valorados.
   - En corrección **`draft`** sin ningún criterio valorado: **no mostrar nota numérica**; indicar explícitamente que todavía no hay valoraciones (p. ej. *«Sin valoraciones todavía»*).
5. **Observaciones del docente:** bloque con ajuste automático de líneas (incluyendo las observaciones existentes en borradores).
6. **Nombre de archivo sugerido:** sanitizado, p. ej. `cuaderno-alcores_<grupo>_<tarea>_<apellidos-nombre>_intento-<N>_<YYYY-MM-DD>.pdf` (opcionalmente con sufijo `_borrador` cuando `status === 'draft'`).

### 10.3 Carácter no destructivo al exportar borradores
Exportar un borrador a PDF es una operación estrictamente de **solo lectura**:
- No finaliza la corrección ni valida que estén todos los criterios completos.
- No cambia `status` (permanece `draft`).
- No impide seguir editando ni autoguardando el borrador posteriormente.
- No escribe ni altera ningún registro en `IndexedDB`.

---

## 11. Flujo de navegación y corrección

### 11.1 Mapa de rutas (SPA)

| Ruta | Componente (*lazy*) | Propósito |
| --- | --- | --- |
| `/` | Redirección a `/correcciones` | Acceso directo al flujo principal. |
| `/grupos` | `GroupsPage` | CRUD de grupos y su curso académico. |
| `/grupos/:groupId/alumnos` | `StudentsPage` | CRUD de alumnos del grupo, importación `.xlsx`/`.csv`, plantilla Excel y resolución manual de duplicados. |
| `/tareas` | `TasksPage` | CRUD de tareas (con módulo e instrumento) y criterios, importación `.xlsx`/`.csv` y plantilla Excel. |
| `/correcciones` | `CorrectionPage` | Interfaz principal de corrección individual y gestión de intentos. |
| `/correcciones/:correctionId` | `CorrectionPage` | Apertura directa de un intento guardado desde el historial. |
| `/historial` | `CorrectionHistoryPage` | Consulta y filtrado de correcciones e intentos (también vía query params desde avisos de bloqueo de eliminación, `DP-16`) por grupo, curso académico, módulo, tarea, alumno, fecha o estado; descarga PDF. |
| `/ajustes` | `SettingsPage` | Personalización de niveles de rúbrica, copias de seguridad `.json` (exportar/restaurar) y borrado total con doble confirmación. |
| `**` | Redirección a `/correcciones` | Fallback para rutas desconocidas. |

### 11.2 Flujo operativo de corrección e intentos

```mermaid
flowchart TD
    Start["Abrir vista de corrección"] --> SelectCtx["Seleccionar grupo y tarea (hereda curso académico y módulo)"]
    SelectCtx --> SelectStu["Seleccionar alumno (desplegable)"]
    SelectStu --> CheckExisting{"¿Tiene intentos previos?"}
    CheckExisting -->|Sí| LoadPrev["Recuperar intento más reciente (ver anteriores o pulsar «Nuevo intento»)"]
    CheckExisting -->|No| EmptyState["Estado vacío: sin corrección (NO crear registro automático)"]
    EmptyState -->|Pulsar «Iniciar corrección»| InitFirst["Crear intento 1 (draft) con snapshots actuales"]
    EmptyState -->|Cambiar alumno/ruta| SelectStu
    LoadPrev --> RenderForm["Renderizar lista de cotejo o rúbrica desde snapshot"]
    InitFirst --> RenderForm
    InitNext["Crear intento N+1 (draft) con snapshots sin tocar anteriores"] --> RenderForm
    RenderForm --> Rate["Valorar criterios y añadir observaciones"]
    Rate --> LiveScore["Derivar nota provisional/definitiva (ScoringService) y autoguardar con debounce"]
    LiveScore --> SaveState{"Estado autoguardado"}
    SaveState -->|OK| StatusSaved["Mostrar: Guardado correctamente"] --> Action
    SaveState -->|Error| StatusErr["Mostrar error de persistencia (no marcar guardado)"] --> Action
    Action{"Acción del docente"}
    Action -->|Cambiar alumno/intento/ruta| Flush["Ejecutar flush de cambios pendientes"] --> CheckExisting
    Action -->|Reiniciar| ConfirmReset["Confirmar reinicio"] --> ClearDraft["Poner criterios a pendiente y borrar observaciones"] --> Rate
    Action -->|Generar PDF| ExportPdf["Exportar PDF del intento actual (finalizado o borrador sin alterar estado)"] --> Rate
    Action -->|Nuevo intento| CreateAttempt["Confirmar acción «Nuevo intento»"] --> InitNext
    Action -->|Finalizar y siguiente| Validate{"¿Todos los criterios valorados?"}
    Validate -->|No| WarnPending["Impedir finalizar y señalar criterios pendientes"] --> Rate
    Validate -->|Sí| SaveDone["Guardar estado completed en IndexedDB"]
    SaveDone --> FindNext{"¿Quedan alumnos pendientes del grupo?"}
    FindNext -->|Sí| NextPending["Abrir siguiente alumno pendiente (sin crear intento automático)"] --> CheckExisting
    FindNext -->|No| AllDone["Mostrar aviso: no quedan alumnos pendientes"]
```

### 11.3 Detalles de experiencia de usuario
- **Indicadores en el desplegable de alumnos:** diferenciar visualmente alumnos **pendientes**, con **borrador (`draft`)** y **corregidos (`completed`)**, indicando además si tienen varios intentos.
- **Estado vacío sin creación automática (`DP-17`):** al seleccionar un alumno que no tiene correcciones previas para esa tarea, mostrar un mensaje claro indicando que todavía no existe ninguna corrección junto al botón **«Iniciar corrección»**; no se persiste ningún registro hasta pulsarlo.
- **Indicador de autoguardado (`DP-18`):** mostrar junto a las acciones de corrección el estado actual (*cambios pendientes*, *guardando*, *guardado correctamente* o *error al guardar* con opción de reintentar).
- **Selección manual libre y *flush* previo:** el docente puede abrir en cualquier momento a cualquier alumno desde el desplegable; si hay un intento abierto con cambios sin persistir, se ejecuta *flush* antes de cambiar de alumno, intento o pantalla (`DP-18`).
- **Gestión de intentos visible (`DP-17`):** al abrir un alumno con intentos previos, se carga por defecto el más reciente (`attemptNumber` mayor); se muestra un selector para recuperar cualquier intento anterior (`Intento 1 — completado`, `Intento 2 — borrador`, etc.) junto al botón explícito **«Nuevo intento»**.
- **Sin creación automática de intentos:** nunca se crea un intento (ni el primero ni uno adicional) por el mero hecho de acceder a una corrección, seleccionar un alumno o avanzar al siguiente alumno pendiente.

---

## 12. Estado de decisiones, cuestiones técnicas y mejoras futuras

### 12.1 Registro de decisiones cerradas (`DP-01` a `DP-19`)

Todas las decisiones de diseño funcionales y técnicas han quedado **confirmadas**:

| ID | Tema | Decisión confirmada | Secciones donde se integra |
| --- | --- | --- | --- |
| **DP-01** | Renderizado | SPA convencional sin SSR, Express, hidratación ni backend. | 1.1, 3, 4, 5 |
| **DP-02** | Curso académico y módulo | Curso académico en `Group`; módulo en `EvaluableTask`; ambos heredados por `Correction` y PDF. | 2.1, 2.2, 2.5, 2.6, 6, 10, 11 |
| **DP-03** | Correcciones e intentos | Recuperar existente al abrir; nuevos intentos solo manuales; nunca sobrescribir intentos previos. | 2.5, 6, 7.2, 11 |
| **DP-04** | Instantáneas de criterios | `Correction` guarda instantánea de criterios, descripciones, metadatos y estructura de evaluación. | 2.2, 2.4, 2.5, 6, 10 |
| **DP-05** | Identificación de alumnos | UUID interno único; DNI/NIE opcional; duplicados por nombre + apellidos en el grupo con aviso y resolución manual. | 2.1, 6, 8 |
| **DP-06** | Importación de archivos | `.xlsx` y `.csv` para alumnos y criterios; vista previa, validación, cancelación y plantillas Excel descargables. | 2.1, 2.2, 8 |
| **DP-07** | Criterios pendientes | Nota provisional solo con valorados (pendientes != 0); permite guardar borradores; impide finalizar con pendientes. | 2.5, 6, 7.3, 9, 11 |
| **DP-08** | Niveles de rúbrica | Inicialmente `0`, `3.3`, `6.6`, `10`; personalizables en Ajustes; historial protegido por instantáneas; media equiponderada. | 2.4, 6, 7, 9 |
| **DP-09** | Reiniciar corrección | Pone valoraciones a pendiente y borra observaciones; conserva identificativos; pide confirmación; no borra el intento. | 2.5, 11 |
| **DP-10** | Siguiente alumno | Finaliza, guarda y avanza al siguiente alumno pendiente; avisa si no quedan; selección manual libre; no crea intentos automáticos. | 2.5, 11 |
| **DP-11** | Copias de seguridad | JSON versionado completo; restauración por sustitución tras confirmación explícita; sin fusión en v1. | 2.7, 6, 7.4 |
| **DP-12** | Exportación PDF | PDF individual por alumno e intento (finalizadas y borradores con «BORRADOR — EVALUACIÓN INCOMPLETA», nota provisional o sin nota numérica si no hay valoraciones, «Pendiente», sin alterar estado ni `IndexedDB`). | 2.6, 9.3, 10, 11, 13 |
| **DP-13** | Gestión manual | CRUD manual de grupos, alumnos, tareas, criterios y edición de correcciones guardadas, protegiendo historial. | 2.1, 2.2, 2.5, 6.4, 11 |
| **DP-14** | Privacidad | Solo `IndexedDB`, sin envío externo, aviso de pérdida/backups y borrado total con doble confirmación. | 2.7, 3, 5, 7.5 |
| **DP-15** | Tecnologías | Angular standalone, TS estricto, CSS plano, IndexedDB, Signals, SheetJS (`xlsx`), jsPDF + AutoTable, Vitest, carga diferida. | 1.1, 3, 4, 8, 10, 14 |
| **DP-16** | Protección frente a eliminaciones | Bloquear eliminación de grupo (correcciones directas o indirectas), alumno o tarea con correcciones; si un grupo no tiene correcciones, eliminar grupo + alumnos + tareas en transacción atómica `IndexedDB`; nunca borrar correcciones en cascada. | 2.1, 2.2, 4, 6.4, 7.2, 7.6, 11.1, 13 |
| **DP-17** | Gestión y recuperación de intentos | Nunca crear registros automáticamente al seleccionar alumno/tarea; estado vacío con «Iniciar corrección»; si existen intentos, abrir el más reciente, consultar anteriores y crear nuevos solo con «Nuevo intento». | 2.5, 6.4, 7.2, 11, 13 |
| **DP-18** | Autoguardado de correcciones | Autoguardado con *debounce* en `IndexedDB`, indicador de estado, *flush* previo al cambio de contexto y gestión real de errores. | 2.5, 3, 4, 5, 7.3, 11, 13 |
| **DP-19** | Cálculo derivado de nota final | No persistir `finalScore`; derivarlo siempre desde `evaluations` en UI, historial y PDF con precisión interna y 2 decimales visibles. | 2.5, 6, 7.3, 7.4, 9, 10, 13 |

### 12.2 Matices técnicos a vigilar antes o durante la implementación

No quedan bloqueos funcionales, pero conviene tener presentes estos detalles técnicos para evitar sorpresas al programar:

1. **Ajuste de `DP-02` frente al planteamiento inicial:** el borrador v1 contemplaba un "selector de curso" manual en la pantalla de corrección. Con `DP-02` prevalece que el curso académico pertenece al grupo y se hereda automáticamente (si se desea, podrá ofrecerse como filtro de grupos en `/grupos` o `/historial`, nunca como campo duplicado a teclear en cada corrección).
2. **Inclusión de `settings` en el backup JSON:** aunque `DP-11` enumera explícitamente grupos, alumnos, tareas, criterios, correcciones e historial, el diseño incluye también `settings` (`rubricLevels`) dentro de `BackupPayload` para que la personalización de rúbrica no se pierda al restaurar una copia.
3. **Regla de "alumno pendiente" con múltiples intentos (`DP-10`):** al avanzar automáticamente, se define como *alumno corregido* aquel con al menos un intento en estado `completed` para esa tarea, y *pendiente* aquel que no tiene ningún intento `completed` (aunque tenga un borrador `draft` guardado). El orden de recorrido seguirá `Student.listOrder`.
4. **Criterios modificados con borradores existentes (`DP-04`):** un borrador `draft` creado antes de editar una tarea conserva su instantánea original de criterios. Si el docente desea evaluar al alumno con la nueva versión de la tarea, creará un nuevo intento manual.
5. **Eliminación de entidades con historial (`DP-16`):** ya resuelto — nunca hay borrado en cascada de correcciones; los grupos con correcciones directas o indirectas se bloquean y, cuando no tienen ninguna, se eliminan junto a sus alumnos y tareas en una única transacción atómica de `IndexedDB` (sección 7.6). En el caso de *editar/eliminar un criterio individual* de una tarea ya usada, los intentos existentes quedan protegidos por sus instantáneas (`DP-04`).
6. **Personalización de niveles de rúbrica (`DP-08`):** validar en Ajustes que las puntuaciones sean numéricas en `[0, 10]`, etiquetas no vacías y al menos 2 niveles configurados; las modificaciones solo aplican a nuevos intentos.
7. **Exportación PDF de borradores (`DP-12`):** ya resuelto — se permite exportar borradores con el texto «BORRADOR — EVALUACIÓN INCOMPLETA», criterios sin valorar marcados como «Pendiente», nota provisional o indicación de que no hay valoraciones todavía, sin modificar el estado ni `IndexedDB` (sección 10).
8. **Soporte UTF-8 en `jsPDF` y origen de `xlsx`:**
   - En `jsPDF`, comprobar el renderizado de tildes, `ñ`, `º`, `ª` y comillas tipográficas con la fuente estándar; si algún carácter falla, incorporar una fuente TTF ligera compatible con UTF-8.
   - Para SheetJS (`xlsx`), verificar el origen/versión recomendada antes de instalar (el paquete `xlsx` en el registro público de npm suele permanecer fijado en una versión antigua respecto al canal oficial de SheetJS).
9. **Acceso a `IndexedDB` sin librería adicional:** `DP-15` no impone `idb` ni `Dexie`, por lo que se asume un wrapper fino nativo promisificado. Si se prefiere usar `idb` por comodidad de tipado, es un añadido mínimo que no altera la arquitectura.
10. **Limpieza completa de SSR y cambio local en `angular.json`:** al retirar `@angular/ssr` y Express habrá que actualizar `angular.json`, `package.json`, `tsconfig.app.json` (quitar `"types": ["node"]` si ya no aplica) y eliminar `provideClientHydration()` de `src/app/app.config.ts`, respetando la modificación previa en `cli.analytics`.
11. **Temporalidad del *debounce* y cierre de pestaña (`DP-18`):** además del *flush* antes de cambiar de alumno, intento o ruta interna (`canDeactivate`), registrar un aviso `beforeunload` si todavía existen cambios sin persistir en `IndexedDB` para reducir el riesgo de pérdida accidental al cerrar la pestaña.

### 12.3 Posibles mejoras futuras (fuera del alcance v1)
- Exportación masiva de PDFs de toda una tarea o grupo (archivo combinado o `.zip`).
- Exportación de calificaciones de una tarea/grupo a Excel o CSV (*sábana de notas*).
- Duplicación de tareas y sus criterios entre distintos grupos.
- Banco/plantillas reutilizables de rúbricas y criterios entre cursos académicos.
- Estadísticas por grupo y tarea (media, nota máxima/mínima, tasa de aprobados).
- Descriptores de rúbrica específicos por cada criterio individual (rúbrica analítica completa).
- Soporte PWA (*Service Worker*) para uso instalable 100 % sin conexión.
- Atajos de teclado en la pantalla de corrección.
- Combinación/fusión inteligente de copias de seguridad JSON.
- Tema oscuro persistido en `AppSettings`.

---

## 13. Criterios de aceptación y comprobación de cobertura

### 13.1 Criterios de aceptación principales

| ID | Criterio de aceptación verificable |
| --- | --- |
| **CA-01** | `npm run build` genera una SPA estática pura sin archivos de servidor, sin SSR y con los módulos de `xlsx` y `jsPDF` separados en *chunks* diferidos. |
| **CA-02** | Es posible crear, editar y eliminar manualmente grupos (con curso académico), alumnos (nombre, apellidos, DNI/NIE opcional), tareas (con módulo e instrumento) y criterios (descripción obligatoria, observaciones opcionales), respetando el bloqueo de `DP-16` cuando existan correcciones. |
| **CA-03** | Las plantillas `.xlsx` de alumnos y criterios se descargan correctamente; al importar `.xlsx` o `.csv`, se muestra vista previa con validación y avisos de duplicados sin fusionar automáticamente, y *Cancelar* no altera `IndexedDB`. |
| **CA-04** | En lista de cotejo (`Sí=10`, `No=0`) y en rúbrica (4 niveles iniciales `0 / 3,3 / 6,6 / 10` o los personalizados en Ajustes), la nota es la media aritmética equiponderada de los criterios valorados, recalculada en tiempo real desde `evaluations`, con precisión interna completa y mostrada con 2 decimales y coma española. |
| **CA-05** | Los criterios pendientes nunca cuentan como `0`; sin criterios valorados o evaluables no se calcula nota (`—`); los borradores incompletos (`draft`) se autoguardan y pueden retomarse; no se permite finalizar (`completed`) mientras existan pendientes. |
| **CA-06** | Seleccionar un alumno y una tarea **no crea ningún registro automático** en `IndexedDB`. Sin intentos previos muestra estado vacío con **«Iniciar corrección»** (que crea el intento `1`); con intentos previos recupera el más reciente (`attemptNumber` mayor), permite consultar anteriores y solo pulsar **«Nuevo intento»** genera `attemptNumber = N+1` sin sobrescribir ni alterar intentos previos (`DP-17`). |
| **CA-07** | Editar posteriormente un grupo, alumno, tarea, criterio o los niveles de rúbrica en Ajustes **no modifica** los datos mostrados ni el PDF generado de intentos ya existentes. |
| **CA-08** | El botón *Reiniciar corrección* pide confirmación, pone valoraciones a pendiente y borra observaciones manteniendo los datos identificativos, sin eliminar la corrección ni afectar a otros intentos. |
| **CA-09** | El botón *Finalizar y pasar al siguiente alumno* guarda el intento completado y abre el siguiente alumno pendiente del grupo; si no quedan pendientes muestra un aviso; nunca crea intentos automáticos para alumnos ya corregidos. |
| **CA-10** | El PDF generado incluye cabecera `Cuaderno Alcores`, alumno, grupo, curso académico, tarea, módulo, fecha, intento, tabla completa de criterios y valoraciones, nota final derivada sobre 10 y observaciones. |
| **CA-11** | Exportar y restaurar un backup `.json` reproduce exactamente los datos (previa confirmación de sustitución total), y el borrado total en Ajustes requiere doble confirmación y deja la app limpia con niveles de rúbrica por defecto. |
| **CA-12** | La suite de Vitest cubre al menos `ScoringService`, `correction-snapshot.service`, detección de duplicados, eliminación atómica de grupos y bloqueo de eliminaciones por correcciones directas/indirectas (`DP-16`), creación explícita de intentos con «Iniciar corrección» / «Nuevo intento» (`DP-17`), autoguardado con *debounce*/*flush*/error (`DP-18`), generación PDF de finalizadas y borradores (`DP-12`), validadores de importación y `BackupService`. |
| **CA-13** | Intentar eliminar un grupo (con correcciones directas por `groupId` o indirectas vía sus alumnos o tareas), un alumno o una tarea con correcciones vinculadas bloquea la operación, muestra el motivo y el número exacto de correcciones dependientes (deduplicadas) y facilita consultarlas en el historial. Eliminar un grupo **sin** correcciones asociadas (tras confirmación) borra grupo, sus alumnos y sus tareas en una única transacción atómica de `IndexedDB` sin dejar huérfanos; nunca se eliminan correcciones en cascada (`DP-16`). |
| **CA-14** | Los cambios en valoraciones y observaciones se autoguardan en `IndexedDB` con *debounce*, mostrando los estados *cambios pendientes*, *guardando* y *guardado correctamente*; se hace *flush* antes de cambiar de alumno, intento o pantalla; un error de persistencia informa al usuario y nunca muestra estado de guardado correcto (`DP-18`). |
| **CA-15** | Los registros de `Correction` almacenados en `IndexedDB` y exportados en `.json` no incluyen un campo persistido `finalScore`; la nota se deriva siempre de `evaluations` mediante `ScoringService` al mostrar la corrección, el historial o el PDF (`DP-19`). |
| **CA-16** | Exportar un borrador (`draft`) a PDF incluye **«BORRADOR — EVALUACIÓN INCOMPLETA»**, marca los criterios sin valorar como **«Pendiente»**, muestra la nota provisional (o indica que todavía no hay valoraciones, sin nota numérica, si no hay ningún criterio valorado), conserva observaciones y datos identificativos, y no finaliza la corrección, no cambia su estado ni altera `IndexedDB` (`DP-12`). |

### 13.2 Cobertura respecto al alcance original

| Área solicitada | Recogida en la especificación |
| --- | --- |
| Grupos, alumnos, importación y CRUD | RF-01 a RF-06, secciones 6, 7 y 8 |
| Tareas, criterios, módulo e instrumento | RF-07 a RF-11, secciones 6 y 8 |
| Listas de cotejo y rúbricas personalizables | RF-12 a RF-17, secciones 6, 7 y 9 |
| Interfaz de corrección, intentos, reinicio y avance | RF-18 a RF-29, sección 11 |
| Exportación PDF individual por intento | RF-30, sección 10 |
| Backups JSON, privacidad y borrado total | RF-31 a RF-34, sección 7.4 y 7.5 |
| Arquitectura, TypeScript estricto, CSS, SPA | Secciones 1.1, 3, 4 y 5 |

---

## 14. Dependencias previstas para futuras fases (no instaladas aún)

### A instalar al iniciar el desarrollo
| Paquete | Propósito | Estrategia de carga |
| --- | --- | --- |
| `xlsx` (SheetJS) | Importación de `.xlsx` / `.csv` y generación de plantillas `.xlsx` descargables. | Carga diferida (`import('xlsx')`). |
| `jspdf` | Generación de PDF individual en cliente. | Carga diferida (`import('jspdf')`). |
| `jspdf-autotable` | Renderizado tabular con paginación automática dentro del PDF. | Carga diferida (`import('jspdf-autotable')`). |

### A retirar al eliminar SSR (`DP-01`)
- `@angular/ssr`
- `@angular/platform-server`
- `express`
- `@types/express`
