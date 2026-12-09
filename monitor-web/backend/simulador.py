"""Simulador físico em tempo real do robô equilibrista.

Reproduz a dinâmica simplificada de um pêndulo invertido sobre duas rodas e a
mesma malha de controle do firmware robo_equilibrista.ino (PID, filtro no termo
D, laço de velocidade, curva cúbica, rampa, zona morta e detecção de queda).
Permite visualizar o comportamento do circuito mesmo sem hardware conectado.
"""

from __future__ import annotations

import math
import random
import time
from typing import Any

from .protocolo import (
    ANGULO_REARMAR,
    LIMITE_TERMO_INTEGRAL,
    PARAMETRO_POR_NOME,
    calcular_estado_eletrico,
    valores_padrao,
)


class SimuladorRobo:
    def __init__(self) -> None:
        self.parametros: dict[str, float] = valores_padrao()
        self.telemetria_ligada = True
        self.fase = "equilibrando"
        self.falha_hardware: str | None = None
        self.desvio_giroscopio_dps = 0.420

        # Estado mecânico do pêndulo invertido
        self.angulo = 1.2               # graus (positivo = tombando para a frente)
        self.velocidade_angular = 0.0   # graus/s
        self.velocidade_roda = 0.0      # unidades de comando equivalentes
        self.angulo_manual: float | None = None  # se definido, "mão segurando" nesse ângulo

        # Estado interno do controlador (idêntico ao firmware)
        self.termo_integral = 0.0
        self.velocidade_filtrada_d = 0.0
        self.velocidade_estimada = 0.0
        self.ultimo_comando = 0.0
        self.ultimo_comando_pid = 0.0
        self.ultimo_termo_p = 0.0
        self.ultimo_termo_d = 0.0
        self.ultimo_termo_v = 0.0

        self._ultimo_instante = time.monotonic()
        self._eventos_pendentes: list[dict[str, Any]] = []

    def reiniciar(self, angulo_inicial: float = 1.5) -> None:
        self.angulo = angulo_inicial
        self.velocidade_angular = 0.0
        self.velocidade_roda = 0.0
        self.angulo_manual = None
        self.termo_integral = 0.0
        self.velocidade_filtrada_d = 0.0
        self.velocidade_estimada = 0.0
        self.ultimo_comando = 0.0
        self.ultimo_comando_pid = 0.0
        self.falha_hardware = None
        self.fase = "equilibrando"
        self._registrar_evento("info", "Simulador reiniciado com o robô em pé.")

    def aplicar_empurrao(self, delta_velocidade_dps: float) -> None:
        self.angulo_manual = None
        self.velocidade_angular += delta_velocidade_dps
        lado = "frente" if delta_velocidade_dps > 0 else "trás"
        self._registrar_evento("info", f"Perturbação aplicada para {lado} ({delta_velocidade_dps:+.0f} °/s).")

    def definir_angulo_manual(self, angulo: float | None) -> None:
        self.angulo_manual = angulo
        if angulo is not None:
            self.angulo = max(-75.0, min(75.0, angulo))
            self.velocidade_angular = 0.0

    def simular_falha(self, tipo: str | None) -> None:
        if tipo in ("i2c", "int"):
            self.falha_hardware = tipo
            self.fase = "erro"
            self.ultimo_comando = 0.0
            if tipo == "int":
                self._registrar_evento("erro", "Falha simulada: o MPU6050 parou de avisar pelo INT (D2). Motor desligado.")
            else:
                self._registrar_evento("erro", "Falha simulada: erro na leitura I²C do MPU6050 (A4/A5). Motor desligado.")
        else:
            self.falha_hardware = None
            self.fase = "caido"
            self._registrar_evento("sucesso", "Falha simulada removida. Levante o robô para equilibrar.")

    def executar_comando(self, comando: str) -> tuple[bool, str]:
        partes = comando.strip().split()
        if not partes:
            return False, "Comando vazio."
        nome = partes[0].lower()

        if nome == "marcar_equilibrio":
            self.parametros["angulo_equilibrio"] = round(self.angulo, 2)
            self._registrar_evento("sucesso", f"# ok angulo_equilibrio={self.angulo:.2f}")
            return True, f"Equilíbrio marcado em {self.angulo:+.2f}°."

        if nome == "telemetria":
            self.telemetria_ligada = not self.telemetria_ligada
            estado = "ligada" if self.telemetria_ligada else "desligada"
            self._registrar_evento("info", f"# ok telemetria={estado}")
            return True, f"Telemetria {estado}."

        if nome == "valores":
            self._registrar_evento("info", "Valores atuais sincronizados no simulador.")
            return True, "Valores sincronizados."

        if nome not in PARAMETRO_POR_NOME:
            return False, f"Comando desconhecido no simulador: {nome}"

        if len(partes) < 2:
            return False, f"Faltou valor para {nome}."

        try:
            valor = float(partes[1])
        except ValueError:
            return False, f"Valor inválido para {nome}: {partes[1]}"

        param = PARAMETRO_POR_NOME[nome]
        limitado = param.limitar(valor)
        self.parametros[nome] = limitado
        self._registrar_evento("info", f"# ok {nome}={param.formatar(limitado)}")
        return True, f"{nome} atualizado para {param.formatar(limitado)}."

    def avancar(self, agora: float | None = None) -> tuple[dict[str, float], dict[str, Any], list[dict[str, Any]]]:
        t = time.monotonic() if agora is None else agora
        dt_total = max(0.005, min(0.15, t - self._ultimo_instante))
        self._ultimo_instante = t

        divisor = max(1, min(19, int(self.parametros.get("divisor_amostragem", 4))))
        dt_passo = (1.0 + divisor) / 1000.0  # 0.005 s com divisor 4 (200 Hz)
        passos = max(1, min(40, int(round(dt_total / dt_passo))))
        dt = dt_total / passos

        for _ in range(passos):
            self._um_passo(dt)

        telemetria = {
            "angulo": round(self.angulo, 2),
            "angulo_equilibrio": round(self.parametros["angulo_equilibrio"], 2),
            "termo_P": round(self.ultimo_termo_p, 1),
            "termo_I": round(self.termo_integral, 1),
            "termo_D": round(self.ultimo_termo_d, 1),
            "termo_V": round(self.ultimo_termo_v, 2),
            "comando_pid": round(self.ultimo_comando_pid, 0),
            "comando_motor": round(self.ultimo_comando, 0),
        }
        eletrico = calcular_estado_eletrico(telemetria, self.parametros, self.fase, self.falha_hardware)
        eventos = self._eventos_pendentes[:]
        self._eventos_pendentes.clear()
        return telemetria, eletrico, eventos

    def _um_passo(self, dt: float) -> None:
        if self.falha_hardware:
            self.ultimo_comando = 0.0
            self.ultimo_comando_pid = 0.0
            self.ultimo_termo_p = 0.0
            self.ultimo_termo_d = 0.0
            return

        angulo_eq = self.parametros["angulo_equilibrio"]
        angulo_queda = self.parametros["angulo_queda"]
        distancia = abs(self.angulo - angulo_eq)

        if self.fase == "equilibrando":
            if distancia > angulo_queda:
                self.fase = "caido"
                self.ultimo_comando = 0.0
                self.ultimo_comando_pid = 0.0
                self._registrar_evento("aviso", "# Caiu. Levante o robo para recomecar.")
            else:
                cmd_pid = self._calcular_pid(dt)
                cmd_suave = self._suavizar(cmd_pid, dt)
                self.ultimo_comando = cmd_suave
                alfa_v = dt / (dt + 0.3)
                self.velocidade_estimada += alfa_v * (self.ultimo_comando - self.velocidade_estimada)
        elif distancia < ANGULO_REARMAR:
            self.termo_integral = 0.0
            self.velocidade_estimada = 0.0
            self.velocidade_filtrada_d = self.velocidade_angular
            self.fase = "equilibrando"
            self._registrar_evento("sucesso", "# Em pe! Equilibrando.")
        else:
            self.ultimo_comando = 0.0
            self.ultimo_comando_pid = 0.0
            self.ultimo_termo_p = 0.0
            self.ultimo_termo_d = 0.0

        # Se a "mão virtual" estiver segurando num ângulo fixo, não integra queda livre
        if self.angulo_manual is not None:
            self.angulo = self.angulo_manual
            self.velocidade_angular = 0.0
            return

        # Dinâmica do pêndulo invertido:
        #   θ'' = g_eff * sin(θ) - k_motor * u_efetivo - atrito * θ'
        # Motor TT tem atraso mecânico leve (~50 ms)
        alfa_motor = dt / (dt + 0.045)
        self.velocidade_roda += alfa_motor * (self.ultimo_comando - self.velocidade_roda)

        g_eff = 260.0            # °/s² por radiano aproximado (tombamento realista)
        ganho_motor = 2.15       # °/s² por unidade de comando (0..255)
        atrito_angular = 0.45
        ruido_sensor = random.gauss(0.0, 0.35)

        rad = math.radians(self.angulo)
        acel_angular = (
            g_eff * math.sin(rad)
            - ganho_motor * self.velocidade_roda
            - atrito_angular * self.velocidade_angular
            + ruido_sensor
        )

        self.velocidade_angular += acel_angular * dt
        self.angulo += self.velocidade_angular * dt

        # Batente físico no chão (±72°)
        if self.angulo > 72.0:
            self.angulo = 72.0
            self.velocidade_angular = min(0.0, -0.15 * self.velocidade_angular)
        elif self.angulo < -72.0:
            self.angulo = -72.0
            self.velocidade_angular = max(0.0, -0.15 * self.velocidade_angular)

    def _calcular_pid(self, dt: float) -> float:
        correcao_alvo = 0.0
        if self.parametros.get("usar_laco_velocidade", 0.0):
            kv = self.parametros["kv"]
            correcao_alvo = max(-10.0, min(10.0, -kv * self.velocidade_estimada))
        self.ultimo_termo_v = correcao_alvo

        alvo = self.parametros["angulo_equilibrio"] + correcao_alvo
        erro = self.angulo - alvo

        termo_p = self.parametros["kp"] * erro
        self.termo_integral += self.parametros["ki"] * erro * dt
        self.termo_integral = max(-LIMITE_TERMO_INTEGRAL, min(LIMITE_TERMO_INTEGRAL, self.termo_integral))

        vel_d = self.velocidade_angular
        if self.parametros.get("usar_filtro_d", 0.0):
            fc = max(1.0, self.parametros["filtro_termo_d"])
            tau = 1.0 / (2.0 * math.pi * fc)
            alfa = dt / (dt + tau)
            self.velocidade_filtrada_d += alfa * (vel_d - self.velocidade_filtrada_d)
            vel_d = self.velocidade_filtrada_d
        else:
            self.velocidade_filtrada_d = vel_d

        termo_d = self.parametros["kd"] * vel_d
        self.ultimo_termo_p = termo_p
        self.ultimo_termo_d = termo_d

        comando = max(-255.0, min(255.0, termo_p + self.termo_integral + termo_d))
        self.ultimo_comando_pid = comando
        return comando

    def _suavizar(self, comando: float, dt: float) -> float:
        if self.parametros.get("usar_curva", 0.0):
            curva = self.parametros["curva_motor"]
            x = abs(comando) / 255.0
            y = (1.0 - curva) * x + curva * (x ** 3)
            comando = (-y if comando < 0 else y) * 255.0

        if self.parametros.get("usar_rampa", 0.0):
            rampa = self.parametros["rampa_motor"]
            delta_max = rampa * dt
            comando = max(self.ultimo_comando - delta_max, min(self.ultimo_comando + delta_max, comando))

        return comando

    def _registrar_evento(self, nivel: str, texto: str) -> None:
        self._eventos_pendentes.append({
            "hora": time.strftime("%H:%M:%S"),
            "nivel": nivel,
            "texto": texto,
        })
