#!/usr/bin/env python3
"""Gera as figuras do README a partir da telemetria real dos testes de sintonia.

Saídas em docs/ (versões clara e escura de cada uma):
  banner-*.svg            título do projeto, desenho do robô e o ângulo medido no teste 11
  malha-controle-*.svg    diagrama da malha de controle, com as equações do firmware
  evolucao-testes-*.svg   desvio padrão da inclinação nos testes 1 a 11
  teste11-*.svg           inclinação ao longo dos 41,8 s do teste 11, com os eventos

Com --video, também gera docs/teste11.gif: o vídeo da webcam do teste 11 ao lado
da telemetria sincronizada. O vídeo não faz parte do repositório.

Uso:
  python3 docs/gerar_figuras.py
  python3 docs/gerar_figuras.py --video /caminho/11_teste11.mp4

As figuras SVG usam só a biblioteca padrão. A animação precisa de Pillow e ffmpeg.
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import statistics
import subprocess
import tempfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DOCS = RAIZ / "docs"
TELEMETRIA = RAIZ / "arduino-nano" / "sintonia" / "telemetria"

FONTE = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', 'Helvetica Neue', Arial, sans-serif"
MONO = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace"

# Cores dos dois temas. Os fundos são os do GitHub; o azul de destaque e o cinza
# de contexto passaram pelo validador de paleta (forma "destaque": uma cor e cinza).
TEMAS = {
    "claro": {
        "fundo": "#ffffff", "cartao": "#f6f8fa", "borda": "#d1d9e0",
        "tinta": "#1f2328", "tinta2": "#59636e", "grade": "#eaeef2", "eixo": "#c8d1da",
        "destaque": "#257de0", "contexto": "#a3a3a3",
    },
    "escuro": {
        "fundo": "#0d1117", "cartao": "#151b23", "borda": "#30363d",
        "tinta": "#e6edf3", "tinta2": "#9198a1", "grade": "#21262d", "eixo": "#3d444d",
        "destaque": "#338ced", "contexto": "#6e7681",
    },
}

TESTES = [f"{i:02d}_teste{i}" for i in range(1, 12)]
JANELA_COMPARACAO_S = 23.4   # duração das gravações dos testes 3 a 10


def virgula(valor: float, casas: int = 2) -> str:
    """Formata número com vírgula decimal e o sinal de menos tipográfico."""
    return f"{valor:.{casas}f}".replace(".", ",").replace("-", "−")


def carregar(nome: str) -> dict:
    return json.loads((TELEMETRIA / f"{nome}.json").read_text(encoding="utf-8"))


def amostras(dados: dict) -> list[dict]:
    """Amostras com tempo e telemetria, em ordem de tempo."""
    lista = [a for a in dados["telemetria"] if a.get("t_rel") is not None and a.get("telemetria")]
    return sorted(lista, key=lambda a: a["t_rel"])


def svg(largura: int, altura: int, corpo: str, titulo: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {largura} {altura}" '
        f'width="{largura}" height="{altura}" role="img" aria-label="{titulo}">\n'
        f"<title>{titulo}</title>\n{corpo}</svg>\n"
    )


def subscritos(conteudo: str) -> str:
    """Converte a notação θ_{a} em texto com subscrito (tspan rebaixado)."""
    import re
    partes = re.split(r"_\{([^}]*)\}", conteudo)
    saida, rebaixado = [], False
    for i, parte in enumerate(partes):
        if i % 2:
            saida.append(f'<tspan dy="4" font-size="76%">{parte}</tspan>')
            rebaixado = True
        elif parte:
            saida.append(f'<tspan dy="-4">{parte}</tspan>' if rebaixado else parte)
            rebaixado = False
    return "".join(saida)


def texto(x, y, conteudo, cor, tamanho=14, peso=400, ancora="start", familia=FONTE, extra=""):
    conteudo = subscritos(conteudo)
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" fill="{cor}" font-family="{familia}" font-size="{tamanho}" '
        f'font-weight="{peso}" text-anchor="{ancora}" {extra}>{conteudo}</text>\n'
    )


def caminho(pontos, cor, largura=2.0, extra=""):
    d = " ".join(f"{'M' if i == 0 else 'L'}{x:.1f},{y:.1f}" for i, (x, y) in enumerate(pontos))
    return (
        f'<path d="{d}" fill="none" stroke="{cor}" stroke-width="{largura}" '
        f'stroke-linejoin="round" stroke-linecap="round" {extra}/>\n'
    )


def seta(x1, y1, x2, y2, cor, largura=1.6):
    """Linha com ponta de seta desenhada como triângulo (sem marcadores, que variam entre leitores)."""
    ang = math.atan2(y2 - y1, x2 - x1)
    tam = 9
    px, py = x2 - tam * math.cos(ang), y2 - tam * math.sin(ang)
    esq = (px + tam * 0.5 * math.sin(ang), py - tam * 0.5 * math.cos(ang))
    dir_ = (px - tam * 0.5 * math.sin(ang), py + tam * 0.5 * math.cos(ang))
    return (
        f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{px:.1f}" y2="{py:.1f}" stroke="{cor}" stroke-width="{largura}"/>\n'
        f'<path d="M{x2:.1f},{y2:.1f} L{esq[0]:.1f},{esq[1]:.1f} L{dir_[0]:.1f},{dir_[1]:.1f} Z" fill="{cor}"/>\n'
    )


# -----------------------------------------------------------------------------
# Banner
# -----------------------------------------------------------------------------

def desenhar_robo(c: dict, eixo_x: float, eixo_y: float, inclinacao_graus: float) -> str:
    """Vista lateral do robô em escala (12 px por cm), inclinado em torno do eixo das rodas."""
    cm = 13.0
    partes = []

    def ret(x0, y0, x1, y1, preenchimento, contorno=None, raio=1.5):
        # coordenadas em cm, y para cima a partir do eixo
        x, y = x0 * cm, -y1 * cm
        w, h = (x1 - x0) * cm, (y1 - y0) * cm
        traco = f'stroke="{contorno}" stroke-width="1.5"' if contorno else ""
        return f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{raio}" fill="{preenchimento}" {traco}/>\n'

    # Colunas, bandejas (base 2,25 cm acima do eixo; meio vazia; topo a 15,25 cm)
    for x in (-3.0, 3.0):
        partes.append(f'<line x1="{x*cm:.1f}" y1="{-2.5*cm:.1f}" x2="{x*cm:.1f}" y2="{-15.0*cm:.1f}" stroke="{c["tinta2"]}" stroke-width="2"/>\n')
    partes.append(ret(-3.6, 2.25, 3.6, 2.6, c["tinta"]))
    partes.append(ret(-3.6, 10.15, 3.6, 10.45, c["tinta2"]))
    partes.append(ret(-3.6, 14.95, 3.6, 15.25, c["tinta"]))
    # Placa única com Nano, sensor e ponte H na bandeja inferior
    partes.append(ret(-3.1, 2.6, 3.1, 3.0, c["cartao"], c["tinta2"], 1))
    partes.append(ret(-2.6, 3.0, 0.6, 3.45, c["tinta2"], None, 1))
    partes.append(ret(1.0, 3.0, 1.9, 3.35, c["destaque"], None, 1))
    partes.append(ret(2.1, 3.0, 2.8, 3.55, c["tinta2"], None, 1))
    # Duas células 18650 deitadas no topo (vistas de topo do cilindro)
    for x in (-1.0, 1.0):
        partes.append(
            f'<circle cx="{x*cm:.1f}" cy="{-16.2*cm:.1f}" r="{0.92*cm:.1f}" fill="{c["destaque"]}" '
            f'fill-opacity="0.16" stroke="{c["destaque"]}" stroke-width="2"/>\n'
        )
        partes.append(f'<circle cx="{x*cm:.1f}" cy="{-16.2*cm:.1f}" r="2.2" fill="{c["destaque"]}"/>\n')

    corpo = "".join(partes)
    grupo = f'<g transform="translate({eixo_x:.1f},{eixo_y:.1f}) rotate({inclinacao_graus:.1f})">\n{corpo}</g>\n'

    # Referência vertical e arco do ângulo
    a = math.radians(inclinacao_graus)
    topo = 19.6 * cm
    ref = (
        f'<line x1="{eixo_x:.1f}" y1="{eixo_y:.1f}" x2="{eixo_x:.1f}" y2="{eixo_y - topo:.1f}" '
        f'stroke="{c["tinta2"]}" stroke-width="1" stroke-opacity="0.6"/>\n'
        f'<line x1="{eixo_x:.1f}" y1="{eixo_y:.1f}" x2="{eixo_x + topo * math.sin(a):.1f}" y2="{eixo_y - topo * math.cos(a):.1f}" '
        f'stroke="{c["destaque"]}" stroke-width="1" stroke-opacity="0.6"/>\n'
    )
    r_arco = 19.0 * cm
    xa, ya = eixo_x + r_arco * math.sin(a), eixo_y - r_arco * math.cos(a)
    arco = (
        f'<path d="M{eixo_x:.1f},{eixo_y - r_arco:.1f} A{r_arco:.1f},{r_arco:.1f} 0 0 1 {xa:.1f},{ya:.1f}" '
        f'fill="none" stroke="{c["destaque"]}" stroke-width="2"/>\n'
    )
    rotulo = texto(eixo_x + r_arco * math.sin(a / 2) + 4, eixo_y - r_arco * math.cos(a / 2) - 10, "θ", c["tinta"], 20, 600, "middle")

    # Roda (raio 3,25 cm) com cubo e raios
    rr = 3.25 * cm
    roda = (
        f'<circle cx="{eixo_x:.1f}" cy="{eixo_y:.1f}" r="{rr:.1f}" fill="{c["cartao"]}" stroke="{c["tinta"]}" stroke-width="2.5"/>\n'
        f'<circle cx="{eixo_x:.1f}" cy="{eixo_y:.1f}" r="{rr - 7:.1f}" fill="none" stroke="{c["tinta2"]}" stroke-width="1"/>\n'
    )
    for k in range(5):
        ang = math.radians(90 + k * 72)
        roda += (
            f'<line x1="{eixo_x:.1f}" y1="{eixo_y:.1f}" x2="{eixo_x + (rr - 7) * math.cos(ang):.1f}" '
            f'y2="{eixo_y - (rr - 7) * math.sin(ang):.1f}" stroke="{c["tinta2"]}" stroke-width="1"/>\n'
        )
    roda += f'<circle cx="{eixo_x:.1f}" cy="{eixo_y:.1f}" r="5" fill="{c["tinta"]}"/>\n'
    chao = f'<line x1="{eixo_x - 130:.1f}" y1="{eixo_y + rr:.1f}" x2="{eixo_x + 130:.1f}" y2="{eixo_y + rr:.1f}" stroke="{c["eixo"]}" stroke-width="1.5"/>\n'
    return ref + grupo + arco + rotulo + roda + chao


def banner(c: dict) -> str:
    L, A = 1280, 360
    corpo = f'<rect x="0.5" y="0.5" width="{L-1}" height="{A-1}" rx="16" fill="{c["cartao"]}" stroke="{c["borda"]}"/>\n'
    corpo += texto(64, 118, "Robô equilibrista", c["tinta"], 60, 700, extra='letter-spacing="-1"')
    corpo += texto(66, 162, "Pêndulo invertido de duas rodas, estabilizado por um controlador PID", c["tinta2"], 22)
    corpo += texto(66, 198, "Arduino Nano  ·  MPU6050  ·  MX1508  ·  2 × 18650", c["tinta2"], 16, 400, familia=MONO)

    # Inclinação real do teste 11 (primeiros 34 s, antes do puxão do cabo USB)
    dados = amostras(carregar("11_teste11"))
    trecho = [a for a in dados if a["t_rel"] <= 34.0 and a["fase"] == "equilibrando"]
    x0, x1, yc, escala = 66.0, 780.0, 282.0, 9.0   # 9 px por grau, faixa visível ±4°
    t_max = trecho[-1]["t_rel"]
    pontos = [(x0 + (a["t_rel"] / t_max) * (x1 - x0), yc - max(-4.0, min(4.0, a["telemetria"]["angulo"])) * escala) for a in trecho]
    corpo += f'<line x1="{x0}" y1="{yc}" x2="{x1}" y2="{yc}" stroke="{c["eixo"]}" stroke-width="1"/>\n'
    corpo += caminho(pontos, c["destaque"], 2)
    desvio = statistics.pstdev(a["telemetria"]["angulo"] for a in trecho)
    corpo += texto(66, 334, f"θ: inclinação medida no teste 11, {virgula(t_max, 0)} s em pé, desvio padrão de {virgula(desvio)}°", c["tinta2"], 14)

    corpo += desenhar_robo(c, eixo_x=1040.0, eixo_y=290.0, inclinacao_graus=8.0)
    return svg(L, A, corpo, "Robô equilibrista: pêndulo invertido de duas rodas controlado por PID")


# -----------------------------------------------------------------------------
# Diagrama da malha de controle
# -----------------------------------------------------------------------------

def caixa(c, x, y, w, h, titulo, detalhe, realce=False):
    fundo = c["fundo"]
    borda = c["destaque"] if realce else c["borda"]
    s = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{fundo}" stroke="{borda}" stroke-width="{1.8 if realce else 1.2}"/>\n'
    s += texto(x + w / 2, y + 36, titulo, c["tinta"], 17, 600, "middle")
    s += texto(x + w / 2, y + 64, detalhe, c["tinta2"], 13.5, 400, "middle", MONO)
    return s


def malha(c: dict) -> str:
    L, A = 1280, 548
    w, h = 250, 90
    xs = [50, 360, 670, 980]
    yt, yk, yb = 86, 230, 364
    corpo = f'<rect x="0.5" y="0.5" width="{L-1}" height="{A-1}" rx="16" fill="{c["cartao"]}" stroke="{c["borda"]}"/>\n'
    # Região do microcontrolador
    corpo += f'<rect x="30" y="40" width="{L-60}" height="290" rx="12" fill="{c["destaque"]}" fill-opacity="0.06" stroke="{c["destaque"]}" stroke-opacity="0.35"/>\n'
    corpo += texto(50, 68, "Arduino Nano  ·  um ciclo a cada 5 ms (200 Hz), disparado pelo pino INT do sensor", c["tinta2"], 14, 600)
    corpo += texto(50, yb - 14, "Mundo físico", c["tinta2"], 14, 600)

    corpo += caixa(c, xs[0], yt, w, h, "Sensor MPU6050", "ω e aceleração, I²C")
    corpo += caixa(c, xs[1], yt, w, h, "Filtro complementar", "θ = γ(θ + ω·Δt) + (1−γ)·θ_{a}")
    corpo += caixa(c, xs[2], yt, w, h, "Controlador PID", "u = K_{p}·e + K_{i}∫e dt + K_{d}·ω_{f}", realce=True)
    corpo += caixa(c, xs[3], yt, w, h, "Zona morta e PWM", "|u| → pwm_mínimo…255")
    corpo += caixa(c, xs[2], yk, w, 76, "Laço de velocidade", "θ_{alvo} = θ_{eq} − K_{v}·v̂")
    corpo += caixa(c, xs[3], yb, w, h, "Ponte H MX1508", "D9/D10 e D3/D11")
    corpo += caixa(c, xs[2], yb, w, h, "Motores TT e rodas", "torque no eixo")
    corpo += caixa(c, xs[1], yb, w, h, "Corpo do robô", "pêndulo invertido")

    cy = yt + h / 2
    corpo += seta(xs[0] + w, cy, xs[1], cy, c["tinta2"])
    corpo += texto((xs[0] + w + xs[1]) / 2, cy - 10, "ω, a", c["tinta2"], 13, 400, "middle", MONO)
    corpo += seta(xs[1] + w, cy, xs[2], cy, c["tinta2"])
    corpo += texto((xs[1] + w + xs[2]) / 2, cy - 10, "θ, ω_{f}", c["tinta2"], 13, 400, "middle", MONO)
    corpo += seta(xs[2] + w, cy, xs[3], cy, c["destaque"], 2)
    corpo += texto((xs[2] + w + xs[3]) / 2, cy - 10, "u", c["tinta2"], 13, 400, "middle", MONO)
    # Zona morta -> ponte H (desce pela direita)
    xd = xs[3] + w / 2
    corpo += seta(xd, yt + h, xd, yb, c["tinta2"])
    corpo += texto(xd + 10, yb - 40, "PWM", c["tinta2"], 13, 400, "start", MONO)
    # Derivação do comando para o laço de velocidade
    yv = yk + 38
    corpo += f'<line x1="{xd}" y1="{yv}" x2="{xs[2] + w + 9}" y2="{yv}" stroke="{c["tinta2"]}" stroke-width="1.6"/>\n'
    corpo += seta(xs[2] + w + 9, yv, xs[2] + w, yv, c["tinta2"])
    corpo += texto((xs[2] + w + xd) / 2, yv - 10, "v̂", c["tinta2"], 13, 400, "middle", MONO)
    corpo += seta(xs[2] + w / 2, yk, xs[2] + w / 2, yt + h, c["tinta2"])
    corpo += texto(xs[2] + w / 2 + 10, yk - 16, "θ_{alvo}", c["tinta2"], 13, 400, "start", MONO)
    # Parte física, da direita para a esquerda
    cb = yb + h / 2
    corpo += seta(xs[3], cb, xs[2] + w, cb, c["tinta2"])
    corpo += seta(xs[2], cb, xs[1] + w, cb, c["tinta2"])
    # Realimentação: corpo -> sensor
    xr = xs[0] + w / 2
    corpo += f'<line x1="{xs[1]}" y1="{cb}" x2="{xr}" y2="{cb}" stroke="{c["destaque"]}" stroke-width="2"/>\n'
    corpo += seta(xr, cb, xr, yt + h, c["destaque"], 2)
    corpo += texto(xr + 10, cb - 10, "inclinação real", c["tinta2"], 13, 400, "start")

    legenda = [
        "θ: inclinação estimada (°) · ω: velocidade angular do giroscópio (°/s) · θ_{a}: ângulo pelo acelerômetro (°) · γ = 0,98 · Δt = 5 ms",
        "e = θ − θ_{alvo} (°) · u: comando de −255 a 255 · ω_{f}: ω após filtro passa-baixas · θ_{eq}: ângulo de equilíbrio (°)",
        "K_{p}, K_{i}, K_{d}: ganhos do PID · K_{v}: ganho do laço de velocidade · v̂: velocidade estimada a partir de u · PWM: modulação por largura de pulso",
    ]
    for i, linha in enumerate(legenda):
        corpo += texto(50, 482 + 22 * i, linha, c["tinta2"], 12.5, 400, "start", MONO)
    return svg(L, A, corpo, "Malha de controle do robô equilibrista")


# -----------------------------------------------------------------------------
# Gráficos
# -----------------------------------------------------------------------------

def metricas_comparaveis() -> list[dict]:
    """Desvio padrão da inclinação na mesma janela de tempo para todos os testes."""
    resultado = []
    for n in TESTES:
        dados = carregar(n)
        janela = [a for a in amostras(dados) if a["t_rel"] <= JANELA_COMPARACAO_S]
        em_pe = [a["telemetria"]["angulo"] for a in janela if a["fase"] == "equilibrando"]
        p = dados["parametros_finais"]
        resultado.append({
            "teste": int(n.split("teste")[1]),
            "desvio": statistics.pstdev(em_pe),
            "em_pe": 100.0 * len(em_pe) / len(janela),
            "duracao": min(JANELA_COMPARACAO_S, dados["duracao_video_s"]),
            "final": p["kp"] == 32.0 and p["ki"] == 70.0 and p["kd"] == 1.8,
        })
    return resultado


def grafico_evolucao(c: dict, m: list[dict]) -> str:
    L, A = 1000, 430
    esq, dir_, topo, base = 72, 24, 86, 360
    y_max = 5.0
    corpo = f'<rect x="0" y="0" width="{L}" height="{A}" fill="{c["fundo"]}"/>\n'
    # Legenda
    corpo += f'<rect x="{esq}" y="26" width="12" height="12" rx="3" fill="{c["destaque"]}"/>\n'
    corpo += texto(esq + 20, 37, "Configuração final: Kp 32, Ki 70, Kd 1,80", c["tinta"], 14)
    corpo += f'<rect x="{esq + 330}" y="26" width="12" height="12" rx="3" fill="{c["contexto"]}"/>\n'
    corpo += texto(esq + 350, 37, "Tentativas anteriores", c["tinta"], 14)
    corpo += texto(esq, 64, "Desvio padrão da inclinação enquanto em pé (°), menor é melhor", c["tinta2"], 13)
    # Grade e eixo
    for v in range(0, 6):
        y = base - (v / y_max) * (base - topo)
        corpo += f'<line x1="{esq}" y1="{y:.1f}" x2="{L - dir_}" y2="{y:.1f}" stroke="{c["grade"] if v else c["eixo"]}" stroke-width="1"/>\n'
        corpo += texto(esq - 10, y + 4, f"{v}°", c["tinta2"], 12, 400, "end", extra='style="font-variant-numeric: tabular-nums"')
    banda = (L - dir_ - esq) / len(m)
    larg = 24
    for i, item in enumerate(m):
        cx = esq + banda * (i + 0.5)
        altura = (item["desvio"] / y_max) * (base - topo)
        cor = c["destaque"] if item["final"] else c["contexto"]
        x, y = cx - larg / 2, base - altura
        r = 4
        corpo += (
            f'<path d="M{x:.1f},{base} L{x:.1f},{y + r:.1f} Q{x:.1f},{y:.1f} {x + r:.1f},{y:.1f} '
            f'L{x + larg - r:.1f},{y:.1f} Q{x + larg:.1f},{y:.1f} {x + larg:.1f},{y + r:.1f} L{x + larg:.1f},{base} Z" fill="{cor}"/>\n'
        )
        corpo += texto(cx, base + 22, f"{item['teste']}", c["tinta2"], 13, 400, "middle")
        if item["final"]:
            corpo += texto(cx, y - 10, f"{virgula(item['desvio'])}°", c["tinta"], 13, 600, "middle")
    corpo += texto(esq + (L - dir_ - esq) / 2, base + 46, "Teste", c["tinta2"], 13, 400, "middle")
    corpo += texto(esq, A - 8, "Primeiros 23 s de cada gravação. Os testes 1 e 2 foram gravados por 9 e 12 s.", c["tinta2"], 12)
    return svg(L, A, corpo, "Desvio padrão da inclinação nos testes 1 a 11")


def grafico_teste11(c: dict) -> str:
    """Os 41,8 s do teste 11, com os três momentos em que o robô foi tirado do lugar."""
    L, A = 1000, 450
    esq, dir_, topo, base = 64, 24, 88, 372
    t_max, y_min, y_max = 42.0, -12.0, 14.0
    dados = amostras(carregar("11_teste11"))
    exec1 = [a for a in dados if a["t_rel"] <= 41.96 and a["fase"] == "equilibrando"]
    # a curva termina quando a roda sai da mesa (primeiro |θ| > 10° depois de 40 s)
    em_pe = []
    for a in exec1:
        em_pe.append(a)
        if a["t_rel"] > 40.0 and abs(a["telemetria"]["angulo"]) > 10.0:
            break

    def px(t):
        return esq + (t / t_max) * (L - dir_ - esq)

    def py(v):
        return base - ((v - y_min) / (y_max - y_min)) * (base - topo)

    def ponto(t):
        a = min(em_pe, key=lambda x: abs(x["t_rel"] - t))
        return a["t_rel"], a["telemetria"]["angulo"]

    calmo = [a["telemetria"]["angulo"] for a in em_pe if 15.0 <= a["t_rel"] <= 34.0]
    desvio_calmo = statistics.pstdev(calmo)
    inicio, fim_em_pe = exec1[0]["t_rel"], exec1[-1]["t_rel"]

    corpo = f'<rect x="0" y="0" width="{L}" height="{A}" fill="{c["fundo"]}"/>\n'
    corpo += texto(esq, 22, "Teste 11 com a configuração final (Kp 32, Ki 70, Kd 1,80): inclinação θ medida pelo robô", c["tinta2"], 13)
    # Chave com o tempo em pé
    yc = 60
    corpo += caminho([(px(inicio), yc + 7), (px(inicio), yc), (px(fim_em_pe), yc), (px(fim_em_pe), yc + 7)], c["tinta2"], 1.2)
    corpo += texto((px(inicio) + px(fim_em_pe)) / 2, yc - 10, f"{virgula(fim_em_pe - inicio, 1)} s seguidos em pé", c["tinta"], 15, 600, "middle")
    # Grade, eixos e faixa de ±1°
    for v in (-10, -5, 0, 5, 10):
        corpo += f'<line x1="{esq}" y1="{py(v):.1f}" x2="{L - dir_}" y2="{py(v):.1f}" stroke="{c["eixo"] if v == 0 else c["grade"]}" stroke-width="1"/>\n'
        corpo += texto(esq - 10, py(v) + 4, f"{v}°".replace("-", "−"), c["tinta2"], 12, 400, "end")
    for t in range(0, 45, 5):
        corpo += texto(px(t), base + 22, f"{t}", c["tinta2"], 12, 400, "middle")
    corpo += texto(esq + (L - dir_ - esq) / 2, base + 46, "Tempo (s)", c["tinta2"], 13, 400, "middle")
    corpo += f'<rect x="{esq}" y="{py(1):.1f}" width="{L - dir_ - esq}" height="{py(-1) - py(1):.1f}" fill="{c["destaque"]}" fill-opacity="0.10"/>\n'
    corpo += texto(esq + 6, py(-1) + 14, "±1°", c["tinta2"], 11)
    # Trecho calmo
    yq = py(2.9)
    corpo += caminho([(px(15), yq + 6), (px(15), yq), (px(34), yq), (px(34), yq + 6)], c["tinta2"], 1.2)
    corpo += texto((px(15) + px(34)) / 2, yq - 8, f"Entre 15 e 34 s: desvio padrão de {virgula(desvio_calmo)}°", c["tinta2"], 12, 400, "middle")
    # Curva
    pontos = [(px(a["t_rel"]), py(max(y_min, min(y_max, a["telemetria"]["angulo"])))) for a in em_pe]
    corpo += caminho(pontos, c["destaque"], 2)
    # Eventos: ponto na curva e rótulo de duas linhas
    t1, v1 = ponto(11.62)
    t2, v2 = ponto(35.74)
    retorno = next(a["t_rel"] for a in em_pe if a["t_rel"] > t2 and abs(a["telemetria"]["angulo"]) < 1.0 and a["t_rel"] > t2 + 1.0)
    t3, v3 = em_pe[-1]["t_rel"], em_pe[-1]["telemetria"]["angulo"]
    eventos = [
        (t1, v1, "start", px(t1) + 12, py(-4.6), "Empurrão com o dedo", f"{virgula(v1)}°, de volta ao lugar em 0,46 s"),
        (t2, v2, "end", px(t2) - 12, py(11.0), "Cabo USB puxou", f"+{virgula(v2)}°, abaixo de 1° de novo em {virgula(retorno - t2, 1)} s"),
        (t3, v3, "end", px(t3) - 12, py(-8.6), "Roda saiu da mesa", f"queda aos {virgula(41.96)} s"),
    ]
    for t, v, ancora, xr, yr, titulo, detalhe in eventos:
        corpo += f'<circle cx="{px(t):.1f}" cy="{py(v):.1f}" r="5" fill="{c["destaque"]}" stroke="{c["fundo"]}" stroke-width="2"/>\n'
        corpo += texto(xr, yr, titulo, c["tinta"], 13, 600, ancora)
        corpo += texto(xr, yr + 17, detalhe, c["tinta2"], 12, 400, ancora)
    return svg(L, A, corpo, f"Inclinação do robô no teste 11: {virgula(fim_em_pe - inicio, 1)} segundos em pé, com empurrão, puxão do cabo e queda ao sair da mesa")


# -----------------------------------------------------------------------------
# Animação do teste 11 (vídeo da webcam + telemetria sincronizada)
# -----------------------------------------------------------------------------

def animacao(video: Path, saida: Path, inicio=8.5, fim=15.5, fps=15) -> None:
    from PIL import Image, ImageDraw, ImageFont

    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg não encontrado")
    c = TEMAS["escuro"]
    fontes = Path("/usr/share/fonts/truetype/noto")
    f_titulo = ImageFont.truetype(str(fontes / "NotoSans-Bold.ttf"), 19)
    f_texto = ImageFont.truetype(str(fontes / "NotoSans-Regular.ttf"), 15)
    f_valor = ImageFont.truetype(str(fontes / "NotoSansMono-Bold.ttf"), 30)
    f_mono = ImageFont.truetype(str(fontes / "NotoSansMono-Regular.ttf"), 14)

    dados = [a for a in amostras(carregar("11_teste11")) if a["fase"] == "equilibrando"]
    ts = [a["t_rel"] for a in dados]
    angs = [a["telemetria"]["angulo"] for a in dados]

    def angulo_em(t):
        for i in range(1, len(ts)):
            if ts[i] >= t:
                f = (t - ts[i - 1]) / max(1e-6, ts[i] - ts[i - 1])
                return angs[i - 1] + f * (angs[i] - angs[i - 1])
        return angs[-1]

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        subprocess.run(
            ["ffmpeg", "-v", "error", "-ss", str(inicio), "-i", str(video), "-t", str(fim - inicio),
             "-vf", f"fps={fps},scale=432:324", str(tmp / "q%04d.png")],
            check=True,
        )
        quadros = sorted(tmp.glob("q*.png"))
        L, A = 820, 364
        gx0, gx1, gy0, gy1 = 480, 796, 150, 318
        y_lim = 2.5
        for i, q in enumerate(quadros):
            t = inicio + i / fps
            img = Image.new("RGB", (L, A), c["fundo"])
            d = ImageDraw.Draw(img)
            img.paste(Image.open(q).convert("RGB"), (20, 20))
            d.rounded_rectangle((20, 20, 452, 344), radius=10, outline=c["borda"], width=1)
            d.text((480, 22), "Teste 11, configuração final", font=f_titulo, fill=c["tinta"])
            d.text((480, 50), "Kp 32 · Ki 70 · Kd 1,80", font=f_mono, fill=c["tinta2"])
            ang = angulo_em(t)
            d.text((480, 80), f"θ = {ang:+.2f}°".replace(".", ","), font=f_valor, fill=c["tinta"])
            d.text((700, 92), f"t = {t:4.1f} s".replace(".", ","), font=f_mono, fill=c["tinta2"])
            # Gráfico rolante do ângulo no trecho
            def gx(tt):
                return gx0 + (tt - inicio) / (fim - inicio) * (gx1 - gx0)

            def gy(v):
                return gy1 - (max(-y_lim, min(y_lim, v)) + y_lim) / (2 * y_lim) * (gy1 - gy0)

            for v in (-2, -1, 0, 1, 2):
                d.line((gx0, gy(v), gx1, gy(v)), fill=c["eixo"] if v == 0 else c["grade"], width=1)
                d.text((gx0 - 6, gy(v) - 8), f"{v}°", font=f_mono, fill=c["tinta2"], anchor="ra")
            pts = [(gx(tt), gy(a)) for tt, a in zip(ts, angs) if inicio <= tt <= t]
            if len(pts) > 1:
                d.line(pts, fill=c["destaque"], width=2, joint="curve")
            d.ellipse((gx(t) - 5, gy(ang) - 5, gx(t) + 5, gy(ang) + 5), fill=c["destaque"], outline=c["fundo"], width=2)
            if 11.4 <= t <= 13.4:
                d.text((480, 120), "empurrão com o dedo: volta ao lugar em 0,5 s", font=f_texto, fill=c["tinta"])
            d.text((gx0, 328), "medição do robô, sincronizada", font=f_texto, fill=c["tinta2"])
            img.save(tmp / f"c{i:04d}.png")
        paleta = tmp / "paleta.png"
        subprocess.run(["ffmpeg", "-v", "error", "-framerate", str(fps), "-i", str(tmp / "c%04d.png"),
                        "-vf", "palettegen=max_colors=128:stats_mode=diff", "-y", str(paleta)], check=True)
        subprocess.run(["ffmpeg", "-v", "error", "-framerate", str(fps), "-i", str(tmp / "c%04d.png"), "-i", str(paleta),
                        "-lavfi", "paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle", "-loop", "0", "-y", str(saida)],
                       check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--video", type=Path, help="11_teste11.mp4 para gerar docs/teste11.gif")
    args = parser.parse_args()

    DOCS.mkdir(exist_ok=True)
    m = metricas_comparaveis()
    for nome, c in TEMAS.items():
        (DOCS / f"banner-{nome}.svg").write_text(banner(c), encoding="utf-8")
        (DOCS / f"malha-controle-{nome}.svg").write_text(malha(c), encoding="utf-8")
        (DOCS / f"evolucao-testes-{nome}.svg").write_text(grafico_evolucao(c, m), encoding="utf-8")
        (DOCS / f"teste11-{nome}.svg").write_text(grafico_teste11(c), encoding="utf-8")
    for item in m:
        print(f"teste {item['teste']:2d}: desvio {virgula(item['desvio'])}°, em pé {virgula(item['em_pe'], 1)}% de {virgula(item['duracao'], 1)} s")
    if args.video:
        animacao(args.video, DOCS / "teste11.gif")
        print("animação:", DOCS / "teste11.gif")


if __name__ == "__main__":
    main()
