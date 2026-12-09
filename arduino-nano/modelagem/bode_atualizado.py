#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Modelo eletromecanico atualizado do robo autobalanceado de duas rodas e
analise por diagrama de Bode comparando:
  - Modelo 0: preliminar do artigo/script original (m_B = 0.2421 kg, V_MAX = 4.5 V)
  - Modelo 1: hardware real medido inicial com baterias azuis (m_total = 0.378 kg, Teste 1)
  - Modelo 2: hardware real final apos troca de baterias +20 g (m_total = 0.398 kg, pack 7.4-8.0 V, Testes 2-11)

Inclui avaliacao do controlador vencedor experimental (Teste 9 / Teste 11):
  kp = 32.0 PWM/°, ki = 70.0 PWM/(°.s), kd = 1.80 PWM.s/°,
  kv = 0.012 °/PWM, pwm_minimo = 34 PWM, filtro_termo_d = 70.0 Hz (Nf = 439.82 rad/s).

Executa de forma autonoma e salva os graficos PNG no mesmo diretorio deste script.
"""

from __future__ import annotations

import argparse
import os
from dataclasses import dataclass

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from scipy import signal
from scipy.linalg import expm


DIR_SAIDA = os.path.dirname(os.path.abspath(__file__))


@dataclass(frozen=True)
class ParametrosRobo:
    nome: str
    # Motor CC + caixa de reducao
    V_NOM: float        # V, tensao de referencia do ensaio nominal do motor
    I_STALL: float      # A, corrente de bloqueio em V_NOM
    I_NOLOAD: float     # A, corrente sem carga em V_NOM
    RPM_NOLOAD: float   # rpm, velocidade de saida da caixa em vazio a V_NOM
    ETA: float          # adimensional, eficiencia estimada da transmissao
    V_MAX: float        # V, tensao efetiva maxima equivalente a PWM = 255
    # Rodas
    r: float            # m, raio da roda
    m_w: float          # kg, massa de uma roda
    J_rotor_ref: float  # kg.m^2, inercia do rotor/engrenagens refletida no eixo da roda (por roda)
    # Corpo que inclina
    m_B: float          # kg, massa do corpo que inclina
    l: float            # m, distancia do eixo das rodas ao centro de massa do corpo
    J_B: float          # kg.m^2, momento de inercia de arfagem do corpo em torno do CM
    m_0: float = 0.0    # kg, massa translacional sem inclinacao nao incluida em m_B
    g: float = 9.81     # m/s^2, aceleracao da gravidade


def calcular_propriedades_fisicas(massa_extra_baterias: float = 0.0) -> dict:
    """
    Calcula l e J_B pelo teorema dos eixos paralelos a partir da massa base
    medida (0.378 kg nos Testes 0-1 -> 0.398 kg com +0.020 kg das baterias
    douradas a partir do Teste 2), duas rodas (2 * 0.025 = 0.050 kg) e cotas
    medidas com paquimetro Disma (13.0 cm estrutural) e trena Starrett vertical
    no robo em pe (altura total ~21.0 cm do chao ao topo das baterias).
    """
    m_total_medida = 0.378 + massa_extra_baterias
    m_w_medida = 0.025
    m_B_medida = m_total_medida - 2.0 * m_w_medida  # 0.328 kg -> 0.348 kg

    h_bandejas = 0.130       # m (13.0 cm entre face inf. da Base_v40 e sup. da UpperNano_v40)
    y_base_inf = 0.0225      # m (5.5 cm do chao - 3.25 cm do raio da roda)
    y_sup_top = y_base_inf + h_bandejas  # 0.1525 m (15.25 cm acima do eixo)

    # (nome, massa [kg], y_cm [m], altura_vertical [m], profundidade_frente_tras [m])
    componentes = [
        ("2x Motorredutores TT 1:90 metal",             0.076, 0.0160,                      0.060, 0.022),
        ("Base_v40 (bandeja inferior)",                 0.028, y_base_inf + 0.005,          0.010, 0.065),
        ("Eletronica base (perfurada+Nano+MPU+MX1508)", 0.035, 0.0360,                      0.018, 0.055),
        ("4x Hastes verticais de ligacao",              0.015, 0.5 * (y_base_inf + y_sup_top), 0.125, 0.050),
        ("MidLevel_v40 (bandeja do meio vazia)",        0.020, 0.1050,                      0.005, 0.070),
        ("Chave/conector pequeno sob bandeja sup.",     0.008, 0.1400,                      0.014, 0.025),
        ("UpperNano_v40 (bandeja superior)",            0.021, y_sup_top - 0.0025,          0.005, 0.070),
        ("Suporte + 2x baterias 18650 (topo)",          0.115 + massa_extra_baterias, 0.1650, 0.025, 0.040),
        ("Fiacao e abracadeiras distribuidas",          0.010, 0.0950,                      0.110, 0.040),
    ]

    soma_m = sum(c[1] for c in componentes)
    if abs(soma_m - m_B_medida) > 1e-9:
        raise ValueError(f"Soma das massas ({soma_m:.4f}) difere de m_B ({m_B_medida:.4f})")

    l = sum(c[1] * c[2] for c in componentes) / soma_m
    J_B = sum(c[1] * ((c[2] - l) ** 2 + (c[3] ** 2 + c[4] ** 2) / 12.0) for c in componentes)
    J = J_B + m_B_medida * l ** 2

    return {
        "m_total": m_total_medida,
        "m_w": m_w_medida,
        "m_B": m_B_medida,
        "y_base_inf": y_base_inf,
        "y_sup_top": y_sup_top,
        "l": l,
        "J_B": J_B,
        "J": J,
        "componentes": componentes,
    }


def montar_modelo(p: ParametrosRobo) -> dict:
    """Calcula coeficientes eletromecanicos, funcoes de transferencia e matrizes de estado."""
    J_w = 0.5 * p.m_w * p.r ** 2
    Jw_eff = J_w + p.J_rotor_ref

    w0 = p.RPM_NOLOAD * 2.0 * np.pi / 60.0
    R = p.V_NOM / p.I_STALL
    Ke = (p.V_NOM - p.I_NOLOAD * R) / w0
    Kt = Ke  # aproximacao SI ideal (N.m/A == V.s/rad)

    M = p.m_0 + p.m_B + 2.0 * p.m_w + 2.0 * Jw_eff / p.r ** 2
    J = p.J_B + p.m_B * p.l ** 2
    a = p.m_B * p.l
    c = p.m_B * p.g * p.l
    Delta = M * J - a ** 2

    alpha = 2.0 * p.ETA * Kt / R
    beta = 2.0 * p.ETA * Kt * Ke / R

    d1 = beta * (M + J / p.r ** 2 + 2.0 * a / p.r) / Delta
    d2 = -M * c / Delta
    d3 = -beta * c / (p.r ** 2 * Delta)
    nG = -alpha * (M + a / p.r) / Delta

    num_Gv = np.array([nG, 0.0])
    den_Gv = np.array([1.0, d1, d2, d3])
    num_P = -num_Gv
    den_P = den_Gv.copy()

    # Condicao necessaria de Routh para estabilidade angular (termo independente)
    Ki_min_V = -d3 / num_P[0]

    # Espaco de estados x = [x, x_dot, theta, theta_dot]^T, entrada V
    Mmat = np.array([[M, a], [a, J]])
    Minv = np.linalg.inv(Mmat)
    Kb = np.array([[-beta / p.r ** 2, beta / p.r], [beta / p.r, -beta]])
    Bv = np.array([alpha / p.r, -alpha])
    Kg = np.array([0.0, c])

    A = np.zeros((4, 4))
    A[0, 1] = 1.0
    A[2, 3] = 1.0
    A[1, 1], A[1, 3] = (Minv @ Kb)[0]
    A[3, 1], A[3, 3] = (Minv @ Kb)[1]
    A[1, 2], A[3, 2] = Minv @ Kg
    B = np.zeros((4, 1))
    B[1, 0], B[3, 0] = Minv @ Bv

    return {
        "p": p,
        "J_w": J_w,
        "Jw_eff": Jw_eff,
        "w0": w0,
        "R": R,
        "Ke": Ke,
        "Kt": Kt,
        "M": M,
        "J": J,
        "a": a,
        "c": c,
        "Delta": Delta,
        "alpha": alpha,
        "beta": beta,
        "d1": d1,
        "d2": d2,
        "d3": d3,
        "nP": num_P[0],
        "num_P": num_P,
        "den_P": den_P,
        "polos_ma": np.roots(den_P),
        "Ki_min_V": Ki_min_V,
        "A": A,
        "B": B,
    }


def freqresp(num: np.ndarray, den: np.ndarray, w: np.ndarray) -> np.ndarray:
    _, H = signal.freqresp((num, den), w=w)
    return H


def pid_freq(w: np.ndarray, Kp: float, Ki: float, Kd: float, Nf: float) -> np.ndarray:
    s = 1j * np.asarray(w)
    return Kp + Ki / s + Kd * (Nf * s) / (s + Nf)


def pid_por_bode(mod: dict, wc: float, PM: float, q: float, Nf: float) -> tuple[float, float, float]:
    """Calcula Kp, Ki, Kd em unidades de V e rad para (wc, PM, q, Nf)."""
    Pwc = freqresp(mod["num_P"], mod["den_P"], np.array([wc]))[0]
    fase_P = np.angle(Pwc)
    fase_L_desejada = np.deg2rad(-180.0 + PM)
    fase_C = fase_L_desejada - fase_P
    tan_phi = np.tan(fase_C)

    z = Nf * 1j * wc / (Nf + 1j * wc)
    t = (tan_phi + q) / (z.imag - tan_phi * z.real)
    if t <= 0:
        raise ValueError(f"Combinacao wc={wc}, PM={PM}, q={q}, Nf={Nf} resulta em Kd <= 0.")

    F = 1.0 - 1j * q + t * z
    Kp = 1.0 / (abs(Pwc) * abs(F))
    Ki = Kp * q * wc
    Kd = Kp * t
    return float(Kp), float(Ki), float(Kd)


def fator_Vrad_para_PWMgrau(V_MAX: float, pwm_max: float = 255.0) -> float:
    """Converte ganho de [V/rad] para [PWM/grau] (analogWrite 0..255 <-> 0..V_MAX)."""
    return (pwm_max / V_MAX) * (np.pi / 180.0)


def polinomio_mf_angular(mod: dict, Kp: float, Ki: float, Kd: float, Nf: float) -> np.ndarray:
    Cnum = np.array([Kp + Kd * Nf, Kp * Nf + Ki, Ki * Nf])
    Cden_reduzido = np.array([1.0, Nf])
    term1 = np.polymul(mod["den_P"], Cden_reduzido)
    term2 = np.polymul(np.array([mod["nP"]]), Cnum)
    return np.polyadd(term1, term2)


def cruzamentos_e_margens(
    mod: dict,
    Kp: float,
    Ki: float,
    Kd: float,
    Nf: float,
    atraso_s: float = 0.0,
) -> list[tuple[float, float]]:
    w = np.logspace(-2, 4, 50000)
    P = freqresp(mod["num_P"], mod["den_P"], w)
    C = pid_freq(w, Kp, Ki, Kd, Nf)
    L = C * P * (np.exp(-1j * w * atraso_s) if atraso_s > 0 else 1.0)
    mag = np.abs(L)
    idx = np.where(np.diff(np.sign(mag - 1.0)) != 0)[0]
    fase_unwrap = np.unwrap(np.angle(L))
    resultados = []
    for k in idx:
        x1, x2 = np.log(w[k]), np.log(w[k + 1])
        y1, y2 = np.log(mag[k]), np.log(mag[k + 1])
        xcross = x1 + (0.0 - y1) * (x2 - x1) / (y2 - y1)
        wcross = float(np.exp(xcross))
        phase_cross = float(np.interp(xcross, np.log(w), fase_unwrap))
        pm = 180.0 + np.rad2deg(phase_cross)
        resultados.append((wcross, float(pm)))
    return resultados


def simular_pid(
    mod: dict,
    Kp: float,
    Ki: float,
    Kd: float,
    Nf: float,
    ts: float = 0.005,
    t_sim: float = 3.0,
    th0_deg: float = 5.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Simulacao linear em espaco de estados (ZOH exato) com saturacao +-V_MAX."""
    A, B = mod["A"], mod["B"]
    V_MAX = mod["p"].V_MAX
    n = int(round(t_sim / ts))
    aug = np.block([[A, B], [np.zeros((1, 5))]])
    Md = expm(aug * ts)
    Ad, Bd = Md[:4, :4], Md[:4, 4:5]

    state = np.array([[0.0], [0.0], [np.deg2rad(th0_deg)], [0.0]])
    integral = 0.0
    derivada_filtrada = 0.0
    # Filtro passa-baixas discreto por Euler implicito (identico ao firmware robo_equilibrista.ino)
    alfa_d = (ts * Nf) / (1.0 + ts * Nf)

    t = np.arange(n) * ts
    X = np.zeros((n, 4))
    U = np.zeros(n)

    for k in range(n):
        theta = float(state[2, 0])
        theta_dot = float(state[3, 0])
        derivada_filtrada += alfa_d * (theta_dot - derivada_filtrada)
        u_pre = Kp * theta + Ki * integral + Kd * derivada_filtrada
        u = float(np.clip(u_pre, -V_MAX, V_MAX))
        if abs(u_pre) < V_MAX or np.sign(theta) != np.sign(u_pre):
            integral += theta * ts
        X[k, :] = state.ravel()
        U[k] = u
        state = Ad @ state + Bd * u
    return t, X, U


