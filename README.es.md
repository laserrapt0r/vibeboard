# vibeboard

[English](README.md) · [Deutsch](README.de.md) · **Español** · [Français](README.fr.md)

Una pizarra colaborativa en línea de alojamiento propio. Varias personas trabajan a la vez sobre un lienzo infinito:
con notas, formas, conectores, mapas mentales, comentarios, votaciones y más de 75 plantillas para talleres,
retrospectivas, trabajo estratégico, desarrollo de software, gestión de proyectos y gestión de servicios de TI. Para los
equipos de desarrollo hay bloques de código, diagramas a partir de texto (sintaxis Mermaid o PlantUML), rondas de estimación y una
importación de tarjetas desde exportaciones de Jira o Excel. Para el trabajo en equipo hay notificaciones de @menciones,
un historial de actividad, permisos de moderación, equipos y carpetas, enlaces de invitado con caducidad y recorridos
grabados. Además hay cuentas de usuario con confirmación por correo electrónico e inicio de sesión en dos pasos
opcional, permisos por tablero y una interfaz de administración. Los datos se guardan en PostgreSQL.

- Funciona por completo en tu propio servidor: sin CDN, sin seguimiento, sin dependencia obligatoria de servicios externos.
- Los archivos subidos se analizan con ClamAV en busca de software malicioso.
- Actualizaciones automáticas con copia de seguridad: las versiones nuevas actualizan la base de datos por sí mismas al arrancar.
- Todas las funciones están documentadas como requisitos: [docs/anforderungen](docs/anforderungen/README.md) (los documentos de requisitos están en alemán).
- Frontend en JavaScript y SVG puros, sin paso de compilación.
- Backend en Node.js con pocas dependencias (`pg`, `nodemailer`, `uqr`, `pdfjs-dist`, `ldapts`, `@node-saml/node-saml`, opcionalmente `kerberos`).
- Interfaz en inglés, alemán, español y francés: el idioma sigue al navegador y, por defecto, es el inglés.

![Colaboración en tiempo real: punteros del ratón con nombres, selección de otra persona y chat del cursor](docs/screenshots/zusammenarbeit.png)

---

## Capturas de pantalla

| | |
|---|---|
| ![Resumen de tableros con «Mis tareas»](docs/screenshots/uebersicht.png) | ![Planificación del sprint con panel de tareas y ronda de estimación](docs/screenshots/sprint-schaetzrunde.png) |
| **Resumen:** tableros propios y compartidos, «Mis tareas» de todos los tableros | **Planificación del sprint:** tarjetas con prioridad y story points, panel de tareas, ronda de estimación con tarjetas ocultas |
| ![Diagrama de arquitectura con conector curvo y puntos de quiebre](docs/screenshots/architektur-verbinder.png) | ![Diálogo «Diagrama a partir de texto» con vista previa en vivo](docs/screenshots/diagramm-aus-text.png) |
| **Conectores:** anclar libremente, curvar, puntos de quiebre, extremos de línea | **Diagrama a partir de texto:** la sintaxis Mermaid y PlantUML se convierte en formas editables |
| ![Diseño de API con tabla y bloque de código](docs/screenshots/api-design-code.png) | ![Plantilla Postmortem de incidente](docs/screenshots/incident-postmortem.png) |
| **Desarrollo de software:** tablas y bloques de código con resaltado de sintaxis | **Gestión de servicios de TI:** p. ej., postmortem de incidente |
| ![Galería de plantillas, categoría Gestión de servicios de TI](docs/screenshots/vorlagen.png) | ![Administración con métricas del sistema](docs/screenshots/administration.png) |
| **Más de 75 plantillas** en 12 categorías | **Administración:** resumen con CPU, memoria, espacio en disco y más |

Todo el contenido de las capturas de pantalla son datos de ejemplo.

---

## Contenido

