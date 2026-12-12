# Módulo de andén horneado (Blender → three.js)

Una sola pieza, hecha de verdad, en vez de una estación entera hecha de cajas.

## Por qué

El piloto anterior iluminaba en tiempo real: una `PointLight` con mapa de sombra. Eso produce
exactamente lo que se veía — sombras duras, bandas y parpadeo — y además cuesta fps. Un interior
estático no se ilumina así: se **hornea**.

## Cómo se hace ahora

```
blender -b -P modulo.py     # 20 min en 2 núcleos sin GPU
```

1. **Geometría con bisel real de 12 mm.** Las aristas vivas no devuelven luz; el bisel sí. Es la
   diferencia entre «caja de color» y «superficie».
2. **Materiales PBR procedurales** en Cycles: terrazzo con árido de dos escalas y juntas
   rehundidas, cerámica 30×60 con mortero, granito, madera, acero, podotáctil con resalte.
3. **Horneado a 2048 sobre un atlas UV único**, cuatro mapas:
   - `albedo.png` — color sin luz (difusa pura).
   - `luz.png` — iluminación directa + rebote de 3 fluorescentes y 3 lavados de pared.
   - `rugosidad.png` — del shader.
   - `normal.png` — relieve del bump, en espacio tangente.
4. **Export GLB** (1.188 triángulos) + los cuatro PNG.

En el navegador: **cero luces y cero sombras en tiempo real**. `MeshStandardMaterial` con `map`,
`normalMap`, `roughnessMap` y `lightMap` (el atlas, en `uv1`). La luz va dentro de la textura.

## Números

| | |
|---|---|
| Triángulos por módulo | 1.188 |
| Texturas | 4 × 2048² en WebP (1,0 MB en total) |
| Luces en tiempo real | 0 (solo un entorno precalculado para los reflejos) |
| Horneado | ~20 min (2 vCPU, sin GPU), una vez |
| Coste en el navegador | el de dibujar 1 malla con 4 texturas |

## Repetir

El módulo se instancia: 12 m × N. La luz horneada se repite con él, así que la variación entre
módulos hay que meterla con decales (manchas, carteles) encima, no rehorneando.

## Lo que todavía no está

- **Horneado de AO aparte**: sin él, los rincones y las patas del banco no se asientan y los
  objetos parecen flotar. Es el siguiente paso y son 15 minutos de Cycles.
- **Lado de vías vacío**: el módulo no trae lecho de vía ni pared de enfrente, así que la mitad
  izquierda de la imagen es un negro que rompe la escena.
- **Diseño de la luz**: el lavado de pared sale como un brochazo difuso. Pide más fuentes y menos
  potencia por fuente, no más postproceso.
- KTX2 (Basis) en vez de WebP, si algún día pesa demasiado.
