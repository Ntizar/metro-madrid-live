# Estación de Bilbao L1 · nave completa horneada

Módulo transversal de 12 m que se repite. Contiene **todo** lo que hay en una estación de este
tipo, construido y horneado en Blender, y servido en three.js sin una sola luz en tiempo real.

## Qué entra en la pieza

| Elemento | Detalle |
|---|---|
| Dos andenes enfrentados | 4,6 m cada uno, nariz de granito, franja podotáctil, zócalo |
| Lecho de vía | balasto, traviesas cada 65 cm, carriles |
| Cota real | cabeza de carril **1,05 m** bajo el andén; rueda de 0,84 m |
| Dos vías | ejes separados **4,36 m** (dato del catálogo r2, no inventado) |
| Catenaria | rígida, sobre cada vía |
| Nave | techo, luminarias lineales, lavado de pared |
| Mobiliario | bancos de madera y acero, rótulos luminosos |
| Tren | coche de 12 m: caja, banda de línea, 6 ventanas y 3 puertas rehundidas por costado, cabina con parabrisas y faro, 2 bogies y 8 ruedas |

## Cómo se hizo

```
blender -b -noaudio -P estacion.py          # ~50 min en 2 vCPU sin GPU
blender -b -noaudio -P estacion.py -- foto  # render de control antes de gastar el horneado
```

1. Geometría paramétrica con **bisel de 12 mm** en las aristas.
2. Materiales PBR procedurales en Cycles (terrazzo, cerámica 30×60, granito, hormigón, madera,
   acero, vidrio, podotáctil).
3. **Un atlas UV único y cuatro mapas de 2048**: albedo, luz (directa + rebote de 15 luminarias),
   rugosidad y normal. Todo horneado de una vez; **los dos GLB comparten los mismos mapas**.
4. Export: `estacion.glb` (4.592 vértices) y `tren.glb` (2.400 vértices), sin materiales, que se
   montan en JS.

## En el navegador

- La nave se instancia: 4 módulos = 48 m (ampliable cambiando `N`).
- El tren entra, frena, para en el andén y sale; `T` lo vuelve a llamar.
- **0 luces y 0 sombras en tiempo real.** La iluminación entera está en `luz.webp`.
- Reflejos especulares por entorno precalculado (`RoomEnvironment` + `PMREMGenerator`).
- Si el equipo no llega a 30 fps, el visor se pasa solo a **modo ligero** (sin entorno y a
  resolución nativa). En la VM sin GPU son ~10 fps; con la RTX del PC, 60.

## Lo que es reconstrucción, no dato

Del catálogo salen los ejes, las cotas y la longitud. **Son invención mía**: la posición y el
diseño de los bancos, los rótulos, el esquema de colores del coche y el acabado de la catenaria.
La ficha del proyecto lo declara `MODEL_RELATIVE_ESTIMATED_NOT_SURVEYED`.

## Pendiente

- Horneado de AO aparte: los rincones aún no se asientan.
- La boca del túnel, para que el tren entre y salga de verdad y no de la nada.
- Señalética de salida y mapa de línea en las paredes.
- Un segundo coche con el testero curvo: ahora son cajas de 12 m encadenadas.