- [Capturas de pantalla](#capturas-de-pantalla)
- [Funciones](#funciones)
- [Plantillas](#plantillas)
- [Instalación](#instalación)
- [Configuración](#configuración)
- [Cuentas e inicio de sesión](#cuentas-e-inicio-de-sesión)
- [Permisos en los tableros](#permisos-en-los-tableros)
- [Administración](#administración)
- [Accesibilidad](#accesibilidad)
- [Idiomas](#idiomas)
- [Protección antivirus para las cargas](#protección-antivirus-para-las-cargas)
- [Versiones y actualizaciones](#versiones-y-actualizaciones)
- [Registro](#registro)
- [Seguridad](#seguridad)
- [Almacenamiento de datos y privacidad](#almacenamiento-de-datos-y-privacidad)
- [Arquitectura](#arquitectura)
- [Licencia](#licencia)

---

## Funciones

### Lienzo y navegación
- Lienzo infinito con zoom del 1 % al 800 %
- Desplazamiento con el botón derecho o central del ratón, la barra espaciadora, la herramienta mano o el trackpad; la rueda hace zoom; zoom de pellizco en dispositivos táctiles
- Minimapa, «Mostrar todo», niveles de zoom fijos
- Cuadrícula de puntos, ajuste a la cuadrícula, guías inteligentes al mover
- Apariencia clara, oscura o automática (según el sistema), guardada en el perfil; la vista se recuerda por tablero
- **Vista inicial:** Quienes editan fijan dónde empieza el tablero al abrirlo por primera vez: en la sección actual o en un marco.
- **Capas:** Organiza el contenido en capas con nombre, ordénalas y bloquéalas para todos. Ocultar una capa solo afecta a tu vista y no protege el acceso; para eso existen las áreas ocultas.

### Contenido
| Elemento | Posibilidades |
|---------|---------------|
| **Notas** | 16 colores, tamaño de letra automático, opcionalmente con el nombre de la persona autora |
| **Texto** | Tipo de letra (estándar, con serifa, máquina de escribir), tamaño de letra, color, negrita, cursiva, alineación, fondo; negrita, cursiva, subrayado, tachado, color y resaltador también para palabras sueltas; enlaces en palabras sueltas, pegado con formato |
| **Formas** | 169 formas en doce paquetes: formas básicas, diagrama de flujo según ISO 5807, BPMN (eventos por tipo, tareas, pasarelas, pool, carril), UML (clase, interfaz, objeto, línea de vida, fragmento y más), ERD, flujo de datos, flujo de valor, arquitectura, red y centro de datos (router, switch, firewall, balanceador de carga, punto de acceso, internet, servidor, armario de servidores, sistema de almacenamiento, PC, smartphone), software y TI, plataforma de contenedores (pod, deployment, service, ingress, node, ConfigMap, secret, volume), wireframe (ventana, teléfono, botón, campo de entrada, pestañas, tabla y más): todo de dibujo propio, con relleno, borde, tipo de trazo y texto |
| **Conectores** | rectos, en ángulo o curvos; se anclan en cualquier punto del contorno (o automáticamente); al arrastrar la línea se curva, se pueden insertar, mover y quitar puntos de quiebre; etiqueta movible; 9 extremos de línea (flecha, rombo, círculo, pata de gallo, etc.), tipo de trazo |
| **Conexión rápida** | Haz clic en los puntos de un elemento seleccionado, o arrástralos, para crear elementos conectados |
| **Mano alzada** | Lápiz, resaltador, borrador (trazos enteros o solo la parte tocada) |
| **Marcos** | Áreas o diapositivas con formatos (16:9, 4:3, A4, cuadrado, smartphone); el contenido se mueve junto con el marco |
| **Tarjetas** | Tareas con descripción, responsable, fecha de vencimiento, estado, prioridad, story points, número de ticket, etiquetas, color y archivos adjuntos |
| **Bloques de código** | Código fuente con resaltado de sintaxis para 13 lenguajes, números de línea, esquema claro u oscuro, botón de copiar |
| **Diagrama a partir de texto** | Introduce diagramas de flujo, de secuencia, de estados, de clases y entidad-relación en sintaxis Mermaid, o diagramas de secuencia, clases, actividades, estados, componentes y casos de uso en una parte de la sintaxis PlantUML, con vista previa en vivo; se indican las líneas omitidas; el resultado son formas y conectores normales y editables |
| **Tablas** | Seleccionar celdas y rangos; copiar y pegar celdas, también con programas de hojas de cálculo; por celda negrita, cursiva, subrayado, tachado, alineación, tamaño de letra, color de texto y de celda; insertar y eliminar filas/columnas en cualquier posición; arrastrar anchos de columna y alturas de fila; manejo con el teclado como en una hoja de cálculo; columnas como número, moneda, porcentaje, barra de progreso, fecha, selección o persona, con totales y celdas resaltadas; ordenar filas para todos por hasta tres columnas; filtrar, agrupar y ordenar solo para uno mismo en la vista de tabla, también con permiso de solo lectura |
| **Mapas mentales** | Selecciona un nodo y pulsa **Tab** para un nodo hijo y **Mayús+Enter** para un nodo hermano; mientras se escribe basta con **Enter** |
| **Imágenes** | mediante carga, arrastrar y soltar o desde el portapapeles; las imágenes grandes se reducen automáticamente |
| **Stickers** | Emojis como elementos que se colocan libremente, y puntos de colores que se pegan a un elemento y se pueden contar |
| **Tarjetas giratorias** | Notas con anverso y reverso; se giran para todos |
| **Enlaces** | Adjunta una URL a los elementos o enlaza con otro elemento o marco del mismo tablero (un clic salta hasta allí, «Atrás» regresa) |
| **Comentarios** | Hilos en cualquier lugar o unidos a un elemento (lo siguen), @menciones con lista de sugerencias y notificación, estado «Hecho», asignar como tarea (con vencimiento), resumen de comentarios con el filtro «Asignado a mí», imágenes adjuntas, seguir hilos concretos o todos, reacciones con emojis, etiquetas con filtro, marcar decisiones y contraer hilos, fijar hilos, mensajes de voz (desactivados por defecto), @todos |

Al pegar texto de varias líneas en el tablero se crea automáticamente una nota por línea.

### Edición
- Selección múltiple con un marco de selección o con clic mientras mantienes Mayús
- **Cambiar el tamaño:**
  - Los tiradores laterales cambian solo el ancho o el alto, también en elementos planos como las barras de Gantt.
  - Mayús mantiene la proporción, Alt cambia el tamaño desde el centro.
  - El tamaño se muestra mientras arrastras.
- **Ajuste magnético:**
  - a bordes, centros y líneas de tabla de otros elementos
  - a igual ancho/alto y a iguales distancias (con marcas de distancia)
  - a la cuadrícula (10–50 px a elegir)
  - Mayús mueve solo en horizontal o en vertical.
- **Valores exactos:** introduce X, Y, ancho y alto, también para varios elementos a la vez.
- **Selección múltiple:**
  - Alinear (izquierda, centro, derecha, arriba, abajo), distribuir uniformemente, colocar uno tras otro sin huecos o con
    separación fija, ordenar en cuadrícula.
  - Mismo ancho, alto o tamaño; copiar y aplicar tamaño; alinear a la cuadrícula.
- **Duplicado inteligente:** Ctrl+D repite el último desplazamiento utilizado.
- Ordenar notas en grupos por color, etiqueta o autor
- **Puentes en los cruces:** Si lo activas, los conectores que se cruzan se saltan con un pequeño arco.
- **Distinguir notas sin color:** Si lo activas, cada nota muestra un símbolo de su color.
- **Panel «Todas las formas»:** busca formas por nombre o sinónimo, incluso con una errata, salta directamente a una categoría desde la búsqueda, arrastra las formas al tablero y elige tus paquetes en «Gestionar formas». La administración decide qué paquetes están disponibles.
- **Iconos generales:** unos 4800 iconos de línea de [Tabler Icons](https://tabler.io/icons) (MIT) como paquete en el panel, ordenados en grupos como flechas y navegación, comunicación, personas, archivos y tiempo atmosférico. La búsqueda encuentra formas e iconos a la vez, en alemán e inglés, y los motivos más habituales también en español y francés. Los iconos tienen color y grosor de línea y una etiqueta, y las líneas se acoplan a ellos. Los datos se cargan solo cuando hacen falta, así que los tableros normales no tardan más en abrirse.
- **Símbolos de TI e ingeniería:** Kubernetes (el conjunto oficial, Apache-2.0), Affinity (más de 550 símbolos de red de ecceman, dominio público, en nueve estilos), Red Hat (550 símbolos de TI, CC BY 4.0), Cisco (289 iconos de red, de uso libre sin modificar), unos 1700 símbolos de TI de IBM Carbon (Apache-2.0) para IA y aprendizaje automático, nube, datos, seguridad, desarrollo, dispositivos, archivos, finanzas y controles de interfaz, además de símbolos eléctricos según IEC 60617 y de ingeniería de procesos según ISO 10628 dibujados para vibeboard (bombas, recipientes, intercambiadores de calor, válvulas, instrumentos). Los símbolos eléctricos y de procesos conservan su tamaño y los conectores se acoplan a sus terminales.
- **Paquetes de formas propios:** la administración importa plantillas de Visio (`.vssx`, `.vss`), archivos SVG o un archivo ZIP, por ejemplo las descargas oficiales de iconos de AWS, Azure o Google Cloud. vibeboard reconoce su estructura, conserva grupos y nombres, limpia cada archivo en el servidor y ofrece el paquete a todos. Una vista previa muestra cada símbolo antes de guardar, para elegirlo y ajustarlo, y detecta duplicados. vibeboard no incluye estos iconos de fabricantes; su uso se rige por las condiciones del fabricante.
- Trabajo rápido: Tab al escribir añade la siguiente nota o forma al lado, un doble clic mantiene activa una herramienta y el menú de formas muestra las usadas recientemente. En las plantillas, las etiquetas se editan directamente y los fondos siguen bloqueados; las plantillas de retro y brainstorming ofrecen su flujo o temporizador. Arrastrar una tarjeta a una columna Kanban fija su estado, y un marco se puede eliminar con su contenido.
- Paleta de comandos (Ctrl+K) para comandos, ajustes, marcos, plantillas, contenido del tablero y otros tableros por nombre o contenido; copiar formato (menú «Más» de la barra contextual, Ctrl+Alt+C/V).
- Fórmulas en tablas: `=SUMA(B2:B5)`, `=B2*C2` y más; un clic en una celda inserta su referencia, y Σ calcula sobre las celdas seleccionadas.
- **Fijar al borde de la pantalla:** los elementos elegidos siguen visibles como miniaturas al moverte; un clic salta al original. Solo para ti, en este navegador
- **Esquema:** los marcos dentro de marcos aparecen como subsecciones en el panel de marcos, con búsqueda, filtro y selección múltiple
- Orientación: un tablero vacío sugiere cómo empezar, el panel de marcos muestra títulos y vistas guardadas (Alt+1–9) y el filtro incluye el estado de las tarjetas. Los tableros grandes solo dibujan lo que está cerca de la vista.
- Agrupar, bloquear, capas (primer plano y fondo), duplicar (también arrastrando con Alt); un segundo clic en un grupo
  selecciona un solo elemento para editarlo
- Copiar y pegar, también entre tableros
- Deshacer y rehacer, menú contextual, búsqueda (Ctrl+F)
- Numerosos atajos de teclado (resumen con búsqueda con `?`, primero los habituales)
- **Botón de ayuda** abajo a la izquierda con primeros pasos, guía rápida y atajos; también en la búsqueda de comandos
- **Formato al escribir:** Ctrl+B, Ctrl+I y Ctrl+U se aplican a todo el elemento o la celda, y la barra contextual sigue disponible sin cerrar el editor
- **Cabecera ordenada:** menú del tablero junto al nombre (exportar, importar, historial, actividad, lista de elementos, guardar como plantilla, duplicar, mover, eliminar), «Moderar», botones con texto «Compartir» y «Presentar»; lo que no cabe pasa a «Más»
- **Barra contextual compacta:** color, texto, enlace, comentario, bloquear, más, eliminar; el menú «Más» y el clic derecho tienen la misma estructura
- **Barra de herramientas por frecuencia de uso** con descripciones propias (nombre y atajo, también con teclado); tecla B para tabla, D para código; las muestras de color indican el nombre del color
- **Girar:** Notas, formas, textos, imágenes, pegatinas y trazos se giran libremente con el tirador de giro (Mayús: pasos de 15°), el menú contextual (90°, restablecer) o introduciendo un ángulo. Los conectores se acoplan al contorno girado; PNG, SVG, PDF y PowerPoint conservan el giro, y las importaciones de PowerPoint y draw.io lo leen.
- **Ordenar mapas mentales:** «Ordenar mapa mental» en un nodo ordena todo el mapa hacia ambos lados, hacia la derecha o hacia abajo; si lo deseas, se mantiene ordenado con cada cambio.
- **De elemento a elemento con el teclado:** Ctrl+flecha selecciona el vecino, Alt+Av Pág/Re Pág sigue el orden de lectura, Alt+Intro entra en un marco, Alt+Mayús+Intro sale de él y Alt+I resume el tablero. También funciona con acceso de solo lectura.
- **Mapas mentales plegables:** Las ramas se pliegan con el botón junto al nodo, Ctrl+. o el menú contextual; un número indica los nodos ocultos. Las ramas plegadas no se exportan y la búsqueda las despliega al encontrar resultados. Al arrastrar un nodo sobre otro, toda su rama queda enlazada allí.
- **Buscar y reemplazar:** La búsqueda (Ctrl+F) distingue mayúsculas, palabras completas y tipo de elemento, y reemplaza uno o todos los resultados en un solo paso de deshacer. Solo cambia lo que se puede editar; las celdas con fórmulas no se tocan y lo que otros escriben a la vez se conserva.
- **Listas en el texto:** «- », «* » y «1. » inician listas con viñetas o numeradas en notas, textos y formas; Intro continúa, Tab/Mayús+Tab cambia el nivel (hasta 3) y las líneas siguientes tienen sangría francesa, también al exportar.
- **Comprobar la accesibilidad:** El menú del tablero encuentra colores difíciles de leer, imágenes y archivos sin texto alternativo y marcos sin título único, y corrige el contraste con un clic.
- **Accesibilidad:** Los atajos de una sola tecla se pueden desactivar (WCAG 2.1.4); imágenes y archivos tienen texto alternativo para lectores de pantalla, la lista de elementos, la búsqueda y la exportación SVG/PowerPoint.
- **Capas paso a paso:** Re Pág y Av Pág llevan la selección una capa hacia delante o hacia atrás respecto a los elementos que toca.
- **Opacidad:** Haz translúcidos notas, formas, textos, imágenes, stickers y trazos de lápiz (10–100 %), también al exportar a imagen y PowerPoint.
- **Colores propios:** Guarda hasta 30 colores en el navegador y toma colores de la pantalla (cuentagotas, navegadores basados en Chromium).

### Colaboración en tiempo real
- Los cambios aparecen al instante para todos los participantes
- **Cursores en vivo con nombres:**
  - La selección de las demás personas se marca con color y lleva su nombre; quien está escribiendo en ese momento se
    muestra como «✎ Nombre está escribiendo …». Mover, cambiar el tamaño y un diálogo de tarjeta abierto se muestran igual; no se bloquea nada.
  - Las personas fuera de tu vista aparecen como una flecha en el borde de la pantalla; un clic te lleva hasta ellas.
  - Las personas ausentes (otra pestaña) se muestran en gris; las vistas de todos aparecen como marcos en el minimapa.
  - Los punteros del ratón de otras personas se pueden ocultar en los ajustes.
- **Escribir juntos:** Varias personas pueden escribir a la vez en la misma nota, forma, etiqueta o celda sin perder ningún carácter. Todos ven dónde escriben los demás.
- **Chat del cursor:** Con `/` muestras un mensaje breve junto a tu propio puntero del ratón, sin crear un comentario
- Lista de participantes con «Seguir» (seguir la vista de una persona), «Traer a todos a mi vista» y «Todos me siguen»
- **Modo privado:** Al principio todos reúnen ideas de forma oculta: el contenido nuevo solo lo ve quien lo creó, hasta
  que se revela en conjunto. Antes de eso el servidor no entrega el contenido a nadie más. Las aportaciones propias también se pueden revelar una a una mientras el modo continúa.
- Reacciones voladoras (emojis) y puntero láser
- Reconexión automática; los cambios no enviados no se pierden
- **Estado de guardado** en la cabecera: «Guardado» solo cuando todos tus cambios han llegado a la base de datos; si no,
  «Guardando …», «Sin conexión: n pendientes» o «Guardado retrasado». Mientras haya cambios atascados sin conexión,
  el navegador pregunta antes de cerrar la página.
- **Indicador de carga:** Al abrir un tablero aparece, tras un breve tiempo, un indicador de carga y, pasados unos
  segundos, con una indicación sobre un posible proxy. La página de inicio muestra marcadores de posición y, en las
  solicitudes más largas, una barra de progreso.
- **Sin conflictos al editar en grupo:** Si varias personas cambian el mismo elemento en el mismo momento, todas terminan con el mismo resultado. Los cambios en propiedades distintas (por ejemplo, color y texto) se conservan; en la misma propiedad gana el último cambio que llega al servidor.
- **Funciona también en redes restrictivas:** No se necesitan WebSockets. La transmisión en tiempo real va por
  Server-Sent Events (HTTP normal). Si también estos se bloquean o un proxy los almacena en búfer, vibeboard cambia
  a long polling como máximo a los cuatro segundos y lo recuerda en el navegador durante siete días: el siguiente
  tablero se abre entonces sin espera. Con `?transport=sse` o `?transport=poll` se puede forzar el método.

  *¿Por qué puede tardar detrás de un proxy directo?* Server-Sent Events es una respuesta HTTP que nunca termina. Algunos
  proxies (y antivirus en proxies) retienen las respuestas hasta que están completas o se llena un búfer; en el
  tablero entonces no llega nada al principio. Por eso vibeboard envía al comienzo 2 KB de caracteres de relleno
  (suficiente para muchos proxies) y detecta un flujo bloqueado porque falta el mensaje inicial.

### Trabajo en equipo
- **Notificaciones:** Campana en la página de inicio y en el tablero para @menciones, respuestas y comentarios
  asignados: en vivo y, si se desea, por correo electrónico (como máximo uno por tablero cada diez minutos, se puede
  desactivar en el perfil).
- **Menciones en el tablero:** @nombre en una nota, un texto o una forma avisa a la persona.
- **Seguir entre tableros:** El seguimiento continúa en el siguiente tablero si ya lo conoces y puedes abrirlo; puedes traer a personas concretas a tu vista.
- **Imagen de perfil y descripción breve** para cuentas que comparten un tablero.
- **Historial de actividad:** quién ha creado, cambiado, eliminado o comentado qué y cuándo, resumido y con salto al
  elemento. Al abrir, un aviso muestra los cambios de otras personas desde la última visita y los marca en el lienzo.
- **Rol «Comentar»** entre ver y editar: para áreas funcionales, clientes o revisiones.
- **Equipos y carpetas:** Comparte tableros con un equipo entero (editar, comentar o ver), carpetas personales y
  carpetas en el equipo. Los miembros nuevos se **invitan** por dirección de correo electrónico y deben aceptar la
  invitación (página de inicio o campana); los administradores del equipo ven las invitaciones pendientes y pueden
  retirarlas.
- **Espacios de trabajo:** Reúne tableros relacionados en una página de resumen con descripción y secciones en el orden
  que quieras. Las personas y los equipos reciben allí un rol (ver, comentar, editar o administrar) que vale para todos
  los tableros incluidos. Antes de añadir un tablero se muestra quién obtendrá acceso.
- **Invitación sin cuenta:** Los tableros y los equipos también se pueden compartir con direcciones que aún no están
  registradas. Tras una confirmación se envía un correo de invitación; después de registrarse mediante el enlace, el
  tablero queda compartido o la persona entra en el equipo.
- **Enlaces de invitado:** Las personas sin cuenta ven o comentan un único tablero: con caducidad, bloqueables en
  cualquier momento y desactivados por defecto. Con el nivel opcional «Aportaciones», los invitados también crean notas propias y solo cambian esas.
- **Grabar recorridos:** Vista, puntero del ratón y puntero láser, con sonido e imagen de la cámara si se desea (cámara desactivada por defecto, la activa la administración); el principio y el final se pueden recortar después; otras personas reproducen el
  recorrido y pueden navegar por su cuenta mientras tanto.
- **Reacciones:** Emojis directamente en notas, tarjetas y demás, con número y nombres, también para lectores
  (clic derecho).
- **Etiquetas y filtros:** Etiqueta notas, tarjetas y formas; el filtro atenúa todo lo demás (por etiqueta,
  color, persona, reacciones, acciones), solo en tu propia vista.
- **Archivos adjuntos:** Coloca en el tablero PDF, Word, Excel, PowerPoint, OpenDocument, texto, CSV y JSON; los PDF con
  vista previa de la primera página y visor (pdf.js), todo con análisis antivirus y como descarga. Una lista muestra todos los archivos del tablero
  con su tamaño, origen y ubicaciones, y permite eliminarlos.
- **Archivos en tarjetas:** Adjunta documentos, imágenes, audio y vídeo directamente a una tarjeta (hasta 20) y ábrelos allí, también como lector o invitado. El servidor elimina de las imágenes el lugar y el dispositivo.
- **Audio y vídeo:** Coloca MP4, WebM, MOV, MP3, M4A, OGG y WAV en el tablero y reprodúcelos allí. Nada se inicia solo ni se convierte: lo que se reproduce depende del navegador. Los permisos se comprueban para cada parte del archivo.
- **Insertar desde una dirección web:** El servidor descarga una imagen o un documento público y lo coloca en el tablero. Desactivado por defecto.
- **Búsqueda de imágenes (desactivada por defecto):** Busca en Pixabay desde el tablero. El servidor hace las solicitudes con tu propia clave de API y en el tablero queda una copia comprobada.
- **Archivos de Nextcloud y WebDAV (desactivado por defecto):** Conecta tu propia cuenta, recorre tus carpetas y coloca un archivo en el tablero como copia comprobada. La administración registra los servidores; tus credenciales se guardan cifradas y solo tú ves tus archivos. Solo lectura. Probado con una réplica, no con servidores reales.
- **Funciones de IA (desactivadas por defecto):** Resume los contenidos seleccionados, agrupa notas por tema o estado de ánimo, traduce textos y crea un diagrama o mapa mental a partir de una descripción. La administración registra su propio servicio: una interfaz compatible con OpenAI, también para modelos propios, o la Anthropic Messages API. Antes de enviar nada, un diálogo muestra los textos y el destino; los resultados son una vista previa hasta que los insertas. Los contenidos privados y ocultos no se envían nunca. Probado con una réplica, no con servicios reales. Véase [AI features](docs/integrations.md#ai-features) (en inglés).
- **Formas propias:** Sube dibujos SVG para ti o tu equipo y colócalos desde el panel de formas. Cada archivo se depura; el tablero recibe una copia.
- **Títulos:** Marca textos como título 1 a 5. Los usan el esquema, los lectores de pantalla, SVG, PowerPoint y los marcadores del PDF.
- **Bordes de celda:** Color y estilo de línea por celda, fila, columna o para toda la tabla.
- **Ajustes predefinidos de herramientas:** Guarda con un nombre los ajustes de lápiz, marcador, notas, formas y texto, y elige un tamaño de letra estándar.
- **Esquemas de colores para marcos:** Ocho esquemas recolorean un marco con sus notas, formas, textos y líneas, con vista previa y un solo paso para deshacer. Lo bloqueado no cambia.
- **Bloques de diseño:** Composiciones agrupadas y listas para usar, como línea de tiempo, comparación o cifras clave.
- **Conexiones en una lista:** Ctrl+. muestra adónde llevan las líneas de un elemento y salta allí, también para lectores de pantalla.
- **Insertar tableros en otras páginas:** Muestra un tablero o un solo marco en tu intranet, solo para ver y sin cuenta, con caducidad y revocable en cualquier momento. Desactivado por defecto; la administración indica los sitios permitidos.
- **Conferencia del tablero:** Añade la dirección de una videoconferencia o crea una sala con nombre aleatorio en tu propio servidor (por ejemplo, Jitsi). Se abre en una pestaña nueva, sin scripts externos y sin transmitir nombres. Desactivada por defecto.
- **Tableros en pantallas:** Abre `/display` en la pantalla de la sala de reuniones e introduce en el tablero el código que muestra. La pantalla no necesita cuenta, solo puede ver ese tablero y muestra únicamente lo que mostraría un tablero insertado. Limitado a 24 horas como máximo y se puede desconectar en cualquier momento. Desactivado por defecto.
- **Vistas previas de enlaces y contenido incrustado:** Las direcciones web pegadas se convierten en tarjetas con título, descripción e imagen; el contenido de los hosts que permita la administración, como vídeos, se abre en el propio tablero tras un clic. Ambas funciones están desactivadas por defecto.
- **Conexión con chats (webhooks):** Notificaciones a tu propio chat (Microsoft Teams, Slack, Matrix o JSON), canales
  de equipo para tableros de equipo nuevos y resúmenes de retros. Desactivado por defecto, con protección contra
  llamadas a la red interna.
- **Chat del tablero:** Mensajes permanentes por tablero en el panel lateral, con respuestas, reacciones, @menciones y contador de no leídos. Puede escribir quien pueda comentar, también los invitados; se puede desactivar en la administración.
- **API pública:** Scripts y otros programas leen y modifican tableros y elementos mediante `/api/v1` con tokens de acceso personales. Desactivada por defecto; guía: [docs/api.md](docs/api.md), descripción: [docs/openapi.yaml](docs/openapi.yaml).
- **Búsqueda en el contenido de los tableros:** El campo de búsqueda de la vista general también encuentra notas, textos, tarjetas, tablas y comentarios en todos los tableros accesibles y salta al lugar.
- **Seguir los cambios de un tablero:** Si se desea, la campana avisa de los cambios de otras personas mientras no estás, agrupados y con frecuencia de correo configurable.
- **Restaurar elementos eliminados:** Desde el historial de actividad se pueden devolver elementos eliminados a su lugar original mientras dure el plazo de la papelera.
- **Favoritos y etiquetas de tableros:** Marca tableros con una estrella y encuéntralos en una vista propia; asigna hasta 8 etiquetas a cada tablero y filtra la vista general por ellas.
- **Descripción, icono y estado:** Los tableros muestran de qué tratan y si son un borrador, están en revisión, aprobados, terminados u obsoletos; la vista general se puede filtrar por estado. Los marcos también pueden tener un estado.
- **Código QR para enlaces:** El diálogo de compartir muestra los enlaces del tablero, de invitado y de plantilla como código QR, generado en el navegador.
- **Niveles de confidencialidad:** La administración define niveles que marcan los tableros y pueden impedir el acceso por enlace, los invitados, la copia y las funciones de IA, también en accesos ya existentes. Las copias heredan el nivel.
- **Conservación legal:** La administración pone en conservación tableros o personas concretas. Mientras dure, no se elimina nada definitivamente en esos tableros, y un tablero se puede exportar con sumas de comprobación para una revisión. También se conserva el estado inicial; los estados intermedios posteriores, solo en las versiones.
- **Miembros externos del equipo:** Trabajan en los tableros del equipo, pero no ven a otros externos en listas ni sugerencias y no invitan a nadie a los tableros del equipo. Quien está a la vez en un tablero sigue siendo visible.
- **Novedades por tablero:** Una cronología con nuevos miembros, revisiones y mensajes de estado propios, para suscribirse y para imprimir como PDF.
- **Resumen de actividad:** Si se activa, la página de inicio muestra tableros nuevos, mensajes de estado y sesiones en curso en tableros compartidos, sin horas ni evaluación de personas. Desactivado de forma predeterminada.
- **Enlace de plantilla:** Quien tenga cuenta y el enlace obtiene, tras confirmar, su propia copia del tablero sin acceso al original. Con caducidad, revocable y desactivado por defecto.
- **Plantillas para áreas enteras:** Guarda una carpeta con hasta 30 tableros como una sola plantilla y vuelve a crearlos todos de una vez. Los enlaces entre los tableros llevan entonces a los nuevos.
- **Paquetes de plantillas:** Exporta tus plantillas como archivo e impórtalas en otra instalación. Los archivos se comprueban como cualquier subida, sin ningún servicio externo.
- **Aviso ante enlaces externos:** Si se desea, se muestra el destino real antes de abrir un sitio externo; la administración puede imponerlo. Desactivado por defecto.
- **Archivar tableros:** Los tableros archivados son de solo lectura para todos y desaparecen de las vistas normales; se pueden seguir leyendo, exportando y copiando, y el propietario puede recuperarlos en cualquier momento.
- **Limpiar tableros sin usar:** Si se desea, vibeboard pasa al archivo o a la papelera los tableros que nadie ha usado durante mucho tiempo. Los propietarios y copropietarios reciben antes un aviso y pueden conservarlos. Desactivado por defecto.
- **Contraseña para enlaces:** Protege el acceso por enlace y los enlaces de invitado con una contraseña adicional; la administración puede exigirla para los enlaces nuevos. Al cambiarla, pierden el acceso quienes entraron por el enlace.
- **Gestión compartida:** El propietario puede permitir que quienes editan gestionen a los participantes y decidir quién puede copiar y exportar el contenido (no es una protección técnica contra copia, ya que el navegador recibe el contenido para mostrarlo).
- **Copropietarios:** Varias personas pueden responder de un tablero; solo el propietario puede eliminarlo, transferirlo o nombrar copropietarios.
- **Cuota de almacenamiento:** La administración puede limitar cuánto ocupan los archivos, las imágenes y los mensajes de voz de los comentarios, las grabaciones y las plantillas de áreas de una cuenta; cada persona ve su propio uso en el perfil.
- **Reglas para compartir:** La administración fija el nivel máximo del acceso por enlace, finaliza los que nadie usa y elige el rol sugerido al invitar.
- **Enlaces de invitación a equipos:** Quienes administran un equipo crean enlaces con caducidad y un número máximo de incorporaciones. Se entra tras iniciar sesión y confirmar, siempre como miembro normal. Desactivado por defecto.
- **Equipos por dominio de correo:** La administración asigna dominios a un equipo; quien tiene una dirección confirmada de ese dominio pasa a ser miembro al iniciar sesión.

### Moderación
- **Permisos de moderación:** Bloquear la edición para los participantes, reservar el temporizador, la votación, la
  ronda de estimación y el modo privado a los moderadores, bloquear elementos individuales (p. ej., fondos de plantillas)
  para los participantes. Se pueden añadir más moderadores desde el menú del avatar. El servidor aplica todos los
  bloqueos.
- **Temporizador** para todos los participantes, con pausa, ampliación y tono de aviso
- **Votaciones** con un número de votos por persona ajustable; los votos permanecen ocultos hasta el final y después hay una lista de resultados
- **Votaciones acotadas:** a un marco y tipos de elemento, puntos o aprobar/rechazar, «He terminado», final automático, reabrir, resultado como imagen
- **Modo incógnito:** nadie ve quién está ni de quién son las aportaciones nuevas, si se quiere solo durante una votación; no hay anonimato frente a la administración del servidor
- **Destacar y ceder:** destacar un área para todos, ceder una presentación en curso a otra persona
- **Escala de acuerdo:** todos valoran una afirmación en una escala; hasta el resultado solo se ve el número de votos y después solo la distribución
- **Pegatinas interactivas y pilas de notas:** las pegatinas cambian de estado al hacer clic y los participantes cogen notas sueltas de una pila
- **Sonidos y lápiz:** música suave con el temporizador, sonidos cuando otros cambian algo, dibujar solo con lápiz (todo opcional)
- **Ronda de estimación** con tarjetas ocultas para una tarjeta o una cola de varias (progreso visible para todos, «Siguiente tarjeta»): baraja de Fibonacci, de tallas de camiseta o de horas;
  los valores permanecen ocultos hasta que se revelan. Después aparecen el promedio, la mediana y el rango, y el
  resultado se puede adoptar como story points.
- **Trabajo en grupos en marcos:** Reparte a las personas presentes en marcos, al azar o a mano. Cada una salta a su marco, con la vista retenida allí si se desea; al terminar, todas vuelven a donde estaban.
- **Modo de presentación**: los marcos se convierten en diapositivas (pantalla completa, teclas de flecha y espacio, entorno oculto)
- **Presentar para todos:** los participantes siguen las diapositivas automáticamente en una vista reducida, quien llega tarde se incorpora, y «Explorar por mi cuenta» y «Volver a seguir» dejan la elección en sus manos; lo que se está escribiendo no se interrumpe
- **Áreas ocultas:** Los moderadores tapan un marco; los participantes solo ven una cubierta hasta que se revela.
  Antes de eso el servidor no entrega el contenido.
- **Levantar la mano:** Todos los participantes, también lectores e invitados, pueden pedir la palabra; quienes moderan o presentan ven el orden, y quienes moderan pueden bajar manos.
- **Ocultar diapositivas:** La presentación y el PDF omiten los marcos ocultos; PowerPoint los recibe como diapositivas ocultas.
- **Notas del orador:** Notas por marco que solo ven quienes pueden editar el tablero; al presentar, una ventana aparte las muestra con la siguiente diapositiva y el tiempo.
- **Vista predeterminada:** Los propietarios eligen con qué se abre un tablero: lienzo, marco, kanban, cronología, matriz o esquema, opcionalmente en modo de enfoque solo con ese contenido. El enfoque es una forma de mostrar, no una protección de acceso.
- **Notas del tablero:** Panel lateral para texto con formato sobre todo el tablero, con referencias a elementos, edición conjunta e impresión en PDF.
- **Documentos en el tablero:** Textos largos con formato: títulos, listas, listas de tareas, citas, código y enlaces. En el tablero, una tarjeta muestra el título y el comienzo; el texto se abre en su propia vista con esquema, edición conjunta, importación y exportación de Markdown e impresión en PDF.
- **Copias sincronizadas:** Un elemento, una selección o un marco con su contenido aparece de nuevo en el mismo tablero o en otro. La copia sigue al original y se edita allí. Cada persona ve solo lo que puede abrir en el original; las demás ven un marcador neutro. «Desvincular» la convierte en elementos normales.

### Retrospectivas
- **Desarrollo guiado** (botón 🔁): Check-in → Repaso → Recopilar → Revelar → Agrupar → Votar → Debatir →
  Acciones → Cierre. En cada paso vibeboard configura las herramientas adecuadas (recopilación oculta y, si se desea,
  anónima, temporizador, votación sobre temas, debate, encuestas).
- **Grupos de temas:** Selecciona aportaciones → «Crear grupo de temas»; después se vota sobre temas.
- **Modo de debate:** Los temas en el orden de los votos, el actual aparece resaltado para todos, temporizador por tema
  y la pregunta «¿Seguimos debatiendo? 👍 ✋ 👎».
- **Aportaciones anónimas:** También después de revelar, sin nombres; no se guarda ninguno.
- **Encuestas rápidas:** Termómetro de ánimo, Fist of Five, ROTI, chequeo de salud del equipo, pregunta propia:
  anónimas, con evolución a lo largo de la serie de retros.
- **Actividades:** Nube de palabras, escala, clasificación conjunta, cuestionario con respuesta correcta y matriz 2×2: anónimas; si se
  desea, el resultado se coloca en el tablero como elementos editables.
- **Acciones con seguimiento:** Aportación → «Anotar como acción» (persona, vencimiento); aparece en «Mis tareas».
  «Crear siguiente retro» conserva la estructura; allí el repaso muestra las acciones abiertas de la última retro para
  marcarlas o transferirlas.
- **Resumen** en Markdown, PDF, por correo electrónico a las personas implicadas o al canal del equipo.
- **Ruleta y orden de intervención**: todos ven el mismo resultado.

### Trabajo de proyecto
- **Panel de tareas** por tablero:
  - Todas las tarjetas como lista, agrupadas por estado, con sumas de story points.
  - Filtros «Abierto», «Asignado a mí», «Vencida»; un clic salta a la tarjeta.
- **Mis tareas** en la página de inicio: todas las tarjetas que me están asignadas en todos mis tableros, ordenadas por vencimiento.
- **Avisos de asignación y recordatorios:** Quien es asignado en una tarjeta o en la columna de personas de una tabla lo sabe por la campana y por correo. Una vez al día vibeboard recuerda las tarjetas, los comentarios asignados y las filas de tablas que vencen pronto; la antelación se elige en el perfil.
- **Varios responsables:** Hasta tres personas por tarjeta; aparece en «Mis tareas» de todas ellas.
- **Historial de versiones:**
  - Guardar versiones, versiones automáticas cada 30 minutos durante la edición.
  - Reproducir las versiones guardadas a cámara rápida (de 1× a 4×) y copiar elementos de una versión antigua al tablero actual.
  - Restaurar versiones anteriores (la actual se guarda antes) o abrirlas como copia.
- **Importar tarjetas** desde CSV, Excel, Jira o Azure DevOps:
  - Se reconocen columnas como Summary, Assignee, Status, Due Date, Story Points, Priority, Labels.
  - Opcionalmente las tarjetas se ordenan como columnas kanban según el estado.
- **Enlaces directos** a elementos individuales: `/board/<id>#el=<elementId>`

### Revisión y tareas
- **Revisar documentos en el tablero:** Coloca todas las páginas de un PDF como marco y comenta o dibuja sobre ellas. Los archivos de Office funcionan con el conversor opcional.
- **Revisiones:** Presenta marcos y archivos a personas revisoras. Basta con el rol de comentar, los cambios invalidan una aprobación y el estado se muestra en el elemento. Las revisiones abiertas aparecen en «Por revisar» dentro de «Mis tareas» y cada ronda se conserva con sus motivos. Además, «Aceptar con cambios», bloqueo opcional del contenido hasta la decisión, un recordatorio al vencer el plazo y el marco aprobado en PDF.
- **Kanban, cronología y matriz:** Otras vistas de las mismas tarjetas, también sin ratón. Cada columna tiene un «+» para añadir rápido y muestra su total de story points; «Bloqueada por» enlaza tarjetas, con flechas en la cronología. Todas las vistas agrupan y filtran por estado, persona, prioridad y campos propios; Kanban ofrece además filas, y la matriz ordena por dos propiedades, por ejemplo equipo y sprint.
- **Organigrama:** A partir de texto con sangría o de un archivo CSV con nombre, rol y responsable; se ordena solo y se puede reorganizar y contraer como un mapa mental.
- **Campos de tarjeta propios:** Cada tablero puede definir sus campos (texto, número, fecha, selección), mostrarlos en la tarjeta y agrupar el kanban por un campo de selección. La búsqueda, el CSV y la API los incluyen.
- **Entrada rápida de tarjetas:** Con la herramienta de tarjeta escribes el título directamente en la tarjeta; los detalles están en «Editar tarjeta».
- **En el móvil:** «Seleccionar varios» para la selección múltiple táctil; los avisos se pliegan para los participantes y los mensajes aparecen arriba.
- **Jira y Azure DevOps:** Tarjetas y tickets sincronizados en ambas direcciones.
- **Diseño automático y carriles:** Ordena elementos conectados o mapas mentales con un clic.
- **Gráficos a partir de tablas:** Barras, líneas y circular, que siguen a la tabla.
- **Celdas combinadas:** Títulos que abarcan varias columnas o filas; al combinar no se pierde contenido.
- **Convertir y ordenar:** Convertir notas, formas, textos y tarjetas entre sí o en marcos, rodear la selección con un marco, limitar la selección a un tipo de elemento, insertar formas en líneas, selección con lazo, ampliar una zona, vaciar el contenido de varios elementos, radio de esquinas en rectángulos, trazos rectos con Mayús.
- **Color de fondo del tablero:** Un color para todos, con cuadrícula y texto a juego, también en exportaciones, presentaciones e incrustaciones.
- **Imágenes y bocetos:** Bordes, esquinas redondeadas y círculo, recorte, extraer una parte como copia, sustituir, escalar al tamaño original; presión del lápiz y bocetos convertidos en formas.

Más información: [docs/integrations.md](docs/integrations.md) (en inglés).

### Exportación e importación
- PNG (todo el tablero o la selección) y SVG
- Marcos seleccionados por separado como PDF o PNG
- PowerPoint: una diapositiva por marco con texto y formas editables y el título del marco en el campo de título
- Dibujo de Visio (`.vsdx`) de todo el tablero con formas, líneas, textos y tablas editables; abierto en LibreOffice Draw, sin probar en Visio
- Archivo BPMN 2.0 (`.bpmn`) del tablero, de los marcos elegidos o de la selección, con la disposición; un diálogo indica lo que BPMN no puede expresar. Comprobado con el esquema BPMN, sin probar en otros programas
- Importación desde draw.io, PowerPoint y Visio (`.vsdx`): formas, textos, conectores y páginas como marcos; un diálogo indica lo que no se pudo conservar. Probado con archivos creados según el formato, no con archivos del propio Visio
- Archivo PDF con una página de imagen por marco en el orden y tamaño del marco, títulos como marcadores, generado en el navegador; «Imprimir a PDF» mantiene el texto seleccionable
- Archivo JSON con todos los elementos; importación al tablero o como tablero nuevo. No contiene archivos adjuntos, imágenes ni mensajes de voz de los comentarios, ni notas del orador; vibeboard indica lo que falta. Para una copia de seguridad completa, haz una copia de la base de datos
- Tarjetas desde CSV/tablas, diagramas a partir de texto (véase arriba)
- Tablas desde archivos de Excel (.xlsx), OpenDocument (.ods) y CSV
- Resultados de votación como CSV o como tabla en el tablero
- CSV: tablero, selección o una sola tabla, con protección contra la inyección de fórmulas
- Copiar la selección al portapapeles como imagen o texto sin formato

### Resumen
- Navegación a la izquierda: «+ Tablero nuevo», Inicio, Mis tareas, todos los tableros / propios / compartidos,
  carpetas propias, equipos (con carpetas como filtro); a la derecha solo aparece la vista elegida
- Inicio: barra de plantillas plegable, aviso de tareas por vencer, tableros editados recientemente
- Tableros propios y compartidos con imágenes en miniatura
- Búsqueda, ordenación, compartir, renombrar, duplicar, eliminar, salir de un tablero
- Tarjetas o lista, ordenadas por último cambio, creación, nombre o última visita; la elección se guarda en la cuenta
- Seleccionar varios tableros y moverlos, etiquetarlos, descargarlos, archivarlos o eliminarlos juntos; duplicar una carpeta con sus tableros
- **Papelera:** Los tableros eliminados se pueden restaurar durante 30 días (ajustable); después se eliminan definitivamente. Se pueden seleccionar varios o todos para restaurarlos o eliminarlos juntos.
- Tablero nuevo directamente desde una plantilla, también desde **plantillas propias** (guardar un tablero o una
  selección como plantilla personal o de equipo)
- **Aplicación instalable (PWA):** se puede usar en su propia ventana desde el navegador con «Instalar app» (menú de la cuenta)
- «Mis tareas» de todos los tableros (tarjetas y comentarios asignados)
- Campana con notificaciones
- Transferir la propiedad de un tablero a un miembro o a una persona de tus equipos; la persona anterior sigue como editora.
- Solicitar acceso: quien abre con sesión iniciada un tablero sin permiso puede pedir acceso al propietario (con el rol deseado y un mensaje); quienes solo ven o comentan pueden pedir más permisos. El propietario acepta o rechaza en el diálogo de compartir. Se puede desactivar en la administración.

---

## Plantillas

| Categoría | Plantillas |
|-----------|----------|
| Brainstorming | Brainstorming, Mapa mental, Seis perspectivas, Crazy 8s, Pros y contras |
| Reuniones y retros | Start · Stop · Continue, Mad · Sad · Glad, 4L, velero, estrella de mar, DAKI, retro de cronología, globo aerostático, coche de carreras, Ronda de temas abiertos, Radar del equipo, Daily Stand-up, Check-in / Icebreaker |
| Ágil y proyectos | Kanban, Matriz de Eisenhower, Matriz impacto/esfuerzo, Project Canvas, Roadmap de producto, Línea de tiempo, Diagrama de Gantt, User Story Map, Planificador semanal |
| Estrategia | Análisis FODA, Mapa de stakeholders, Business Model Canvas¹, Lean Canvas¹, Planificación de OKR, Matriz de decisión |
| Diseño y UX | Customer Journey Map, Empathy Map, User Persona, Moodboard, Wireframe |
| Desarrollo de software | Planificación del sprint, Kanban de desarrollo con límites WIP, Definition of Ready y Done, Arquitectura (contexto C4), Diagrama ER, Event Storming, Triaje de bugs, Matriz de deuda técnica, Planificación de releases, Diseño de API, Decisión de arquitectura (ADR) |
| UML | Diagrama de clases, Diagrama de casos de uso, Diagrama de actividades, Diagrama de estados, Diagrama de componentes, Diagrama de despliegue, Diagrama de secuencia |
| Gestión de proyectos | Kick-off del proyecto, Matriz de riesgos, Registro RAID, Estado del proyecto, Plan de hitos, Matriz RACI, Planificación entre equipos, Lecciones aprendidas |
| Gestión de servicios de TI | Postmortem de incidente, Centro de situación de incidente mayor, Análisis de problemas (es / no es), Solicitud de cambio y CAB, Service Blueprint, SIPOC, Análisis del flujo de valor, Catálogo de servicios, Traspaso de guardia, Runbook, Revisión de SLA / servicio, Modelo de procesos (BPMN): incidencia |
| Infraestructura de TI | Plano de red, Ocupación de racks, Plataforma de contenedores (clúster) |
| Diagramas | Diagrama de flujo, Organigrama, Ishikawa (espina de pescado), Método de los 5 porqués |

¹ Adaptación de una obra bajo CC BY-SA 3.0, véase [Licencia](#licencia).

---

## Instalación

### Con Docker (recomendado)

```bash
git clone https://github.com/laserrapt0r/vibeboard.git
cd vibeboard
cp .env.example .env            # poner POSTGRES_PASSWORD con una contraseña larga y aleatoria
docker compose up -d --build    # inicia PostgreSQL, ClamAV y vibeboard
```

Después, vibeboard está disponible en http://localhost:3000. El puerto lo define `PORT` en el `.env`.

Así se continúa:
1. En el primer acceso se abre el registro. **La primera cuenta se convierte automáticamente en administrador.**
2. En **Administración → Servidor de correo** introduce el acceso SMTP. Solo después podrán registrarse otras personas,
   porque cada registro necesita una confirmación por correo electrónico.
3. En **Administración → General** introduce la dirección pública si se accede a vibeboard mediante un nombre de dominio.
4. Recomendado: configura el inicio de sesión en dos pasos en el perfil, en «Seguridad y dispositivos».

Como alternativa, `ADMIN_EMAIL`, `ADMIN_PASSWORD` y, opcionalmente, `ADMIN_NAME` en el `.env` crean el administrador al
arrancar (se inicia sesión con la dirección de correo electrónico).

ClamAV necesita unos 1,5 GB de memoria. En el primer arranque descarga las firmas de virus durante unos minutos;
hasta entonces las cargas se rechazan con un aviso.

Comandos útiles:

```bash
docker compose logs -f app                                        # registro
docker compose down                                               # detener (los datos se conservan)
docker compose exec -T db pg_dump -U vibeboard vibeboard > backup.sql  # copia de seguridad de la base de datos
docker compose --profile mailtest up -d                           # además, servidor de correo de prueba (Mailpit)
```

Con el perfil `mailtest` introduces en la administración el servidor SMTP `mailpit`, el puerto `1025` y el cifrado
«ninguno». Todos los correos aparecen entonces en http://localhost:8025, accesible solo desde el equipo donde se ejecuta Docker.

La base de datos incluida funciona con un usuario que tiene todos los permisos sobre ese servidor PostgreSQL. Su puerto no está
publicado, así que solo la aplicación accede a ella. En un servidor compartido o ya existente, crea un usuario propio que solo
sea propietario de la base de datos de vibeboard.

### Sin Docker

Requisitos: Node.js ≥ 20.15, PostgreSQL ≥ 13, ClamAV (`clamd`) para las cargas y `pg_dump` para las copias de seguridad previas a las actualizaciones.

```bash
npm ci
DATABASE_URL=postgres://benutzer:kennwort@localhost:5432/vibeboard \
CLAMAV_HOST=127.0.0.1 BACKUP_DIR=/var/backups/vibeboard node server.js
```

Las tablas se crean y migran automáticamente al arrancar.

---

### En Kubernetes

Hay un [chart de Helm](deploy/helm/README.md) y manifiestos en [deploy/kubernetes](deploy/kubernetes/README.md). La aplicación debe ejecutarse con exactamente una réplica.

## Configuración

Variables de entorno (con Docker, en el `.env`). ¹ Fijado en el contenedor: con Docker, una entrada en el `.env` no tiene efecto; usa un
`docker-compose.override.yml` ([ejemplo](docs/authentication.md#certificates-from-your-own-ca)):

| Variable | Valor por defecto | Significado |
|----------|----------|-----------|
| `PORT` | `3000` | Puerto HTTP |
| `HOST` ¹ | `0.0.0.0` | Dirección de enlace |
| `POSTGRES_PASSWORD` | – (obligatoria) | Contraseña de la base de datos en la configuración con Docker |
| `POSTGRES_DB`, `POSTGRES_USER` | `vibeboard` | Nombre y usuario de la base de datos en la configuración con Docker |
| `DATABASE_URL` | `postgres://vibeboard:vibeboard@localhost:5432/vibeboard` | Conexión a la base de datos sin Docker (alternativamente `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGPORT`) |
| `PUBLIC_URL` | – | Dirección pública para los enlaces de los correos, p. ej., `https://board.example.de` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | – | Crea este administrador en la configuración inicial, solo si aún no hay ningún administrador activo ni ninguna cuenta con esa dirección (`ADMIN_USERNAME` se sigue aceptando como nombre) |
| `TRUST_PROXY` | `0` | Proxy inverso delante: `1` (un proxy), `2` … (varios en serie) o una lista de direcciones/redes de proxy, p. ej., `127.0.0.1, 172.16.0.0/12`. Entonces evalúa `X-Forwarded-For` y `X-Forwarded-Proto`; véase «Direcciones IP reales» |
| `CLAMAV_HOST`, `CLAMAV_PORT` | `clamav`, `3310` (Docker) | Servicio clamd para el análisis antivirus; vacío = sin analizador |
| `CLAMAV_TIMEOUT` | `30000` | Espera máxima al analizador por archivo, en milisegundos |
| `BLOCKED_NETWORKS` | – | Redes propias con direcciones públicas que la vista previa de enlaces, la inserción desde direcciones web y los webhooks nunca deben consultar, separadas por comas; las redes privadas siempre están bloqueadas, para los webhooks solo mientras la administración no permita destinos internos (al permitirlos, esta lista tampoco rige para los webhooks) |
| `CREDENTIALS_KEY` | – | Cifra en la base de datos las credenciales de otros servicios (servidor de correo, LDAP, Keycloak, búsqueda de imágenes, servicio de IA, Jira y Azure DevOps, webhooks, Nextcloud y WebDAV); al menos 32 caracteres aleatorios (`openssl rand -hex 32`). Sin ella, se guardan sin cifrar y los archivos de Nextcloud y WebDAV quedan desactivados. No está en la base de datos ni en sus copias: guárdala por separado. Véase [Encrypted credentials](docs/integrations.md#encrypted-credentials) (en inglés) |
| `CREDENTIALS_KEY_OLD` | – | Solo al cambiar la clave: la `CREDENTIALS_KEY` anterior |
| `OFFICE_CONVERTER_URL` | – | Servicio Gotenberg para archivos de Office, véase [integraciones](docs/integrations.md) |
| `KRB5_KTNAME` ¹ | `/etc/krb5.keytab` | Keytab para Kerberos, véase [inicio de sesión](docs/authentication.md) |
| `BACKUP_DIR` ¹ | `/backups` (Docker) | Directorio para las copias de seguridad previas a las actualizaciones de la base de datos; vacío = sin copia |
| `BACKUP_KEEP` | `10` | Número de actualizaciones cuyas copias de seguridad se conservan |
| `APP_MEMORY_LIMIT` | `0` | Límite de memoria del contenedor de la aplicación, p. ej., `2g` (`0` = ninguno, solo Docker Compose). De él dependen también los límites para solicitudes grandes simultáneas. 1 GB basta para archivos de hasta 100 MB; para archivos mayores es mejor 2 GB |
| `DB_MEMORY_LIMIT`, `CLAMAV_MEMORY_LIMIT`, `GOTENBERG_MEMORY_LIMIT` | `0`, `4g`, `3g` | Lo mismo para la base de datos, el antivirus y el servicio de conversión (solo Docker Compose) |
| `APP_NODE_OPTIONS` | – | Opciones de Node.js, p. ej. `--max-old-space-size=3072` (solo Docker Compose; en otro caso `NODE_OPTIONS`) |
| `BOARD_CACHE_MB` | 40 % de la memoria de Node.js | Memoria para los tableros cargados en MB; por encima se descargan antes los que no se usan |
| `DB_POOL_SIZE` | `10` | Conexiones a la base de datos |
| `DB_STATEMENT_TIMEOUT` | `600` | Duración máxima de una consulta en segundos, `0` = sin límite; las migraciones, las copias de seguridad y la limpieza quedan exentas |
| `BACKUP_BEFORE_UPGRADE` | `1` | `0` omite la copia de seguridad (no recomendado) |
| `ALLOW_DOWNGRADE` | `0` | `1` permite arrancar una versión anterior sobre una base de datos más reciente (no recomendado) |
| `LOG_LEVEL` | `info` | Nivel de registro: `trace`, `debug`, `info`, `warn`, `error`, `fatal`, `silent`; se puede cambiar en tiempo de ejecución en la administración |
| `LOG_FORMAT` | `text` | `text` (legible) o `json` (una línea JSON por entrada, p. ej., para Loki, Elasticsearch, Graylog) |
| `DATA_DIR` ¹ | `./data` | Carpeta con tableros JSON de una versión anterior basada en archivos, para una importación única |

Docker no limita los registros de los contenedores si no se configura. Puedes fijar un límite para todos los contenedores en `/etc/docker/daemon.json` o por servicio en tu propio `docker-compose.override.yml` (ejemplo al principio de `docker-compose.yml`). vibeboard no impone nada aquí, así que se mantiene el controlador de registros que ya tengas configurado.

Todos los demás ajustes los haces en la administración.

---

## Cuentas e inicio de sesión

- **Inicio de sesión con la dirección de correo electrónico.** El nombre es solo un nombre para mostrar: puede contener
  espacios, no tiene que ser único y se puede cambiar en cualquier momento en el perfil. Las cuentas antiguas sin
  dirección de correo electrónico pueden iniciar sesión provisionalmente con su nombre (solo si es único) y en la
  página de inicio se les pide que añadan una dirección.
- **Registro** con nombre, dirección de correo electrónico y contraseña.
  - La cuenta solo se activa cuando se ha abierto el **enlace de confirmación** del correo (válido durante 48 horas).
  - El correo de confirmación se puede volver a solicitar en la página de inicio de sesión.
  - Las cuentas que nunca se confirmaron se eliminan automáticamente a los 14 días.
- **Las direcciones de correo desechables** están bloqueadas: una lista con unos 10 000 proveedores conocidos,
  subdominios incluidos. Además, el administrador puede bloquear dominios propios o permitir solo determinados
  dominios, p. ej., el dominio de la empresa.
- **Modo de registro:**
  - *abierto*: Tras la confirmación por correo electrónico la cuenta está activa.
  - *con aprobación*: Tras la confirmación, un administrador activa la cuenta. Se informa a los administradores por correo electrónico.
  - *cerrado*: Solo los administradores crean cuentas o invitan por correo electrónico.
- **Reglas de contraseña** según NIST SP 800-63B:
  - Longitud mínima de 12 caracteres (ajustable)
  - Se rechazan las 10 000 contraseñas más frecuentes, palabras conocidas con cifras añadidas, secuencias de teclado,
    repeticiones y contraseñas que contengan el nombre o la dirección de correo electrónico.
  - Opcionalmente, además, la comparación con «Have I Been Pwned» (k-anonimato).
  - Un indicador de seguridad ayuda a elegir. A propósito no se exigen caracteres especiales.
- **Inicio de sesión en dos pasos (TOTP):**
  - Configuración mediante código QR con cualquier aplicación de autenticación habitual
  - 10 códigos de recuperación para emergencias
  - Obligatorio, si se desea, para los administradores o para todas las cuentas que inician sesión con contraseña
- **Contraseña olvidada** mediante un enlace por correo electrónico (válido durante una hora).
- **Perfil:**
  - Nombre para mostrar y color
  - Dirección de correo electrónico; una dirección nueva solo se adopta tras la confirmación y la antigua recibe un aviso
  - Cambiar la contraseña; en ese momento se cierra la sesión en los demás dispositivos
- **Seguridad y dispositivos:** Resumen de todos los dispositivos con sesión iniciada y su última actividad. Se puede cerrar
  la sesión de uno solo o de todos los demás dispositivos.
- **Notificaciones** por correo electrónico ante cambios relevantes para la seguridad: contraseña cambiada, dirección de
  correo electrónico cambiada, inicio de sesión en dos pasos activado o desactivado, intento de registro con una
  dirección ya utilizada.

### Inicio de sesión externo

Además de las cuentas locales, vibeboard puede usar **Keycloak**, **SAML**, **LDAP/Active Directory** e **inicio de sesión único con Kerberos**, y las cuentas pueden gestionarse mediante **SCIM**. Todo es opcional y se configura en *Administración → Inicio de sesión*; LDAP viene predefinido para Active Directory. Pueden estar activos varios métodos a la vez, y los administradores locales conservan siempre un acceso de emergencia. Configuración: [docs/authentication.md](docs/authentication.md) (en inglés).

## Permisos en los tableros

- Los tableros pertenecen a la persona que los creó. El propietario puede
  - invitar a personas como *editores*, *comentaristas* o *lectores*, opcionalmente con un correo de invitación. Se
    invita mediante la **dirección de correo electrónico exacta** o desde la lista de personas con las que se está en
    un equipo. A propósito no hay búsqueda entre todas las cuentas: así nadie puede consultar los usuarios de la
    instalación. Si no existe ninguna cuenta para la dirección, vibeboard ofrece, tras una confirmación, un correo de
    invitación (válido durante 30 días; solo si el registro está abierto y hay un servidor de correo configurado).
  - compartir el enlace con todos los usuarios con sesión iniciada para *ver*, *comentar* o *editar*,
  - asignar el tablero a un **equipo**: todos los miembros reciben entonces el rol elegido,
  - crear **enlaces de invitado** para personas sin cuenta (solo si un administrador ha activado el acceso de invitados),
  - gestionar miembros, renombrar el tablero y eliminarlo.
- Los **lectores** ven el tablero en vivo y pueden votar, estimar, enviar reacciones y usar el chat del cursor y el
  puntero láser. El historial de versiones solo lo ven quienes editan.
- Los **comentaristas** pueden además comentar, asignar y resolver comentarios, y grabar recorridos.
- Los **invitados con «Aportaciones»** (desactivado por defecto) también pueden crear notas y editar, mover y eliminar las suyas,
  hasta un número fijado por invitado. Todo lo demás es de solo lectura para ellos. Qué pertenece a un invitado lo decide el servidor.
- Si un rol procede de varias fuentes (pertenencia, equipo, espacio de trabajo, enlace), cuenta el más alto. Los cambios de permisos surten
  efecto de inmediato.
- Los **invitados** ven exclusivamente el tablero de su enlace: ni página de inicio, ni otros tableros, ni funciones
  de perfil o de equipo. Cuando el enlace caduca o se bloquea, se eliminan sus accesos; sus aportaciones se
  conservan con su nombre.
- Los **administradores** tienen acceso a todos los tableros.

## Administración

En `/admin`, solo para administradores:

- **Resumen:**
  - Usuarios, proporción con inicio de sesión en dos pasos, cuentas sin confirmar
  - inicios de sesión fallidos en las últimas 24 horas
  - Tableros, conexiones activas, tamaño de la base de datos
  - Avisos sobre aprobaciones pendientes y ajustes que faltan
  - **Métricas del sistema**, actualizadas cada 5 segundos, con historial de los últimos 10 minutos:
    - Uso de CPU de vibeboard y del host, carga del sistema
    - Memoria de vibeboard y del contenedor o del host
    - Tiempo de respuesta del bucle de eventos
    - espacio libre en disco para la aplicación y las copias de seguridad
    - Conexiones a la base de datos y tasa de aciertos de la caché
    - Conexiones en tiempo real, tiempo de actividad, versión de Node.js
    - Los mosaicos con cuellos de botella se resaltan en rojo.
- **Gestión de usuarios:**
  - Búsqueda y filtros (pendientes, sin confirmar, desactivados, administradores, sin dos pasos)
  - Crear usuarios, preferiblemente mediante un correo de invitación, para que la persona establezca ella misma su contraseña
  - editar, activar, desactivar, conceder derechos de administrador
  - Reenviar el correo de confirmación o confirmar el correo electrónico manualmente
  - Generar un enlace de contraseña, restablecer los dos pasos, cerrar todas las sesiones
  - eliminar, transfiriendo los tableros o eliminándolos también; el último administrador está protegido
- **Tableros:** todos los tableros con propietario, miembros y recurso compartido; cambiar el propietario, mover a la papelera, restaurar desde ella o eliminar definitivamente
- **Espacios de trabajo:** todos los espacios de trabajo con quienes los administran y el número de miembros y tableros; abrir y administrar cualquiera
- **General:** Nombre de la instancia, dirección pública, modo de registro
- **Seguridad:** Longitud mínima de la contraseña, comparación con «Have I Been Pwned», direcciones desechables,
  dominios bloqueados o permitidos, obligatoriedad de los dos pasos para administradores o para todas las cuentas con contraseña, cierre de sesión por inactividad (desactivado por defecto)
- **Colaboración:** Correos por menciones, enlaces de invitación a equipos (desactivados por defecto), equipos por dominio de correo, acceso de invitados (desactivado por defecto) y su validez máxima, el nivel de invitado «Aportaciones» (desactivado por defecto) y su límite de notas, quién puede
  crear equipos y espacios de trabajo, permitir grabaciones y su duración máxima, imagen de la cámara en las grabaciones (desactivada por defecto), archivos adjuntos y tamaño máximo de archivo, audio y vídeo (activados por defecto) y su tamaño máximo, mensajes de voz en comentarios (desactivados por defecto) y su duración máxima, conservación en la
  papelera, webhooks (desactivados por defecto) y si se permiten destinos internos de webhooks, vistas previas de enlaces
  e inserción desde direcciones web (desactivadas por defecto), formas propias de personas y equipos (activadas por defecto), búsqueda de imágenes (desactivada por defecto, requiere una clave propia), archivos de Nextcloud y WebDAV y funciones de IA (ambos desactivados por defecto, en «Integraciones») y hosts cuyo contenido se puede incrustar (ninguno por defecto),
  inserción de tableros en otros sitios (desactivada por defecto), tableros en pantallas (desactivado por defecto), conferencias (desactivadas por defecto) y la regla de limpieza de tableros sin usar con vista previa (desactivada por defecto)
- **Conservación legal:** Poner tableros o personas en conservación, levantarla y exportar un tablero para una revisión. La exportación incluye también contenido privado y oculto que la administración no ve de otro modo, y queda en el registro de seguridad. Así, cualquier administrador puede leer por completo cualquier tablero; el control es el registro de seguridad. Tras levantar la conservación, los propietarios pueden eliminar definitivamente el tablero de inmediato: el plazo de 7 días solo frena la limpieza automática
- **Servidor de correo:** Host SMTP, puerto, cifrado (STARTTLS, SSL/TLS, ninguno), inicio de sesión, remitente,
  comprobación del certificado; correo de prueba también antes de guardar
- **Diseño y plantillas:** logotipo, color de la cabecera, texto de bienvenida y enlace de ayuda propio, colores de acento y de paleta, plantillas centrales, paquetes de formas disponibles y paquetes de formas propios (importar plantillas de Visio, SVG o ZIP con vista previa, renombrar, ampliar, eliminar)
- **Aviso legal:** Editar y publicar el aviso legal y la política de privacidad (véase más abajo)
- **Anuncios:** avisos breves para todos o para algunos equipos, por ejemplo antes de un mantenimiento, con inicio y fin; aparecen en la página de inicio y en los tableros abiertos
- **Registro:** Registro de seguridad de los últimos 12 meses con búsqueda, periodo y filtro de varios eventos, también como archivo CSV. Contiene
  - inicios de sesión e intentos fallidos,
  - cambios de contraseña, de correo electrónico y de dos pasos,
  - acciones de administración con dirección IP.

### Aviso legal y política de privacidad

- En **Administración → Aviso legal** se mantienen y publican ambos textos. El editor admite formato sencillo
  (títulos, párrafos, listas, negrita, cursiva, enlaces) y muestra una vista previa en vivo.
- **Plantillas** para insertar:
  - un aviso legal conforme al § 5 DDG
  - una política de privacidad adaptada al tratamiento de datos real de vibeboard (cuenta, contenido de los
    tableros, cookie de sesión, registro de seguridad, correos electrónicos, opcionalmente Pwned Passwords, derechos de los interesados)

  Los marcadores de posición están entre [corchetes]. Las plantillas no sustituyen el asesoramiento jurídico.
- Las páginas `/impressum` y `/datenschutz` son accesibles **sin iniciar sesión**.
- Están enlazadas en la página de inicio de sesión y de registro, en el resumen de tableros, en el menú de cuenta de los
  tableros y en la administración.
- Los textos vacíos no se publican; sus enlaces desaparecen entonces automáticamente.
- Los textos se muestran sin HTML. El marcado introducido aparece como texto sin formato; los enlaces solo se permiten con http(s),
  mailto y tel.

---

## Accesibilidad

Fuera del lienzo, vibeboard aspira a WCAG 2.2 AA en los temas claro y oscuro: diálogos y menús totalmente manejables con el teclado, foco visible, enlaces de salto, avisos para lectores de pantalla y movimiento reducido. En un tablero, la *Lista de elementos* ofrece el contenido como texto; un elemento elegido se mueve con las flechas. Dibujar y colocar libremente en el lienzo sigue siendo visual. Las comprobaciones automáticas con axe-core se superan, pero falta una prueba con lectores de pantalla reales.

## Idiomas

La interfaz, las plantillas, los mensajes de error y los correos electrónicos están disponibles en inglés, alemán, español y francés.

- El idioma sigue los ajustes del navegador (primer idioma compatible); si no, se aplica el inglés. No hay una
  selección propia en la aplicación.
- Los correos se envían en el último idioma utilizado por la persona destinataria; las invitaciones a direcciones sin
  cuenta, en el idioma de la persona que invita.
- Las plantillas se crean en el idioma de la persona que las inserta; el contenido de los tableros no se traduce.
- Las plantillas del aviso legal y de la política de privacidad están en alemán porque se refieren a la legislación
  alemana. El operador es responsable de estos textos y los introduce él mismo en Administración → Aviso legal.
- Los diccionarios están en `public/i18n/`; `npm run check:i18n` los comprueba. El idioma de origen en el código es el alemán.
  Los documentos de requisitos de `docs/anforderungen/` están en alemán.

## Protección antivirus para las cargas

- **Qué se comprueba:** Cada archivo subido, antes de guardarse o de distribuirse a otras personas:
  - Imágenes mediante carga, arrastrar y soltar o portapapeles
  - Imágenes de tableros importados
  - Imágenes en miniatura
  - Archivos adjuntos, imágenes y mensajes de voz en comentarios, fotos de perfil, pistas de audio e imágenes de paquetes de plantillas
  - Archivos SVG para los paquetes de formas de la administración y para formas propias, plantillas de Visio en su forma original
- **Cómo se comprueba:**
  - Con ClamAV mediante el protocolo clamd. En la configuración con Docker, ClamAV se ejecuta como servicio propio y
    actualiza sus firmas por sí mismo varias veces al día (`freshclam`).
  - Además, el contenido del archivo debe corresponder al tipo de imagen indicado (PNG, JPEG, GIF, WebP, SVG).
- **Si se detecta algo:**
  - El archivo no se guarda y se retira de nuevo de la persona que lo subió; esta ve un mensaje con el
    nombre de la detección.
  - El suceso queda en el registro de seguridad.
- **Sin analizador:**
  - Si no hay ningún analizador configurado o no está accesible, las cargas se rechazan por defecto. Ambas cosas se
    pueden ajustar en la administración, en «Seguridad».
- **Registro:** Cada resultado de comprobación consta en el registro de la aplicación (`[uploads]`, con resultado, tipo de
  archivo, tamaño, hash corto, duración e ID de usuario; nunca el contenido). Las detecciones, los tipos de archivo
  rechazados y los archivos aceptados sin comprobar por una caída del analizador constan además en el registro de seguridad.
- **En la administración:** El estado y la situación de las firmas aparecen en el resumen, junto con las cargas bloqueadas
  y las aceptadas sin comprobar de los últimos 30 días. Si las firmas tienen más de tres días, aparece una advertencia.

## Versiones y actualizaciones

- **Números de versión:** vibeboard sigue el [versionado semántico](https://semver.org/lang/es/). La versión figura en
  `package.json` y todos los cambios en el [CHANGELOG](CHANGELOG.md).
- **Actualización automática al arrancar:** Cuando se inicia una versión nueva, esta actualiza la base de datos por sí
  misma, incluso a lo largo de varias versiones:
  1. Un bloqueo de la base de datos impide actualizaciones paralelas de varias instancias.
  2. Si hay migraciones pendientes, primero se crea una **copia de seguridad** con `pg_dump` (Docker: volumen `backups`,
     se conservan las de las últimas 10 actualizaciones). Si falla, la base de datos permanece sin cambios y el arranque se interrumpe.
  3. Las migraciones se ejecutan una tras otra, cada una en su propia transacción; un error se revierte por
     completo.
  4. La versión, la anterior y la copia de seguridad se registran en el historial de versiones (Administración → Resumen).
- **Protección contra la reversión:** Una versión anterior no arranca sobre una base de datos que ya ha usado una más reciente.
- **Los tableros abiertos** reciben tras una actualización el aviso «Recargar».
- **Actualización en la configuración con Docker:** `git pull && docker compose up -d --build`.
- **Restaurar una copia de seguridad** sustituye todo lo que hay ahora en la base de datos. Haz antes una copia del estado actual si
  aún lo necesitas.

  ```bash
  docker compose stop app
  docker compose run --rm app node lib/restore.js                            # ver las copias previas a actualizaciones
  docker compose run --rm app node lib/restore.js FILE.dump                  # restaurar una de ellas
  docker compose run --rm -T app node lib/restore.js - < backup.sql          # o una copia propia
  docker compose up -d                                                       # iniciar de nuevo, salvo para volver a una versión anterior
  ```

  Después, todas las personas vuelven a iniciar sesión. Lo demás queda como en la copia: revisa las cuentas bloqueadas, las contraseñas y roles
  cambiados y los accesos compartidos, tokens y enlaces de invitados revocados desde entonces.
  Sirven los dos formatos de `pg_dump`. Si el archivo está incompleto o falla un paso, la base de datos queda como estaba.
  El estado antiguo y el nuevo ocupan espacio en disco a la vez. Para volver a una versión anterior, restaura primero la copia con la
  nueva y después inicia en su lugar la anterior
  (`git checkout` y luego `docker compose up -d --build`). Kubernetes: véase [deploy/](deploy/).
  Las versiones anteriores a la 4.50.0 no pueden leer credenciales cifradas: para volver atrás, restaura la copia anterior a la
  actualización. Esa copia contiene las credenciales sin cifrar.

---

## Registro

- **Niveles** según el esquema habitual:

  | Nivel | Contenido |
  |---|---|
  | `fatal` | Errores que ponen fin al funcionamiento (p. ej., fallo al arrancar) |
  | `error` | Errores que alguien debería corregir (p. ej., envío de correo, guardado, errores inesperados del servidor con stacktrace) |
  | `warn` | Anomalías sin caída (p. ej., actualización sin copia de seguridad, cargas rechazadas, solicitudes lentas de más de 2 s) |
  | `info` | procesos importantes (arranque, actualizaciones, nivel de registro cambiado) – **por defecto** |
  | `debug` | además, cada solicitud (método, ruta, estado, duración) y las solicitudes rechazadas |
  | `trace` | todo |

- **Configuración:**
  - Mediante `LOG_LEVEL` o en la administración, en «General → Registro».
  - El ajuste de la administración se aplica de inmediato y se conserva tras los reinicios.
- **Formato:**
  - `LOG_FORMAT=text` genera líneas legibles con marca de tiempo (UTC), nivel, componente y campos.
  - `LOG_FORMAT=json` escribe una línea JSON por entrada, para sistemas de recopilación de registros.
  - Los errores y advertencias van a stderr; todo lo demás, a stdout.
  - Consulta en la configuración con Docker: `docker compose logs -f app`.
- **ID de solicitud:**
  - Cada solicitud recibe un ID. Figura en la cabecera `X-Request-Id` y en todas las entradas de registro de esa solicitud.
  - En caso de errores del servidor, el navegador también recibe el ID, para poder localizar un error en el registro.
  - Un proxy colocado delante puede aportar su propio ID.
- **Minimización de datos:**
  - Las contraseñas, los tokens, las cookies y las claves se ocultan automáticamente.
  - No se registran direcciones IP, direcciones de correo electrónico, parámetros de consulta ni contenido de los tableros.
  - Los sucesos relevantes para la seguridad constan por separado en el registro de seguridad de la administración.

## Seguridad

**Cuentas**
- Contraseñas: scrypt con N=2¹⁷, r=8, p=1 (recomendación de OWASP) y sal; comparación en tiempo constante, también con
  nombres de usuario desconocidos. Los hashes antiguos se renuevan automáticamente en el siguiente inicio de sesión.
- Como máximo dos cálculos de hash a la vez, para que los intentos masivos de inicio de sesión no sobrecarguen el servidor.
- Límites de frecuencia para el inicio de sesión, el registro, los códigos de dos pasos, «Contraseña olvidada» y los correos de confirmación.
- Los códigos TOTP no se pueden reutilizar; los códigos de recuperación se guardan solo como hash.
- Protección contra el sondeo de cuentas:
  - «Contraseña olvidada» y «Reenviar el correo de confirmación» responden siempre igual.
  - Un registro con una dirección de correo electrónico ya utilizada parece, desde fuera, un registro normal.
    En su lugar se informa por correo electrónico a la persona titular de la dirección.
- Los enlaces de un solo uso (confirmación, restablecimiento, invitación) son aleatorios (256 bits), de duración limitada y solo se pueden usar una vez.
  En la base de datos solo consta su hash.

**Sesiones**
- La cookie de sesión es `HttpOnly`, `SameSite=Lax` y, con HTTPS, `Secure` con el prefijo `__Host-`. En la base de datos
  solo consta un hash SHA-256 del token.
- Las sesiones caducan a los 30 días o a los 14 días sin actividad. Opcionalmente, el servidor cierra la sesión tras poco tiempo sin interacción, con un aviso previo; las consultas en segundo plano no cuentan.
- El cambio de contraseña, la desactivación y el cierre de sesión finalizan también las conexiones en vivo abiertas.

**Web**
- Content-Security-Policy estricta: solo scripts propios, sin scripts en línea, sin fuentes externas, sin incrustación en
  marcos. La única excepción es la página de solo lectura para tableros insertados, y solo para los sitios que permita la administración.
- Otras cabeceras: HSTS (con HTTPS), `X-Frame-Options: DENY`, `X-Content-Type-Options`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Referrer-Policy`, `Permissions-Policy`
  (micrófono solo para el propio sitio, para recorridos con sonido; cámara solo en la página del tablero y solo si la administración la permite para recorridos; sin ubicación).
- Protección CSRF: Las llamadas a la API que modifican datos necesitan la cabecera `X-Vibeboard: 1`.
- Los permisos se comprueban en el servidor, para la API REST y el canal en tiempo real, incluidos los permisos de
  comentarios, moderación y equipo. Todas las interfaces que no los permitan expresamente rechazan los accesos de invitados.
- Los elementos del tablero se comprueban en el servidor y al representarlos (lista blanca de colores, números forzados,
  imágenes solo incrustadas). Así no se puede introducir ningún marcado ni script.
- Los enlaces de los correos se generan solo a partir de la dirección pública configurada o de direcciones de este equipo. Una
  cabecera `Host` falsificada no puede redirigirlos.
- Tiempos de espera contra conexiones lentas (Slowloris), límites de tamaño para las solicitudes.

**Operación**
- El contenedor Docker de la aplicación se ejecuta como usuario normal con sistema de archivos de solo lectura, sin
  capacidades de Linux y con `no-new-privileges`.
- Sin una contraseña de base de datos definida, docker-compose no arranca.
- Para el funcionamiento en internet hace falta delante un proxy inverso con HTTPS (p. ej., Caddy, nginx, Traefik). Establece entonces
  `TRUST_PROXY=1` y `PUBLIC_URL`.
- El proxy inverso debe admitir subidas grandes. **Sin indicación, nginx rechaza todo lo que supere 1 MB**: establece siempre en él `client_max_body_size 40m;`. Si aumentas el límite de audio y vídeo (25 MB por defecto) o de los archivos adjuntos, aumenta también ese valor y los límites de ClamAV (`StreamMaxLength`, `MaxFileSize`). Los recorridos con imagen de la cámara ocupan unos 2,5 MB por minuto y hasta 88 MB por solicitud: permite para ellos `client_max_body_size 100m;` o reduce la duración máxima de las grabaciones. Para subirlos hace falta una conexión de al menos 1,3 Mbit/s.

### Direcciones IP reales en el registro

Si en el registro aparece para todos los accesos la misma dirección privada, como `172.20.0.1`, vibeboard no está viendo
la dirección de los usuarios, sino la de la red de Docker (puerta de enlace). Esto ocurre cuando

- un **proxy inverso en el host** (nginx, Caddy, Apache) reenvía a `localhost:3000`: Docker pasa entonces la
  conexión mediante su proceso auxiliar `docker-proxy`, o
- los usuarios acceden por **IPv6** o desde el propio servidor: esto también pasa por `docker-proxy`.

Solución:

1. **Con proxy inverso (recomendado):** El proxy debe establecer la cabecera `X-Forwarded-For` (Caddy y Traefik lo hacen
   por sí mismos; en nginx, `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` y
   `proxy_set_header X-Forwarded-Proto $scheme;`). Después, en el `.env`, `TRUST_PROXY=1`.
   Importante: El puerto de la aplicación debe ser entonces accesible **solo para el proxy**; de lo contrario, quien llame podría establecer la
   cabecera por su cuenta y simular una dirección falsa. Para ello, establece en el `.env` `PORT=127.0.0.1:3000`:
   docker-compose publica entonces el puerto solo en el propio host.
2. **Sin proxy inverso:** Para los accesos IPv4 desde fuera, vibeboard ve la dirección real si Docker no usa el
   `docker-proxy`: introduce `{ "userland-proxy": false }` en `/etc/docker/daemon.json` y reinicia Docker.
   Para IPv6, la red de Docker debe admitir IPv6; si no, solo queda el proxy inverso.

La administración (resumen) muestra un aviso si la propia solicitud llega con una dirección de puerta de enlace de Docker o con
`X-Forwarded-For` pero sin `TRUST_PROXY`.

## Almacenamiento de datos y privacidad

Todos los datos están en tu propia base de datos PostgreSQL:

| Tabla | Contenido |
|---------|--------|
| `users` | Cuentas con rol, estado, momento de confirmación, hash de contraseña, clave de dos pasos, códigos de recuperación con hash |
| `sessions` | Sesiones de inicio de sesión (hash del token, dispositivo, dirección IP, última actividad) |
| `tokens` | Enlaces de un solo uso para confirmación, invitación y restablecimiento de contraseña (solo como hash) |
| `audit_log` | Registro de seguridad, conservado 12 meses |
| `settings` | Ajustes de la instancia, incluido el acceso SMTP |
| `boards`, `board_members`, `board_visits` | Tableros, recursos compartidos, tableros abiertos recientemente (para «desde tu última visita») |
| `board_cleanup` | Tableros marcados para la limpieza, desde cuándo y qué propietarios recibieron el aviso |
| `elements` | Un registro por elemento del tablero; las imágenes se incrustan reducidas |
| `board_versions` | Versiones guardadas de los tableros |
| `notifications` | Notificaciones (mención, respuesta, asignación), conservadas 90 días |
| `board_activity` | Historial de actividad, resumido, 90 días o como máximo 2000 entradas por tablero |
| `guest_links` | Enlaces de invitado (solo como hash) con rol y caducidad; los accesos de invitado son cuentas con el rol `guest` |
| `board_embeds` | Inserciones de un tablero o marco (solo como hash) con caducidad |
| `display_codes`, `board_displays` | Códigos de pantallas en espera y pantallas vinculadas (solo como hash) con caducidad |
| `element_owners` | A qué invitado pertenece una nota; se elimina con el acceso de invitado |
| `anon_deleted` | Notas anónimas eliminadas, para que deshacer las mantenga anónimas tras un reinicio |
| `server_secrets` | Secreto generado por el servidor para comprobar los identificadores de elementos; se crea en el primer inicio |
| `shape_packs`, `shape_pack_icons` | Paquetes de formas propios: nombre, origen y nota de licencia, dibujos limpiados (nunca el archivo subido) |
| `own_shape_packs`, `own_shapes` | Formas propias de personas y equipos: nombre, origen, dibujos depurados |
| `tool_presets` | Ajustes predefinidos de herramientas de una persona |
| `reviews`, `review_people`, `review_rounds`, `review_round_people` | Revisiones, personas revisoras y sus decisiones, rondas anteriores con motivos |
| `board_classes` | Niveles de confidencialidad: nombre, color, jerarquía, límites |
| `board_news` | Mensajes de estado de los tableros con su autor |
| `teams`, `team_members`, `folders`, `folder_boards` | Equipos, pertenencias, carpetas |
| `workspaces`, `workspace_sections`, `workspace_boards`, `workspace_members` | Espacios de trabajo: resumen, secciones, miembros, tableros |
| `synced_areas` | Copias sincronizadas: qué parte de qué tablero muestra una copia, sin contenido |
| `board_recordings` | Recorridos grabados con pista de tiempo y pista opcional de audio o cámara |
| `team_invitations`, `pending_invites` | Invitaciones pendientes a equipos o a direcciones sin cuenta (dirección, rol, persona que invita; como máximo 30 días) |
| `team_domains`, `team_links`, `team_left` | Dominios de correo y enlaces de invitación (solo como hash) de los equipos; quién ha salido, para que nadie vuelva a entrar automáticamente |
| `board_files` | Archivos adjuntos (contenido, nombre, tipo, tamaño, vista previa de PDF); se eliminan a los 7 días si no tienen referencia |
| `board_polls` | Resultados de encuestas rápidas (solo totales, sin votos individuales) |
| `user_templates` | Plantillas propias y de equipo |
| `area_templates` | Plantillas para áreas enteras (varios tableros cada una) |
| `template_links` | Enlaces de plantilla de los tableros (solo como hash) con caducidad y número de copias |
| `webhooks` | Conexiones con chats (dirección, formato, eventos, último estado) |
| `board_chat`, `board_chat_reactions`, `board_chat_reads` | Chat del tablero: mensajes, reacciones, posición de lectura por persona |
| `api_tokens` | Tokens de acceso personales para la API (solo como hash) con nombre, alcance, caducidad y último uso |
| `api_replays` | Solicitudes repetidas a la API: hashes de la clave y del contenido, e identificador de lo creado; se eliminan tras unas 24 horas |
| `board_favorites` | Qué tableros ha marcado cada persona con una estrella |
| `comment_images` | Imágenes y mensajes de voz de los comentarios; se eliminan a los 7 días si no tienen referencia |
| `comment_follows` | Qué hilos de comentarios sigue cada persona |
| `comment_marks` | Hilos que una persona ha fijado o marcado como no leídos |
| `user_avatars` | Imágenes de perfil |
| `board_follows` | Quién sigue los cambios de qué tablero |
| `link_unlocks` | Quién ha introducido la contraseña de un enlace protegido y cuándo |
| `deleted_elements` | Elementos eliminados que se pueden restaurar; mismo plazo que la papelera, como máximo 500 por tablero |
| `slide_notes` | Notas del orador por marco, legibles solo para quienes pueden editar el tablero |
| `board_notes` | Notas sobre todo el tablero |
| `cloud_servers`, `cloud_accounts` | Servidores Nextcloud y WebDAV registrados por la administración y las credenciales de cada persona, cifradas con `CREDENTIALS_KEY` |
| `cloud_revokes` | Contraseñas de aplicación aún por revocar en Nextcloud, cifradas; se eliminan a los 7 días como máximo |
| `unfinished_copies` | Copias de una carpeta en curso; lo que quede pasa a la papelera en el siguiente inicio |
| `announcements`, `announcement_teams`, `announcement_seen` | Anuncios de la administración, los equipos a los que van dirigidos y quién los ha ocultado |
| `due_told` | De qué tareas por vencer ya se ha avisado a alguien (sin contenido) |
| `legal_holds`, `legal_hold_boards`, `legal_archive` | Conservaciones legales, los tableros incluidos y copias de lo eliminado en ellos desde entonces |

- Solo hay conexiones salientes hacia el servidor de correo configurado y, si está activada, hacia la API de Pwned Passwords y
  hacia los webhooks configurados por los usuarios y hacia las direcciones web pegadas (vistas previas e inserción de archivos, solo direcciones
  públicas) y a Pixabay para la búsqueda de imágenes, además de a los servidores Nextcloud y WebDAV y al servicio de IA registrados por la administración. Si se permiten hosts para contenido incrustado, el navegador se conecta directamente con ellos, pero solo tras un clic.
- En el navegador, vibeboard solo guarda ajustes de vista (zoom, una copia de la apariencia elegida, opciones de herramientas) en el `localStorage`;
  el service worker de la aplicación instalable conserva la interfaz y los scripts para el caso sin conexión (sin datos de los tableros).
- El repositorio no contiene datos de usuarios: `data/`, `.env` y los archivos de base de datos están excluidos en `.gitignore`.

---

## Actualización de dependencias

Dependabot vigila los paquetes npm, GitHub Actions y la imagen base de Docker. Las actualizaciones de seguridad llegan de inmediato; las demás esperan siete días para que una versión manipulada pueda detectarse antes. Las actualizaciones patch y minor se integran automáticamente si pasan todas las comprobaciones; las major requieren revisión. Las actualizaciones llegan a tu servidor con el siguiente `git pull` y la reconstrucción. Las demás imágenes se obtienen con `docker compose pull`. Siguen etiquetas móviles; para fijar una versión, indica su digest (`nombre@sha256:…`).

## Requisitos y colaboración

- [docs/anforderungen](docs/anforderungen/README.md) describe todas las funciones como requisitos con ID permanentes
  y criterios de aceptación (los documentos de requisitos están en alemán).
- [CONTRIBUTING.md](CONTRIBUTING.md) establece qué debe acompañar a cada función nueva:
  - Añadir el requisito
  - Subir la versión
  - Completar el CHANGELOG
  - Migración y prueba de actualización

---

## Arquitectura

```
server.js              HTTP-Server, Seiten-Routing, Sicherheits-Header, CSRF-Schutz, Timeouts
lib/
  db.js                PostgreSQL-Pool, Schema-Migrationen
  auth.js              Kennwort-Hashes, Sessions, Einmal-Tokens, Zwei-Faktor-Tickets, Rate-Limits
  password.js          Kennwortrichtlinie (Länge, Listen, Muster, optional HIBP)
  email.js             E-Mail-Prüfung, Wegwerf-Domains, Sperr-/Erlaubnislisten
  totp.js              Zeitbasierte Einmalcodes (RFC 6238), Wiederherstellungscodes
  audit.js             Sicherheitsprotokoll
  audit-search.js      Sicherheitsprotokoll durchsuchen und als CSV-Datei ausgeben
  announcements.js     Ankündigungen der Administration
  version.js           Versionsverwaltung, automatisches Upgrade, Sicherung, Downgrade-Schutz
  virusscan.js         ClamAV-Anbindung (clamd), Dateityp-Prüfung
  uploads.js           Prüfrichtlinie für hochgeladene Dateien
  boards.js            Zugriffsrechte, Board-Cache, verzögertes Speichern, Echtzeit-Räume, Long-Polling,
                       privater Modus, Schätzrunden, Versionen, Moderation
  comments.js          Kommentar-Operationen (Autorschaft, Erwähnungen, Zuweisung)
  comment-images.js    Bilder und Sprachnachrichten in Kommentaren (Prüfung, Grenzen, Aufräumen)
  board-follows.js     Änderungen an Boards abonnieren und gebündelt melden
  comment-follows.js   Kommentar-Threads folgen
  comment-marks.js     Angeheftete und als ungelesen gemerkte Threads
  text-mentions.js     @Name in Elementen
  follow-next.js       Folgen über den Boardwechsel hinweg
  profiles.js          Profilbild und Kurzbeschreibung
  review-content.js    Geprüfter Inhalt: Fingerabdruck und Sperre
  notify.js            Benachrichtigungen (Glocke, live, E-Mail)
  activity.js          Aktivitätsverlauf (zusammengefasst)
  deleted-elements.js  Gelöschte Elemente aufbewahren und wiederherstellen
  link-policy.js       Vorgaben für Link-Freigaben: höchste Stufe, Ablauf ohne Nutzung
  slide-notes.js       Sprechernotizen zu Frames
  board-notes.js       Notizen zum ganzen Board
  search.js            Suche in den Inhalten aller zugänglichen Boards
  guests.js            Gastlinks und Gastzugänge
  embeds.js            Einbettungen: Verwalten und Inhalt für fremde Seiten
  displays.js          Boards auf Displays: Code, Kopplung, Prüfung bei jedem Abruf
  conference.js        Konferenzadresse eines Boards
  teams.js             Teams und Ordner
  workspaces.js, workspace-access.js  Arbeitsbereiche und ihre Wirkung auf die Rechte an Boards
  synced.js, synced-watch.js  Synchronisierte Kopien: Rechte und Inhalt je Person, Meldung bei Änderungen
  ai.js, ai-provider.js  KI-Funktionen: Rechte, Inhalt und Prüfung der Antwort; Abrufe an den eingetragenen Dienst
  team-join.js         Teams nach Domain und Einladungslinks für Teams
  board-bulk.js, board-info.js, folder-copy.js  Sammelaktionen, Beschreibung und Status, Ordner duplizieren
  template-links.js    Vorlagenlinks (eigene Kopie eines Boards per Link)
  area-templates.js, board-links.js, copy-jobs.js  Vorlagen für ganze Bereiche, Verweise zwischen Boards, lange Vorgänge
  template-package.js, template-package-worker.js  Vorlagenpakete ausgeben und einlesen
  side-process.js      Rechnen mit fremden Daten in einem eigenen Prozess mit Speicher- und Zeitgrenze
  send-stored.js, gate.js  Dateien stückweise ausliefern, gleichzeitige Vorgänge begrenzen
  budget.js            Vorrat an Arbeitsspeicher für Anfragen und Antworten, je Person und gesamt
  branding.js          Erscheinungsbild: Logo, Kopfzeile, Willkommenstext, Hilfe-Link
  recordings.js        Aufgezeichnete Rundgänge (webm.js: Kamerabild und Ton neu verpacken und kürzen)
  sanitize.js          Prüfung von Board-Elementen
  settings.js          Einstellungen der Instanz
  mail.js              E-Mail-Versand
  setup.js             Admin aus Umgebungsvariablen, Import alter Boards, Aufräumen
  routes/              REST-API: auth.js, boards.js, collab.js, admin.js, legal.js
  data/                Liste der Wegwerf-Domains und häufigen Kennwörter
scripts/test-upgrade.js  Upgrade-Test für Datenbank-Migrationen (npm run test:upgrade)
docs/anforderungen/      Anforderungsdokumente
public/
  auth.html            Anmelden, Registrieren, Bestätigen, Kennwort  → js/auth.js
  legal.html           Impressum, Datenschutzerklärung (öffentlich)  → js/legal.js, js/markdown.js
  index.html           Board-Übersicht                               → js/dashboard.js, js/notifications.js
  guest.html           Beitritt per Gastlink                         → js/guest.js
  join.html            Beitritt zu einem Team per Link               → js/join.js
  use.html             Kopie über einen Vorlagenlink                 → js/use.js
  embed.html           Eingebettetes Board, nur ansehen              → js/embed.js
  display.html         Board auf einem Display, nur ansehen          → js/display.js (Betrachter: board-viewer.js)
  board.html           Board-Editor                                  → js/main.js (core, ui, collab, render, sync, …)
                       teamwork.js (privater Modus, Schätzrunde), planning.js (Aufgaben, Versionen, CSV-Import),
                       moderation.js, activity.js, recording.js, recording-camera.js, notifications.js, banners.js (Arbeiten im Team),
                       diagram-parse.js / diagram-text.js (Diagramm aus Text), highlight.js (Code-Blöcke),
                       templates.js / templates-tech.js / templates-diagrams.js / template-kit.js (Vorlagen)
  admin.html           Administration                                → js/admin.js
```

**Tiempo real:**
- Cada cliente recibe los cambios mediante Server-Sent Events (`/api/boards/:id/events`) y envía los suyos
  agrupados mediante POST.
- Si por el flujo no llega ningún saludo en 4 segundos, el cliente usa long polling
  (`/api/boards/:id/poll`). Para pruebas se puede forzar con `?transport=poll`.
- El servidor mantiene los tableros activos en memoria, distribuye los cambios de inmediato y los escribe agrupados en la
  base de datos.
- Si dos personas cambian a la vez propiedades distintas del mismo elemento, se conservan ambos cambios. En la misma propiedad
  gana el último. El texto escrito en común se fusiona, las tablas se concilian
  celda por celda; los comentarios, mediante operaciones propias (el servidor añade autor y momento).

---

## Licencia

vibeboard está bajo la [licencia MIT](LICENSE).

Excepciones y contenido de terceros, detalles en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md):

- **Business Model Canvas**: adaptación del «Business Model Canvas» de Strategyzer AG (strategyzer.com), con licencia
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- **Iconos generales**: [Tabler Icons](https://tabler.io/icons) de Paweł Kuna, paquete npm `@tabler/icons` 3.50.0, [licencia MIT](public/vendor/icons/LICENSE). Los logotipos de marcas del conjunto no están incluidos.
- **Iconos de Kubernetes**: [Kubernetes Icons Set](https://github.com/kubernetes/community/tree/main/icons) de The Kubernetes Authors, [licencia Apache 2.0](public/vendor/symbols/LICENSE-APACHE-2.0). El logotipo de Kubernetes no está incluido.
- **TI y tecnología**: [iconos de IBM Carbon](https://github.com/carbon-design-system/carbon/tree/main/packages/icons), paquete npm `@carbon/icons` 11.91.0, [licencia Apache 2.0](public/vendor/symbols/LICENSE-APACHE-2.0). Los productos de IBM y los logotipos de terceros no están incluidos.
- **Affinity**: [símbolos de red](https://github.com/ecceman/affinity) de ecceman, dominio público ([Unlicense](public/vendor/symbols/LICENSE-UNLICENSE)).
- **Red Hat**: [Red Hat Icons](https://github.com/RedHat-UX/red-hat-icons) 2.3.1 de Red Hat, Inc., [CC BY 4.0](public/vendor/symbols/LICENSE-CC-BY-4.0). Selección con nombres traducidos. El logotipo de Red Hat no está incluido. vibeboard no tiene relación con Red Hat.
- **Cisco**: [Network Topology Icons](https://www.cisco.com/c/en/us/about/brand-center/network-topology-icons.html), © Cisco Systems, Inc. Pueden usarse sin modificar y solo en diagramas de red, véanse las [condiciones de uso de Cisco](https://www.cisco.com/c/en/us/about/brand-center/copyright-use.html). No están cubiertos por la licencia MIT. vibeboard no tiene relación con Cisco.
- **Símbolos eléctricos y de procesos**: dibujados para vibeboard según IEC 60617 e ISO 10628-2, MIT como vibeboard.
- **Lean Canvas**: adaptación del «Lean Canvas» de Ash Maurya (leanstack.com), basado en el Business Model Canvas,
  con licencia [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- **Iconos**: en parte procedentes de o basados en [Lucide](https://lucide.dev) (ISC) y [Feather](https://feathericons.com) (MIT).
- **Dominios desechables**: [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) (CC0).
- **Contraseñas frecuentes**: [SecLists](https://github.com/danielmiessler/SecLists) (MIT).

Los nombres de productos y métodos mencionados (p. ej., Jira, Azure DevOps, Excel, Microsoft Teams, Slack, Mattermost, Rocket.Chat,
Matrix, Kubernetes, Mermaid, PlantUML, UML, BPMN, Nextcloud, Visio) pertenecen a sus respectivos titulares y sirven solo como descripción; esto no implica
ninguna relación ni respaldo. vibeboard es un proyecto de código abierto independiente, sin relación con Vibe, Inc. ni con
sus productos. No hay garantía; véase [LICENSE](LICENSE).