def gerar_graficos(
    mod0: dict,
    mod1: dict,
    mod2_fin_j0: dict,
    mod2_fin_jrot: dict,
    ganhos: dict,
) -> list[str]:
    """Gera os 4 graficos comparativos atualizados em DIR_SAIDA."""
    arquivos = []

    # 1) Bode das plantas
    w = np.logspace(-1, 3, 1200)
    P0 = freqresp(mod0["num_P"], mod0["den_P"], w)
    P1 = freqresp(mod1["num_P"], mod1["den_P"], w)
    P2 = freqresp(mod2_fin_jrot["num_P"], mod2_fin_jrot["den_P"], w)

    fig, ax = plt.subplots(2, 1, figsize=(9.4, 6.8), sharex=True)
    ax[0].semilogx(w, 20 * np.log10(np.abs(P0)), "--", label=f"Modelo 0 Preliminar (m_B={mod0['p'].m_B:.3f} kg, l={mod0['p'].l*100:.2f} cm)")
    ax[0].semilogx(w, 20 * np.log10(np.abs(P1)), label=f"Modelo 1 Bat. Azuis (m_B={mod1['p'].m_B:.3f} kg, l={mod1['p'].l*100:.2f} cm, J_rot=0)")
    ax[0].semilogx(w, 20 * np.log10(np.abs(P2)), "-.", linewidth=2.0, label=f"Modelo 2 Final +20g (m_B={mod2_fin_jrot['p'].m_B:.3f} kg, l={mod2_fin_jrot['p'].l*100:.2f} cm, J_rot=4e-4)")
    ax[0].set_ylabel("Magnitude (dB)")
    ax[0].set_title("Diagrama de Bode — Evolucao da planta P(s) = Theta(s)/V(s)")
    ax[0].legend(fontsize=8.5)
    ax[0].grid(True, which="both", alpha=0.4)

    ax[1].semilogx(w, np.unwrap(np.angle(P0)) * 180 / np.pi, "--", label="Preliminar")
    ax[1].semilogx(w, np.unwrap(np.angle(P1)) * 180 / np.pi, label="Medido 0.378 kg")
    ax[1].semilogx(w, np.unwrap(np.angle(P2)) * 180 / np.pi, "-.", linewidth=2.0, label="Final 0.398 kg + J_rotor_ref")
    ax[1].set_ylabel("Fase (graus)")
    ax[1].set_xlabel("Frequencia (rad/s)")
    ax[1].grid(True, which="both", alpha=0.4)
    fig.tight_layout()
    p1_path = os.path.join(DIR_SAIDA, "bode_atualizado_planta.png")
    fig.savefig(p1_path, dpi=150)
    plt.close(fig)
    arquivos.append(p1_path)

    # 2) Bode de malha aberta compensada L(s) com atraso de 10 ms no hardware final (0.398 kg)
    w = np.logspace(-1, 3, 1600)
    delay = np.exp(-1j * w * 0.010)  # atraso digital ~10 ms (5 ms Ts + 4.8 ms DLPF)
    P2_j0 = freqresp(mod2_fin_j0["num_P"], mod2_fin_j0["den_P"], w) * delay
    P2_jr = freqresp(mod2_fin_jrot["num_P"], mod2_fin_jrot["den_P"], w) * delay

    Kp_b, Ki_b, Kd_b, Nf_b = ganhos["bode_0398"]
    L_bode = pid_freq(w, Kp_b, Ki_b, Kd_b, Nf_b) * P2_j0

    Kp_t7, Ki_t7, Kd_t7, Nf_t7 = ganhos["t7_6v8"]
    L_t7 = pid_freq(w, Kp_t7, Ki_t7, Kd_t7, Nf_t7) * P2_jr

    Kp_t9_25, Ki_t9_25, Kd_t9_25, Nf_25 = ganhos["t9_6v8_fd25"]
    L_t9_25 = pid_freq(w, Kp_t9_25, Ki_t9_25, Kd_t9_25, Nf_25) * P2_jr

    Kp_t9_70, Ki_t9_70, Kd_t9_70, Nf_70 = ganhos["t9_6v8_fd70"]
    L_t9_70 = pid_freq(w, Kp_t9_70, Ki_t9_70, Kd_t9_70, Nf_70) * P2_jr

    fig, ax = plt.subplots(2, 1, figsize=(9.4, 6.8), sharex=True)
    ax[0].semilogx(w, 20 * np.log10(np.abs(L_bode)), "--", label="Bode 0.398 kg (wc=8, PM=45°, q=1.5)")
    ax[0].semilogx(w, 20 * np.log10(np.abs(L_t7)), ":", linewidth=1.8, label="Teste 7 (25, 65, 1.50 @ 25 Hz) Vmax=6.8V")
    ax[0].semilogx(w, 20 * np.log10(np.abs(L_t9_25)), "-.", label="Ganhos T9 com filtro antigo 25 Hz (mais atraso)")
    ax[0].semilogx(w, 20 * np.log10(np.abs(L_t9_70)), linewidth=2.2, label="VENCEDOR Teste 9/11 (32, 70, 1.80 @ 70 Hz) Vmax=6.8V")
    ax[0].axhline(0.0, color="k", linestyle="--", linewidth=0.8)
    ax[0].set_ylabel("Magnitude |L(jw)| (dB)")
    ax[0].set_title("Malha L(s) = C(s)P(s)e^(-0.01s) — Impacto do filtro D (25 -> 70 Hz) e ganhos Teste 9")
    ax[0].legend(fontsize=8.3)
    ax[0].grid(True, which="both", alpha=0.4)

    ax[1].semilogx(w, np.unwrap(np.angle(L_bode)) * 180 / np.pi, "--", label="Bode")
    ax[1].semilogx(w, np.unwrap(np.angle(L_t7)) * 180 / np.pi, ":", linewidth=1.8, label="Teste 7 (25 Hz)")
    ax[1].semilogx(w, np.unwrap(np.angle(L_t9_25)) * 180 / np.pi, "-.", label="T9 @ 25 Hz")
    ax[1].semilogx(w, np.unwrap(np.angle(L_t9_70)) * 180 / np.pi, linewidth=2.2, label="VENCEDOR Teste 9/11 @ 70 Hz")
    ax[1].axhline(-180.0, color="k", linestyle="--", linewidth=0.8)
    ax[1].axhline(-135.0, color="gray", linestyle=":", linewidth=0.8)
    ax[1].set_ylim(-240, -60)
    ax[1].set_ylabel("Fase (graus)")
    ax[1].set_xlabel("Frequencia (rad/s)")
    ax[1].grid(True, which="both", alpha=0.4)
    fig.tight_layout()
    p2_path = os.path.join(DIR_SAIDA, "bode_atualizado_malha.png")
    fig.savefig(p2_path, dpi=150)
    plt.close(fig)
    arquivos.append(p2_path)

    # 3) Resposta temporal simulada no hardware final (m_total=0.398 kg, Vmax=6.8V)
    mod_sim = montar_modelo(ParametrosRobo(**{**mod2_fin_jrot["p"].__dict__, "V_MAX": 6.8}))
    mod_sim_bode = montar_modelo(ParametrosRobo(**{**mod2_fin_j0["p"].__dict__, "V_MAX": 6.8}))
    t1, X1, U1 = simular_pid(mod_sim_bode, Kp_b, Ki_b, Kd_b, Nf_b)
    t2, X2, U2 = simular_pid(mod_sim, Kp_t7, Ki_t7, Kd_t7, Nf_t7)
    t3, X3, U3 = simular_pid(mod_sim, Kp_t9_70, Ki_t9_70, Kd_t9_70, Nf_70)

    fig, ax = plt.subplots(3, 1, figsize=(9.4, 7.6), sharex=True)
    ax[0].plot(t1, np.rad2deg(X1[:, 2]), "--", label="Bode 0.398 kg (q=1.5)")
    ax[0].plot(t2, np.rad2deg(X2[:, 2]), ":", linewidth=1.8, label="Teste 7 (25, 65, 1.50 @ 25 Hz)")
    ax[0].plot(t3, np.rad2deg(X3[:, 2]), linewidth=2.1, label="VENCEDOR Teste 9/11 (32, 70, 1.80 @ 70 Hz)")
    ax[0].set_ylabel("theta (graus)")
    ax[0].set_title("Resposta simulada no chassi final 0.398 kg (theta_0 = 5°, Ts = 5 ms, Vmax = 6.8 V)")
    ax[0].legend(fontsize=8.5)
    ax[0].grid(True, alpha=0.4)

    ax[1].plot(t1, X1[:, 0], "--", label="Bode (q=1.5)")
    ax[1].plot(t2, X2[:, 0], ":", linewidth=1.8, label="Teste 7")
    ax[1].plot(t3, X3[:, 0], linewidth=2.1, label="VENCEDOR Teste 9/11")
    ax[1].set_ylabel("x (m)")
    ax[1].grid(True, alpha=0.4)

    ax[2].plot(t1, U1, "--", label="Bode")
    ax[2].plot(t2, U2, ":", linewidth=1.8, label="Teste 7")
    ax[2].plot(t3, U3, linewidth=2.1, label="VENCEDOR Teste 9/11")
    ax[2].set_ylabel("Tensao motor (V)")
    ax[2].set_xlabel("Tempo (s)")
    ax[2].grid(True, alpha=0.4)
    fig.tight_layout()
    p3_path = os.path.join(DIR_SAIDA, "bode_atualizado_resposta.png")
    fig.savefig(p3_path, dpi=150)
    plt.close(fig)
    arquivos.append(p3_path)

    # 4) Mapa de polos
    pmf_bode = np.roots(polinomio_mf_angular(mod2_fin_j0, Kp_b, Ki_b, Kd_b, Nf_b))
    pmf_t7 = np.roots(polinomio_mf_angular(mod2_fin_jrot, Kp_t7, Ki_t7, Kd_t7, Nf_t7))
    pmf_t9 = np.roots(polinomio_mf_angular(mod2_fin_jrot, Kp_t9_70, Ki_t9_70, Kd_t9_70, Nf_70))

    fig, ax = plt.subplots(figsize=(7.8, 5.3))
    ax.scatter(mod2_fin_jrot["polos_ma"].real, mod2_fin_jrot["polos_ma"].imag, marker="x", s=75, label="Malha aberta (0.398 kg, J_rot=4e-4)")
    ax.scatter(pmf_bode.real, pmf_bode.imag, marker="o", s=55, label="MF angular — Bode (q=1.5)")
    ax.scatter(pmf_t7.real, pmf_t7.imag, marker="^", s=60, label="MF angular — Teste 7 (25, 65, 1.50 @ 25 Hz)")
    ax.scatter(pmf_t9.real, pmf_t9.imag, marker="s", s=60, label="MF angular — VENCEDOR Teste 9/11 (32, 70, 1.80 @ 70 Hz)")
    ax.axvline(0.0, color="k", linestyle="--", linewidth=0.9)
    ax.set_xlim(-35.0, 10.0)
    ax.set_ylim(-15.0, 15.0)
    ax.set_xlabel("Parte real (1/s)")
    ax.set_ylabel("Parte imaginaria (rad/s)")
    ax.set_title("Polos dominantes — Hardware final (0.398 kg, l=9.81 cm)")
    ax.legend(fontsize=8.3)
    ax.grid(True, alpha=0.4)
    fig.tight_layout()
    p4_path = os.path.join(DIR_SAIDA, "bode_atualizado_polos.png")
    fig.savefig(p4_path, dpi=150)
    plt.close(fig)
    arquivos.append(p4_path)

    return arquivos


