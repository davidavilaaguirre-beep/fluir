# Fluir — app de presupuesto personal con IA

Implementación del **documento maestro** del proyecto de Claude Design
"[Aplicación de presupuesto con IA](https://claude.ai/design/p/288962d1-f0a0-4efe-9e19-c34b83889e3a)"
(dirección visual elegida: **1e "Cartera"**), como app web móvil offline-first.
Un solo usuario, MXN, español. Sin dependencias ni build: HTML + CSS + JS vanilla.

## Correr

```bash
python3 -m http.server 4173 -d /Users/corec1/fluir
# → http://localhost:4173  (ábrelo con viewport móvil, 402×874)
```

## Qué está implementado (mapa a las secciones del documento maestro)

| Sección del diseño | Dónde vive |
|---|---|
| 4a · Onboarding 3 pasos | `viewOnboarding()` — promesa <5 s, definición de "Disponible", permisos honestos |
| 1e/1i · Inicio claro/oscuro | `viewHome()` — hero Disponible, barra global, Ingresos/Gastos, insight IA (máx. 1, con evidencia), stack de categorías estilo Wallet (primera visita semi-abierto, tap expande) |
| 2a/3a · Movimientos | `viewMovs()` — grupos por día con total, búsqueda, filtros chips, celdas con fuente, punto ámbar de sync, swipe (der = editar, izq = eliminar con deshacer), detalle equivalente |
| F2 · Duplicados | `detectDuplicate()` — monto ±2 %, fecha ±36 h, concepto similar, fuente distinta → banner no bloqueante Unir / No; dos "No" al mismo patrón → deja de preguntar |
| 1g/2c · Captura texto·foto·voz | `viewCapture()` — segmented 3 modos (abre en el último usado), extracción en vivo con chips (stagger 60 ms), voz mantener-presionado con onda, visor con esquinas de detección y "Leyendo ticket…" |
| 1h · Confirmación | confianza alta → toast oscuro 6 s con Deshacer y barra de vida; confianza baja → bottom sheet "Guardado · una duda", 1 pregunta / 1 tap, chip "sugerencia IA" |
| Reglas aprendidas | `learnRule()` — cada corrección se vuelve regla local (prioridad sobre keywords); auditable y borrable en Ajustes |
| 2b/3b · Presupuesto | `viewBudget()` — barra segmentada, propuesta IA con evidencia (Revisar/Ignorar; nunca pisa ediciones), proyección "se agota el día N al ritmo actual", meta con aportación |
| Tendencias | `viewTrends()` — gasto por mes + proyección IA punteada con evidencia |
| 4b · Ajustes | `viewSettings()` — tarjeta de sync (verde/ámbar, cola), reglas aprendidas, guardados automáticos (corrección retroactiva re-entrena), exportar CSV/JSON, Auto/Claro/Oscuro, reducir animaciones, ocultar montos en segundo plano |
| 1j · Sistema de diseño | `css/styles.css` — todos los tokens claro/oscuro como variables CSS, tipografía tabular en montos, radios/elevaciones/easing del spec |

## Notas de implementación

- **Offline-first (F3)**: todo el estado vive en `localStorage` (`fluir.v1`); la "red" es una
  cola simulada — los movimientos nuevos entran `pending` (punto ámbar) y se marcan
  sincronizados a los ~3.5 s si hay conexión. El estado solo es visible en Ajustes y como
  punto de 6 px, nunca banners.
- **IA simulada**: el parser es el del prototipo de referencia (último número = monto,
  keywords fuertes → clasifica solo, hints débiles como "farmacia" → guarda y hace una
  pregunta, reglas aprendidas mandan). La voz usa el guion del prototipo
  ("tacos al pastor ciento veinte") y la foto comete un ticket de ejemplo; en producción
  serían dictado/OCR on-device.
- **Datos de ejemplo**: sembrados al primer arranque, calibrados al día del mes para que
  Comida fuera sea la única categoría en riesgo (la historia del diseño). Borra
  `localStorage` para reiniciar el onboarding.
- El equipo de diseño recomendaba SwiftUI para un cliente iOS nativo; esta implementación
  web recrea el spec 1:1 (tokens, jerarquía, micro-interacciones) y sirve como referencia
  ejecutable para ese port.
