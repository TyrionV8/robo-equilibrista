"""Protocolo serial e cálculos elétricos do firmware robo_equilibrista.ino.

Reúne a definição dos parâmetros ajustáveis, o analisador das linhas enviadas
pelo microcontrolador via USB e a derivação dos sinais elétricos (PWM nos pinos
D9/D10, estado da ponte H MX1508, taxa de interrupção no pino D2 e filtro do
MPU6050) para exibição fiel em tempo real.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any


LIMITE_TERMO_INTEGRAL = 120.0
ANGULO_REARMAR = 3.0
TENSAO_LOGICA_V = 5.0
TENSAO_BATERIA_NOMINAL_V = 7.4
VELOCIDADE_SERIAL_BAUD = 115200

# Tabela do filtro passa-baixas digital interno (DLPF) do MPU6050:
# código -> (corte giroscópio em Hz, atraso giroscópio em ms, corte acelerômetro em Hz)
TABELA_DLPF_MPU6050: dict[int, tuple[int, float, int]] = {
    1: (188, 1.9, 184),
    2: (98, 2.8, 94),
    3: (42, 4.8, 44),
    4: (20, 8.3, 21),
    5: (10, 13.4, 10),
    6: (5, 18.6, 5),
}


@dataclass(frozen=True)
class ParametroFirmware:
    nome: str
    titulo: str
    secao: str
    casas_decimais: int
    passo: float
    minimo: float
    maximo: float
    padrao: float
    unidade: str
    variavel_cpp: str
    descricao: str
    valores_permitidos: tuple[float, ...] = ()
    chave: str = ""
    oculto: bool = False

    def formatar(self, valor: float) -> str:
        return f"{valor:.{self.casas_decimais}f}"

    def limitar(self, valor: float) -> float:
        if self.valores_permitidos:
            return min(self.valores_permitidos, key=lambda permitido: abs(permitido - valor))
        limitado = max(self.minimo, min(self.maximo, valor))
        return round(limitado, self.casas_decimais)

    def para_dict(self) -> dict[str, Any]:
        return {
            "nome": self.nome,
            "titulo": self.titulo,
            "secao": self.secao,
            "casas_decimais": self.casas_decimais,
            "passo": self.passo,
            "minimo": self.minimo,
            "maximo": self.maximo,
            "padrao": self.padrao,
            "unidade": self.unidade,
            "variavel_cpp": self.variavel_cpp,
            "descricao": self.descricao,
            "valores_permitidos": list(self.valores_permitidos),
            "chave": self.chave,
            "oculto": self.oculto,
        }


def _chave_booleana(nome: str, variavel_cpp: str, titulo: str) -> ParametroFirmware:
    return ParametroFirmware(
        nome=nome,
        titulo=titulo,
        secao="Suavização do motor",
        casas_decimais=0,
        passo=1.0,
        minimo=0.0,
        maximo=1.0,
        padrao=0.0,
        unidade="",
        variavel_cpp=variavel_cpp,
        descricao="Chave liga (1) ou desliga (0) da técnica correspondente.",
        oculto=True,
    )


PARAMETROS: tuple[ParametroFirmware, ...] = (
    ParametroFirmware(
        nome="kp",
        titulo="Ganho proporcional (Kp)",
        secao="Controle PID",
        casas_decimais=2,
        passo=0.5,
        minimo=0.0,
        maximo=1000.0,
        padrao=20.0,
        unidade="cmd/°",
        variavel_cpp="float Kp",
        descricao="Força aplicada proporcionalmente ao erro de inclinação atual em graus.",
    ),
    ParametroFirmware(
        nome="ki",
        titulo="Ganho integral (Ki)",
        secao="Controle PID",
        casas_decimais=2,
        passo=1.0,
        minimo=0.0,
        maximo=10000.0,
        padrao=0.0,
        unidade="cmd/(°·s)",
        variavel_cpp="float Ki",
        descricao="Soma o erro ao longo do tempo para compensar pequenos desvios constantes (limitado a ±120).",
    ),
    ParametroFirmware(
        nome="kd",
        titulo="Ganho derivativo (Kd)",
        secao="Controle PID",
        casas_decimais=3,
        passo=0.05,
        minimo=0.0,
        maximo=100.0,
        padrao=0.8,
        unidade="cmd/(°/s)",
        variavel_cpp="float Kd",
        descricao="Freio proporcional à velocidade angular medida pelo giroscópio para amortecer oscilações.",
    ),
    ParametroFirmware(
        nome="angulo_equilibrio",
        titulo="Ângulo de equilíbrio",
        secao="Controle PID",
        casas_decimais=2,
        passo=0.1,
        minimo=-35.0,
        maximo=35.0,
        padrao=0.0,
        unidade="°",
        variavel_cpp="float anguloDeEquilibrio",
        descricao="Referência central em graus que o robô tenta manter (positivo = inclinado para a frente).",
    ),
    ParametroFirmware(
        nome="angulo_queda",
        titulo="Ângulo limite de queda",
        secao="Controle PID",
        casas_decimais=1,
        passo=1.0,
        minimo=5.0,
        maximo=80.0,
        padrao=35.0,
        unidade="°",
        variavel_cpp="float anguloDeQueda",
        descricao="Inclinação máxima tolerada antes de cortar a potência do motor por segurança.",
    ),
    ParametroFirmware(
        nome="pwm_minimo",
        titulo="PWM mínimo (zona morta)",
        secao="Controle PID",
        casas_decimais=0,
        passo=1.0,
        minimo=0.0,
        maximo=254.0,
        padrao=40.0,
        unidade="PWM",
        variavel_cpp="int pwmMinimo",
        descricao="Menor valor de modulação por largura de pulso (0 a 255) necessário para vencer o atrito da caixa de redução.",
    ),
    ParametroFirmware(
        nome="filtro_termo_d",
        titulo="Filtro passa-baixas no termo D",
        secao="Suavização do motor",
        casas_decimais=1,
        passo=1.0,
        minimo=1.0,
        maximo=150.0,
        padrao=25.0,
        unidade="Hz",
        variavel_cpp="float frequenciaDoFiltroDoTermoD",
        descricao="Frequência de corte do filtro de primeira ordem aplicado apenas à velocidade angular do termo derivativo.",
        chave="usar_filtro_d",
    ),
    ParametroFirmware(
        nome="kv",
        titulo="Laço de velocidade (Kv)",
        secao="Suavização do motor",
        casas_decimais=3,
        passo=0.005,
        minimo=0.0,
        maximo=0.5,
        padrao=0.02,
        unidade="°/cmd",
        variavel_cpp="float Kv",
        descricao="Inclina o alvo no sentido oposto ao movimento estimado para frear o robô sem usar encoder.",
        chave="usar_laco_velocidade",
    ),
    ParametroFirmware(
        nome="curva_motor",
        titulo="Curva cúbica do motor",
        secao="Suavização do motor",
        casas_decimais=2,
        passo=0.05,
        minimo=0.0,
        maximo=1.0,
        padrao=0.5,
        unidade="",
        variavel_cpp="float curvaDoMotor",
        descricao="Suaviza comandos pequenos perto do equilíbrio mantendo força total perto de ±255.",
        chave="usar_curva",
    ),
    ParametroFirmware(
        nome="rampa_motor",
        titulo="Rampa do motor (slew-rate)",
        secao="Suavização do motor",
        casas_decimais=0,
        passo=100.0,
        minimo=50.0,
        maximo=20000.0,
        padrao=1500.0,
        unidade="PWM/s",
        variavel_cpp="float rampaDoMotor",
        descricao="Taxa máxima de variação do comando do motor por segundo para reduzir picos de corrente e folgas.",
        chave="usar_rampa",
    ),
    _chave_booleana("usar_filtro_d", "bool usarFiltroNoTermoD", "Usar filtro no termo D"),
    _chave_booleana("usar_laco_velocidade", "bool usarLacoDeVelocidade", "Usar laço de velocidade"),
    _chave_booleana("usar_curva", "bool usarCurva", "Usar curva cúbica"),
    _chave_booleana("usar_rampa", "bool usarRampa", "Usar rampa do motor"),
    ParametroFirmware(
        nome="peso_giroscopio",
        titulo="Peso do giroscópio",
        secao="Sensor MPU6050",
        casas_decimais=3,
        passo=0.005,
        minimo=0.0,
        maximo=1.0,
        padrao=0.98,
        unidade="",
        variavel_cpp="float pesoDoGiroscopio",
        descricao="Fração do giroscópio no filtro complementar (o restante vem do acelerômetro).",
    ),
    ParametroFirmware(
        nome="divisor_amostragem",
        titulo="Divisor de amostragem (SMPLRT_DIV)",
        secao="Sensor MPU6050",
        casas_decimais=0,
        passo=1.0,
        minimo=1.0,
        maximo=19.0,
        padrao=4.0,
        unidade="",
        variavel_cpp="uint8_t divisorDeAmostragem",
        descricao="Define a taxa de interrupções no pino D2: frequência = 1000 / (1 + divisor) em Hz.",
    ),
    ParametroFirmware(
        nome="filtro_passa_baixas",
        titulo="Filtro interno do MPU6050 (DLPF)",
        secao="Sensor MPU6050",
        casas_decimais=0,
        passo=1.0,
        minimo=1.0,
        maximo=6.0,
        padrao=3.0,
        unidade="",
        variavel_cpp="uint8_t filtroPassaBaixas",
        descricao="Filtro digital de hardware do sensor: 1 = 188 Hz (rápido) até 6 = 5 Hz (mais filtrado e atrasado).",
    ),
    ParametroFirmware(
        nome="escala_acelerometro",
        titulo="Escala do acelerômetro",
        secao="Sensor MPU6050",
        casas_decimais=0,
        passo=1.0,
        minimo=2.0,
        maximo=16.0,
        padrao=2.0,
        unidade="g",
        variavel_cpp="uint8_t escalaDoAcelerometroEmG",
        descricao="Faixa máxima de medição do acelerômetro: ±2, ±4, ±8 ou ±16 g.",
        valores_permitidos=(2.0, 4.0, 8.0, 16.0),
    ),
)

PARAMETRO_POR_NOME: dict[str, ParametroFirmware] = {p.nome: p for p in PARAMETROS}


def valores_padrao() -> dict[str, float]:
    return {p.nome: p.padrao for p in PARAMETROS}


def mapear_pwm_arduino(comando_motor: float, pwm_minimo: int) -> tuple[int, int, str]:
    """Replica exatamente acionarMotor() do robo_equilibrista.ino.

    Devolve (pwm_in1_d9, pwm_in2_d10, sentido) onde sentido é 'frente', 're' ou 'parado'.
    """
    forca = int(abs(comando_motor))
    if forca <= 0:
        return 0, 0, "parado"
    forca = min(255, forca)
    pwm_min = max(0, min(254, int(pwm_minimo)))
    # Fórmula exata da função inteira map(forca, 1, 255, pwm_min, 255) do Arduino AVR
    pwm = int((forca - 1) * (255 - pwm_min) // 254 + pwm_min)
    pwm = max(0, min(255, pwm))
    if comando_motor > 0:
        return pwm, 0, "frente"
    return 0, pwm, "re"


def calcular_estado_eletrico(
    telemetria: dict[str, float],
    parametros: dict[str, float],
    fase_firmware: str,
    falha_hardware: str | None = None,
) -> dict[str, Any]:
    """Deriva grandezas elétricas do circuito a partir da telemetria e dos parâmetros."""
    comando_motor = float(telemetria.get("comando_motor", 0.0))
    comando_pid = float(telemetria.get("comando_pid", comando_motor))
    angulo = float(telemetria.get("angulo", 0.0))
    angulo_eq = float(telemetria.get("angulo_equilibrio", parametros.get("angulo_equilibrio", 0.0)))
    termo_p = float(telemetria.get("termo_P", 0.0))
    termo_i = float(telemetria.get("termo_I", 0.0))
    termo_d = float(telemetria.get("termo_D", 0.0))
    termo_v = float(telemetria.get("termo_V", 0.0))

    pwm_minimo = int(parametros.get("pwm_minimo", 40))
    divisor = max(1, min(19, int(parametros.get("divisor_amostragem", 4))))
    dlpf_codigo = max(1, min(6, int(parametros.get("filtro_passa_baixas", 3))))
    dlpf_giro_hz, dlpf_atraso_ms, dlpf_acel_hz = TABELA_DLPF_MPU6050[dlpf_codigo]
    kd = float(parametros.get("kd", 0.8))

    # Se não estiver equilibrando, o sketch chama pararMotor() -> comando_motor == 0.
    if fase_firmware != "equilibrando":
        pwm_in1, pwm_in2, sentido = 0, 0, "parado"
    else:
        pwm_in1, pwm_in2, sentido = mapear_pwm_arduino(comando_motor, pwm_minimo)

    duty_in1 = round((pwm_in1 / 255.0) * 100.0, 1)
    duty_in2 = round((pwm_in2 / 255.0) * 100.0, 1)
    pwm_ativo = max(pwm_in1, pwm_in2)
    tensao_d9_v = round((pwm_in1 / 255.0) * TENSAO_LOGICA_V, 2)
    tensao_d10_v = round((pwm_in2 / 255.0) * TENSAO_LOGICA_V, 2)
    tensao_motor_v = round(((pwm_in1 - pwm_in2) / 255.0) * TENSAO_BATERIA_NOMINAL_V, 2)

    taxa_int_hz = round(1000.0 / (1.0 + divisor), 1)
    periodo_amostragem_ms = round(1.0 + divisor, 1)

    alvo_efetivo = angulo_eq + termo_v
    erro_angulo = angulo - alvo_efetivo
    velocidade_angular_est = (termo_d / kd) if abs(kd) > 1e-6 else 0.0

    # Estado do LED interno D13 no Arduino (PINO_LED = 13)
    if falha_hardware:
        led_d13 = "erro"
    elif fase_firmware == "calibrando":
        led_d13 = "piscando"
    elif fase_firmware == "equilibrando":
        led_d13 = "aceso"
    else:
        led_d13 = "apagado"

    ponte_h = {
        "modo": "frente" if sentido == "frente" else ("re" if sentido == "re" else "roda_livre"),
        "q1": sentido == "frente",
        "q4": sentido == "frente",
        "q2": sentido == "re",
        "q3": sentido == "re",
    }
    ponte_h_b = {
        "modo": ponte_h["modo"],
        "q5": sentido == "frente",
        "q8": sentido == "frente",
        "q6": sentido == "re",
        "q7": sentido == "re",
    }

    return {
        "angulo_deg": round(angulo, 2),
        "angulo_equilibrio_deg": round(angulo_eq, 2),
        "alvo_efetivo_deg": round(alvo_efetivo, 2),
        "erro_angulo_deg": round(erro_angulo, 2),
        "velocidade_angular_dps": round(velocidade_angular_est, 1),
        "termo_P": round(termo_p, 1),
        "termo_I": round(termo_i, 1),
        "termo_D": round(termo_d, 1),
        "termo_V": round(termo_v, 2),
        "comando_pid": round(comando_pid, 1),
        "comando_motor": round(comando_motor, 1),
        "pwm_in1": pwm_in1,
        "pwm_in2": pwm_in2,
        "pwm_in3": pwm_in1,
        "pwm_in4": pwm_in2,
        "pwm_ativo": pwm_ativo,
        "duty_in1_pct": duty_in1,
        "duty_in2_pct": duty_in2,
        "duty_in3_pct": duty_in1,
        "duty_in4_pct": duty_in2,
        "tensao_d9_v": tensao_d9_v,
        "tensao_d10_v": tensao_d10_v,
        "tensao_d3_v": tensao_d9_v,
        "tensao_d11_v": tensao_d10_v,
        "tensao_bateria_v": TENSAO_BATERIA_NOMINAL_V,
        "tensao_motor_v": tensao_motor_v,
        "sentido_motor": sentido,
        "ponte_h": ponte_h,
        "ponte_h_b": ponte_h_b,
        "taxa_int_hz": taxa_int_hz,
        "periodo_amostragem_ms": periodo_amostragem_ms,
        "i2c_clock_khz": 400,
        "dlpf_giro_hz": dlpf_giro_hz,
        "dlpf_acel_hz": dlpf_acel_hz,
        "dlpf_atraso_ms": dlpf_atraso_ms,
        "led_d13": led_d13,
        "falha_hardware": falha_hardware,
    }


def analisar_linha_serial(linha: str) -> dict[str, Any]:
    """Classifica e extrai os dados estruturados de uma linha do firmware."""
    texto = linha.strip()
    if not texto:
        return {"tipo": "vazia"}

    if texto.startswith("angulo:"):
        valores: dict[str, float] = {}
        for par in texto.split(","):
            chave, sep, bruto = par.partition(":")
            if not sep:
                continue
            try:
                valores[chave.strip()] = float(bruto.strip())
            except ValueError:
                pass
        if valores:
            return {"tipo": "telemetria", "dados": valores}

    if texto.startswith("# kp="):
        ajustes, telemetria_ligada = _extrair_pares_ajuste(texto)
        completa = "telemetria=" in texto
        return {
            "tipo": "ajustes",
            "ajustes": ajustes,
            "telemetria_ligada": telemetria_ligada,
            "completa": completa,
        }

    if texto.startswith("# ok "):
        ajustes, telemetria_ligada = _extrair_pares_ajuste(texto)
        return {
            "tipo": "confirmacao",
            "ajustes": ajustes,
            "telemetria_ligada": telemetria_ligada,
        }

    if texto.startswith("#"):
        corpo = texto.lstrip("# ").strip()
        evento: dict[str, Any] = {"tipo": "mensagem", "texto": corpo, "nivel": "info"}

        if corpo.startswith("Robo equilibrista iniciando"):
            evento["fase"] = "iniciando"
            evento["limpar_falha"] = True
        elif corpo.startswith("Calibrando o giroscopio"):
            evento["fase"] = "calibrando"
        elif corpo.startswith("Desvio do giroscopio:"):
            casamento = re.search(r"([-+]?\d+(?:\.\d+)?)", corpo)
            if casamento:
                evento["desvio_giroscopio_dps"] = float(casamento.group(1))
        elif corpo.startswith("Coloque o robo em pe"):
            evento["fase"] = "caido"
        elif corpo.startswith("Em pe"):
            evento["fase"] = "equilibrando"
            evento["limpar_falha"] = True
            evento["nivel"] = "sucesso"
        elif corpo.startswith("Caiu"):
            evento["fase"] = "caido"
            evento["nivel"] = "aviso"
        elif "INT" in corpo and corpo.startswith(("ERRO", "Falha")):
            evento["fase"] = "erro"
            evento["falha_hardware"] = "int"
            evento["nivel"] = "erro"
        elif "MPU6050" in corpo and corpo.startswith(("ERRO", "Falha")):
            evento["fase"] = "erro"
            evento["falha_hardware"] = "i2c"
            evento["nivel"] = "erro"
        elif corpo.startswith(("ERRO", "Falha", "Comando desconhecido", "Faltou")):
            evento["nivel"] = "erro"

        return evento

    return {"tipo": "bruta", "texto": texto}


def _extrair_pares_ajuste(linha: str) -> tuple[dict[str, float], bool | None]:
    ajustes: dict[str, float] = {}
    telemetria_ligada: bool | None = None
    for nome, valor_texto in re.findall(r"(\w+)=(\S+)", linha):
        if nome == "telemetria":
            telemetria_ligada = valor_texto == "ligada"
        elif nome in PARAMETRO_POR_NOME:
            try:
                ajustes[nome] = float(valor_texto)
            except ValueError:
                pass
    return ajustes, telemetria_ligada


def gerar_trecho_cpp(valores: dict[str, float]) -> str:
    """Gera o bloco de declarações C++ pronto para colar no robo_equilibrista.ino."""
    linhas = ["// Valores exportados pelo Monitor Visual do Robô Equilibrista"]
    for p in PARAMETROS:
        val = valores.get(p.nome, p.padrao)
        if p.variavel_cpp.startswith("bool "):
            texto_val = "true" if val else "false"
        else:
            texto_val = p.formatar(val)
        linhas.append(f"{p.variavel_cpp} = {texto_val};")
    return "\n".join(linhas)
