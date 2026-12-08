#!/usr/bin/env python3
"""Compara las cotas del catalogo con las anclas documentadas de datos/cotas_fuente.json.

No recalcula nada: mide el desvio y sale en rojo si supera la tolerancia. Las cotas del
catalogo son estimaciones del modelo (ver avisos de datos/red.json); donde hay fuente
documentada, manda la fuente.

Uso:
    python3 scripts/verificar_cotas_fuente.py            # informe
    python3 scripts/verificar_cotas_fuente.py --json     # salida maquina
Salida 1 si hay alguna discrepancia por encima de la tolerancia.
"""
import json
import os
import sys

import numpy as np
from PIL import Image

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATOS = os.path.join(RAIZ, "datos")


def normaliza(s):
    import unicodedata
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return " ".join(s.upper().replace("-", " ").split())


def cargar_terreno():
    """Cota del suelo (m s.n.m.) en cada punto. Devuelve None si falta el DEM."""
    ruta_png = os.path.join(DATOS, "terreno.png")
    ruta_json = os.path.join(DATOS, "terreno.json")
    if not (os.path.exists(ruta_png) and os.path.exists(ruta_json)):
        return None
    a = np.asarray(Image.open(ruta_png).convert("RGB")).astype(np.uint16)
    cotas = ((a[:, :, 0].astype(np.uint16) << 8) + a[:, :, 1]).astype(np.float64) / 10.0 - 1200.0
    tc = json.load(open(ruta_json))
    red = json.load(open(os.path.join(DATOS, "red.json")))
    origen = red["origen"]          # marco de red.json
    ex, ny = origen[0], origen[1]
    eref = tc["origen"]["E"]        # marco del DEM
    nref = tc["origen"]["N"]
    nx, nz = tc["nx"], tc["nz"]

    def cota(xz):
        # red.json mide desde su origen; el DEM desde Sol: pasar de uno a otro es
        # sumar el origen de red y restar el del DEM.
        xh = (xz[0] + ex) - eref
        zh = -((ny - xz[1]) - nref)
        fx = min(max((xh - tc["x0"]) / tc["ancho"], 0), 1) * (nx - 1)
        fz = min(max((zh - tc["z0"]) / tc["alto"], 0), 1) * (nz - 1)
        i, j = min(int(fx), nx - 2), min(int(fz), nz - 2)
        return float(cotas[j, i]) + tc["h_ref"]

    return cota


def main():
    anclas = json.load(open(os.path.join(DATOS, "cotas_fuente.json")))
    red = json.load(open(os.path.join(DATOS, "red.json")))
    tol = anclas.get("tolerancia_m", 5.0)
    # Las cotas absolutas se comparan contra el DEM (terrarium z13, ~14,6 m/px, superficie):
    # su error propio ronda los 10 m, asi que la tolerancia tiene que ser mayor.
    tol_abs = anclas.get("tolerancia_cota_absoluta_m", 12.0)
    estaciones = {normaliza(e["nombre"]): e for e in red["estaciones"]}
    suelo = cargar_terreno()

    filas = []
    for a in anclas["anclas"]:
        e = estaciones.get(normaliza(a["estacion"]))
        if e is None:
            filas.append({**a, "estado": "sin_estacion", "detalle": "no esta en red.json"})
            continue
        if a.get("elemento", "anden") == "anden":
            andenes = [x for x in e["andenes"] if str(x["l"]) == str(a["linea"])]
            if not andenes:
                filas.append({**a, "estado": "sin_anden", "detalle": f"no hay anden de L{a['linea']}"})
                continue
            y_cat = float(andenes[0]["y"])
        else:
            y_cat = None                       # vestibulo: el catalogo no lo tiene
        calle = suelo(e["xz"]) if suelo else None

        if a["tipo"] == "profundidad":
            if y_cat is None:
                filas.append({**a, "estado": "sin_dato_catalogo",
                              "detalle": "el catalogo no da cota de vestibulo"})
                continue
            desvio = y_cat - a["valor_m"]
            medido = y_cat
        else:                                   # cota_absoluta
            if calle is None or y_cat is None:
                filas.append({**a, "estado": "sin_dem",
                              "detalle": "hace falta terreno.png para pasar a cota absoluta"})
                continue
            medido = calle + y_cat
            desvio = medido - a["valor_m"]
        filas.append({**a, "estado": "ok" if abs(desvio) <= (tol if a["tipo"] == "profundidad" else tol_abs)
                      else "discrepancia",
                      "catalogo_m": round(medido, 1),
                      "calle_m": round(calle, 1) if calle is not None else None,
                      "desvio_m": round(desvio, 1)})

    if "--json" in sys.argv:
        print(json.dumps({"tolerancia_m": tol, "filas": filas}, ensure_ascii=False, indent=2))
    else:
        malas = [f for f in filas if f["estado"] == "discrepancia"]
        print(f"Anclas documentadas: {len(filas)} · discrepancias {len(malas)} · tolerancia {tol} m "
              f"(absolutas {tol_abs} m)")
        print(f"(el DEM es terrarium z13 ~14,6 m/px: su error propio es de +-10 m)\n")
        for f in filas:
            etiqueta = f"{f['estacion']} L{f.get('linea', '')} {f.get('elemento', 'anden')}".strip()
            if "catalogo_m" not in f:
                print(f"  [{'—':16s}] {etiqueta:34s} {f.get('detalle', '')}")
                continue
            marca = "OK " if f["estado"] == "ok" else "MAL"
            print(f"  {marca} {etiqueta:34s} fuente {f['valor_m']:7.1f} · catalogo {f['catalogo_m']:7.1f} "
                  f"· desvio {f['desvio_m']:+6.1f} m   [{f['tipo']}]")
        if malas:
            print(f"\n{len(malas)} cota(s) del catalogo contradicen una fuente documentada.")
            print("Las cotas del catalogo son estimaciones del modelo, no nivelaciones.")

    return 1 if any(f["estado"] == "discrepancia" for f in filas) else 0


if __name__ == "__main__":
    sys.exit(main())
