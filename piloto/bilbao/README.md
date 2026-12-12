# Bilbao, a pie — piloto de estación caminable

Primer piloto del gemelo digital del Metro de Madrid con vocación de simulador (no de visor):
se entra desde la calle, se baja por el pozo de escaleras, se cruza el vestíbulo y se recorre el
andén de la L1, con el tren parado en la vía opuesta.

**Abrir:** `piloto/bilbao/` (servido por GitHub Pages: `/metro-madrid-live/piloto/bilbao/`).
Controles: `WASD` andar, `shift` correr, ratón para mirar, `esc` salir. En móvil, joystick a la
izquierda y arrastre para mirar.

## Qué sale del dato y qué es reconstrucción

- **Del catálogo funcional r2:** el eje y la longitud de los dos andenes de L1 (andenes 21 y 22,
  90 m, cotas de railhead −18 m), la separación real entre ejes de vía (4,36 m) y la cota de la
  boca a calle (22,6 m). El catálogo se declara `MODEL_RELATIVE_ESTIMATED_NOT_SURVEYED`.
- **Reconstrucción paramétrica declarada:** anchura de andén (4,6 m), altura de andén (1,05 m),
  gálibo de la galería (4,1 m), número de tramos del pozo (8), vestíbulo y su geometría,
  mobiliario y señalética. La estación **se parece**, no es un levantamiento.
- **Todo procedural:** texturas, rótulos y el tren se generan en canvas al cargar. Cero assets
  externos, cero build.

## Estado

| Pieza | Estado |
|---|---|
| Calle, marquesina, banda retroiluminada, tótem | hecho |
| Pozo de escaleras (8 tramos, 33 m de caída) | hecho, se baja andando |
| Vestíbulo con tornos y hueco al andén | estructura hecha, falta acabado |
| Andén L1 con tren, túnel, luminarias, bancos | hecho |
| L4 (cota −24 m) | pendiente |
| Modo pasajero / cabina | pendiente |

## Siguiente

1. Acabado del vestíbulo (tornos legibles, señalética de salida, taquilla).
2. L4 y su enlace, con el mismo constructor paramétrico.
3. Interiores de tren y cabina sobre la flota que ya está en `datos/trenes/`.
4. LOD y carga por streaming antes de replicar a las 240 estaciones.