def main() -> None:
    parser = argparse.ArgumentParser(description="Analise Bode atualizada do robo equilibrista (0.378 -> 0.398 kg)")
    parser.add_argument("--sem-graficos", action="store_true", help="Nao salva arquivos PNG")
    args = parser.parse_args()

    fis_init = calcular_propriedades_fisicas(massa_extra_baterias=0.0)
    fis_final = calcular_propriedades_fisicas(massa_extra_baterias=0.020)

    p0 = ParametrosRobo(
        nome="Modelo 0 Preliminar (artigo/script original)",
        V_NOM=4.5, I_STALL=0.8, I_NOLOAD=0.09, RPM_NOLOAD=90.0, ETA=0.65, V_MAX=4.5,
        r=0.0325, m_w=0.025, J_rotor_ref=0.0,
        m_B=0.2421, l=0.0758, J_B=8.71e-4,
    )
    p1_init = ParametrosRobo(
        nome="Modelo 1 Inicial 0.378 kg (baterias azuis, J_rot=0)",
        V_NOM=4.5, I_STALL=0.8, I_NOLOAD=0.09, RPM_NOLOAD=90.0, ETA=0.65, V_MAX=4.5,
        r=0.0325, m_w=0.025, J_rotor_ref=0.0,
        m_B=fis_init["m_B"], l=fis_init["l"], J_B=fis_init["J_B"],
    )
    p2_fin_j0 = ParametrosRobo(
        nome="Modelo 2 Final 0.398 kg (+20g baterias douradas, J_rot=0)",
        V_NOM=4.5, I_STALL=0.8, I_NOLOAD=0.09, RPM_NOLOAD=90.0, ETA=0.65, V_MAX=4.5,
        r=0.0325, m_w=0.025, J_rotor_ref=0.0,
        m_B=fis_final["m_B"], l=fis_final["l"], J_B=fis_final["J_B"],
    )
    p2_fin_jrot = ParametrosRobo(
        nome="Modelo 2 Final 0.398 kg + inercia rotor TT 1:90 (J_rot=4e-4, ETA=0.55)",
        V_NOM=4.5, I_STALL=0.8, I_NOLOAD=0.09, RPM_NOLOAD=90.0, ETA=0.55, V_MAX=4.5,
        r=0.0325, m_w=0.025, J_rotor_ref=4.0e-4,
        m_B=fis_final["m_B"], l=fis_final["l"], J_B=fis_final["J_B"],
    )

    mod0 = montar_modelo(p0)
    mod1 = montar_modelo(p1_init)
    mod2_j0 = montar_modelo(p2_fin_j0)
    mod2_jrot = montar_modelo(p2_fin_jrot)

    print("=== EVOLUCAO DAS PROPRIEDADES FISICAS ===")
    for tag, f in [("Inicial (Bat. Azuis, T1)", fis_init), ("Final (+20g Bat. Douradas, T2-T11)", fis_final)]:
        print(f"  {tag}: m_total={f['m_total']:.3f} kg | m_B={f['m_B']:.3f} kg | l={f['l']*100:.2f} cm | J_B={f['J_B']:.4e} kg.m^2 | J={f['J']:.4e} kg.m^2")

    for label, mod in [
        ("Modelo 0 (Preliminar 0.292 kg)", mod0),
        ("Modelo 1 (Medido Inicial 0.378 kg, J_rot=0)", mod1),
        ("Modelo 2a (Final 0.398 kg, J_rot=0, ETA=0.65)", mod2_j0),
        ("Modelo 2b (Final 0.398 kg, J_rot=4e-4, ETA=0.55)", mod2_jrot),
    ]:
        print(f"\n--- {label} ---")
        print(f"M={mod['M']:.4f} kg | J={mod['J']:.4e} kg.m^2 | c=m_B*g*l={mod['c']:.4f} N.m | Polos MA={np.sort_complex(mod['polos_ma']).round(4)}")
        print(f"Ki_min(Routh)={mod['Ki_min_V']:.2f} V/(rad.s)")
        for nf_lbl, nf_val in [("Nf=157.08 (25 Hz)", 2.0 * np.pi * 25.0), ("Nf=439.82 (70 Hz)", 2.0 * np.pi * 70.0)]:
            Kp, Ki, Kd = pid_por_bode(mod, wc=8.0, PM=45.0, q=1.5, Nf=nf_val)
            print(f"  Bode (wc=8, PM=45, q=1.5, {nf_lbl}): V/rad -> Kp={Kp:.2f}, Ki={Ki:.2f}, Kd={Kd:.3f}")
            for vmax in (4.5, 6.8, 7.4):
                f = fator_Vrad_para_PWMgrau(vmax)
                print(f"    PWM/° @ Vmax={vmax:.1f}V: kp={Kp*f:.2f}, ki={Ki*f:.2f}, kd={Kd*f:.3f}")

    print("\n=== ANALISE INVERSA NO CHASSI FINAL (0.398 kg, Vpack = 7.4 a 8.0 V -> Vmax motor ~ 6.5 a 7.4 V) ===")
    conjuntos = [
        ("Teste 1/7 (base calma 25Hz)", 25.0, 65.0, 1.50, 25.0),
        ("Teste 9/11 com filtro antigo 25Hz", 32.0, 70.0, 1.80, 25.0),
        ("VENCEDOR Teste 9/11 (70Hz)", 32.0, 70.0, 1.80, 70.0),
        ("Teste 10 (passou do ponto, 70Hz)", 34.0, 75.0, 1.85, 70.0),
    ]
    for nome_c, kp_e, ki_e, kd_e, fd_hz in conjuntos:
        nf_e = 2.0 * np.pi * fd_hz
        print(f"\n[{nome_c}: kp={kp_e}, ki={ki_e}, kd={kd_e}, fd={fd_hz} Hz (Nf={nf_e:.1f} rad/s)]")
        for vmax in (6.5, 6.8, 7.4):
            f_inv = 1.0 / fator_Vrad_para_PWMgrau(vmax)
            Kp_v, Ki_v, Kd_v = kp_e * f_inv, ki_e * f_inv, kd_e * f_inv
            cr_ideal = cruzamentos_e_margens(mod2_jrot, Kp_v, Ki_v, Kd_v, nf_e, atraso_s=0.0)
            cr_delay = cruzamentos_e_margens(mod2_jrot, Kp_v, Ki_v, Kd_v, nf_e, atraso_s=0.010)
            pmf = np.roots(polinomio_mf_angular(mod2_jrot, Kp_v, Ki_v, Kd_v, nf_e))
            print(f"  Vmax={vmax:.1f}V (Kp={Kp_v:.2f}, Ki={Ki_v:.2f}, Kd={Kd_v:.3f}, Ki/Ki_min={Ki_v/mod2_jrot['Ki_min_V']:.2f}): LHP={bool(np.all(pmf.real < 0))} maxRe={max(pmf.real):.2f}")
            print(f"    Polos MF={np.sort_complex(pmf).round(2)}")
            print(f"    Cruz. ideal={[(round(w,1), round(pm,1)) for w,pm in cr_ideal]} | atraso 10ms={[(round(w,1), round(pm,1)) for w,pm in cr_delay]}")

    if not args.sem_graficos:
        Kp_b, Ki_b, Kd_b = pid_por_bode(mod2_j0, wc=8.0, PM=45.0, q=1.5, Nf=2.0 * np.pi * 70.0)
        f68_inv = 1.0 / fator_Vrad_para_PWMgrau(6.8)
        ganhos = {
            "bode_0398": (Kp_b, Ki_b, Kd_b, 2.0 * np.pi * 70.0),
            "t7_6v8": (25.0 * f68_inv, 65.0 * f68_inv, 1.50 * f68_inv, 2.0 * np.pi * 25.0),
            "t9_6v8_fd25": (32.0 * f68_inv, 70.0 * f68_inv, 1.80 * f68_inv, 2.0 * np.pi * 25.0),
            "t9_6v8_fd70": (32.0 * f68_inv, 70.0 * f68_inv, 1.80 * f68_inv, 2.0 * np.pi * 70.0),
        }
        arqs = gerar_graficos(mod0, mod1, mod2_j0, mod2_jrot, ganhos)
        print("\nGraficos gerados:")
        for a in arqs:
            print(f"  {a}")


if __name__ == "__main__":
    main()
