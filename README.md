# Tombola

Aplicación local de sorteos en HTML5, CSS3 y JavaScript puro (sin frameworks, backend ni conexión a internet). Abre `index.html` en tu navegador para usarla.

## Modalidades

### Tómbola tradicional
- Ruleta animada en canvas que contiene únicamente a los destinatarios posibles del regalador actual: las restricciones quitan a las personas no válidas de la ruleta.
- Al iniciar un tiro se elige al azar quién regala; quien recibe el regalo pasa a ser el nuevo regalador y sale de la ruleta al haber dado y recibido.
- El primer regalador permanece en la ruleta hasta recibir su propio regalo, cerrando el ciclo.
- Restricciones mutuas e independientes de las del intercambio: si A no puede regalarle a B, tampoco B puede regalarle a A; la validación garantiza una cadena completa.
- Registro de participantes (individual o por lista), agregar y eliminar.
- Exclusión manual de participantes y habilitar/excluir todos.
- Historial de regalos (regalador → destinatario) y reinicio del sorteo (restaura la lista original y sus restricciones).

### Intercambio
- Registro independiente de participantes.
- Restricciones mutuas por ID: al restringir a una persona, ambas dejan de poder regalarse entre sí.
- Asignación completa válida mediante backtracking: nadie se regala a sí mismo, ningún destinatario se repite y todos reciben exactamente un regalo.
- Resultados completos, revelación individual y detección de combinaciones imposibles.
- Reinicio que conserva participantes y restricciones, limpiando resultados y exclusiones.

## Independencia

Cada modalidad mantiene su propia lista de participantes, estado, historial, configuración y reinicio. Cambiar de pestaña no pierde datos ni reinicia sorteos.

## Archivos

- `index.html`: estructura de la aplicación y navegación entre modalidades.
- `styles.css`: diseño visual compartido.
- `script.js`: lógica de navegación, ruleta tradicional y intercambio.
# Tombola-Intercambio
