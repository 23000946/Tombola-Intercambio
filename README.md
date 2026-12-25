# Tombola

Aplicación local de sorteos en HTML5, CSS3 y JavaScript puro (sin frameworks, backend ni conexión a internet). Abre `index.html` en tu navegador para usarla.

## Modalidades

### Tómbola tradicional
- Ruleta animada en canvas con selección aleatoria uniforme.
- Registro de participantes (individual o por lista), agregar y eliminar.
- Exclusión manual de participantes y habilitar/excluir todos.
- Ganador eliminado automáticamente de la lista activa al confirmar.
- Contador de participantes, historial de ganadores y reinicio del sorteo (restaura la lista original).

### Amigo secreto
- Registro independiente de participantes.
- Restricciones individuales y mutuas por ID, y grupos familiares.
- Asignación completa válida mediante backtracking: nadie se regala a sí mismo, ningún destinatario se repite y todos reciben exactamente un regalo.
- Resultados completos, revelación individual y detección de combinaciones imposibles.
- Reinicio que conserva participantes y restricciones, limpiando resultados y exclusiones.

## Independencia

Cada modalidad mantiene su propia lista de participantes, estado, historial, configuración y reinicio. Cambiar de pestaña no pierde datos ni reinicia sorteos.

## Archivos

- `index.html`: estructura de la aplicación y navegación entre modalidades.
- `styles.css`: diseño visual compartido.
- `script.js`: lógica de navegación, ruleta tradicional y amigo secreto.
# Tombola-Intercambio
