"""Ponte serial e estado centralizado do Monitor Visual do Robô Equilibrista.

Comunica-se com o Arduino Uno/Nano a 115200 baud usando a biblioteca padrão
POSIX (termios/fcntl/select) no Linux, com fallback automático para pyserial
caso seja executado em sistemas sem termios. Também alterna de forma
transparente para o simulador físico quando solicitado pelo usuário.
"""

from __future__ import annotations

import errno
import glob
import os
import queue
import select
import threading
import time
from collections import deque
from typing import Any

try:
    import fcntl
    import termios
    import tty

    TEM_TERMIOS = True
except ImportError:
    TEM_TERMIOS = False

from .protocolo import (
    PARAMETRO_POR_NOME,
    PARAMETROS,
    VELOCIDADE_SERIAL_BAUD,
    analisar_linha_serial,
    calcular_estado_eletrico,
    gerar_trecho_cpp,
    valores_padrao,
)
from .simulador import SimuladorRobo


PADROES_PORTA_LINUX = ("/dev/ttyUSB*", "/dev/ttyACM*", "/dev/cu.usbserial*", "/dev/cu.usbmodem*")
INTERVALO_ENTRE_COMANDOS_S = 0.08
INTERVALO_RECONEXAO_S = 1.5
ATRASO_PEDIDO_VALORES_S = 3.8
INTERVALO_REPETICAO_VALORES_S = 3.5


def listar_portas_seriais() -> list[str]:
    portas: list[str] = []
    if TEM_TERMIOS:
        for padrao in PADROES_PORTA_LINUX:
            portas.extend(sorted(glob.glob(padrao)))
        return portas
    try:
        from serial.tools import list_ports  # type: ignore

        return sorted(p.device for p in list_ports.comports())
    except Exception:
        return []


class _PortaPosix:
    """Acesso direto à porta serial via termios sem depender de pacotes externos."""

    def __init__(self, caminho: str, baud: int = VELOCIDADE_SERIAL_BAUD) -> None:
        self.caminho = caminho
        self._resto = b""
        self.fd = os.open(caminho, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
        try:
            fcntl.ioctl(self.fd, termios.TIOCEXCL)
            tty.setraw(self.fd)
            atributos = termios.tcgetattr(self.fd)
            atributos[2] |= termios.CLOCAL | termios.CREAD
            vel = getattr(termios, f"B{baud}", termios.B115200)
            atributos[4] = vel
            atributos[5] = vel
            termios.tcsetattr(self.fd, termios.TCSANOW, atributos)
            termios.tcflush(self.fd, termios.TCIOFLUSH)
        except BaseException:
            os.close(self.fd)
            raise

    def fileno(self) -> int:
        return self.fd

    def ler_linhas(self) -> list[str]:
        try:
            dados = os.read(self.fd, 4096)
        except BlockingIOError:
            return []
        if not dados:
            raise OSError(errno.EIO, "porta serial desconectada")
        self._resto += dados
        *linhas, self._resto = self._resto.split(b"\n")
        return [linha.decode("utf-8", "replace").rstrip("\r") for linha in linhas]

    def escrever_linha(self, texto: str) -> None:
        os.write(self.fd, (texto + "\n").encode("ascii", "ignore"))

    def fechar(self) -> None:
        try:
            fcntl.ioctl(self.fd, termios.TIOCNXCL)
        except OSError:
            pass
        try:
            os.close(self.fd)
        except OSError:
            pass


class _PortaPySerial:
    """Fallback multiplataforma via pyserial."""

    def __init__(self, caminho: str, baud: int = VELOCIDADE_SERIAL_BAUD) -> None:
        import serial  # type: ignore

        self.caminho = caminho
        self._resto = b""
        self._ser = serial.Serial(caminho, baudrate=baud, timeout=0)

    def fileno(self) -> int:
        return -1

    def ler_linhas(self) -> list[str]:
        disponiveis = self._ser.in_waiting
        if disponiveis <= 0:
            return []
        dados = self._ser.read(disponiveis)
        self._resto += dados
        *linhas, self._resto = self._resto.split(b"\n")
        return [linha.decode("utf-8", "replace").rstrip("\r") for linha in linhas]

    def escrever_linha(self, texto: str) -> None:
        self._ser.write((texto + "\n").encode("ascii", "ignore"))

    def fechar(self) -> None:
        try:
            self._ser.close()
        except Exception:
            pass


def _abrir_porta(caminho: str) -> _PortaPosix | _PortaPySerial:
    if TEM_TERMIOS:
        return _PortaPosix(caminho)
    return _PortaPySerial(caminho)


class GerenciadorCircuito:
    """Mantém a leitura serial/simulação em thread própria e publica atualizações via SSE."""

    def __init__(self, porta_inicial: str | None = None, iniciar_simulado: bool = False) -> None:
        self._lock = threading.RLock()
        self._parar = threading.Event()
        self._assinantes: set[queue.Queue[dict[str, Any]]] = set()

        self.modo = "simulador" if iniciar_simulado else "hardware"
        self.porta_desejada: str | None = porta_inicial
        self.porta_conectada: str | None = None
        self.conexao_pausada = False
        self.ultimo_erro_conexao = ""

        self._porta: _PortaPosix | _PortaPySerial | None = None
        self._proxima_tentativa = 0.0
        self._fila_comandos: deque[str] = deque()
        self._ultimo_envio_comando = 0.0
        self._sincronizacao_pendente = False
        self._momento_pedir_valores = 0.0

        self.fase_firmware = "desconectado" if self.modo == "hardware" else "equilibrando"
        self.falha_hardware: str | None = None
        self.desvio_giroscopio_dps: float | None = None
        self.telemetria_ligada: bool | None = True
        self.parametros_confirmados: set[str] = set()
        self.parametros: dict[str, float] = valores_padrao()
        self.telemetria: dict[str, float] = {
            "angulo": 0.0,
            "angulo_equilibrio": 0.0,
            "termo_P": 0.0,
            "termo_I": 0.0,
            "termo_D": 0.0,
            "termo_V": 0.0,
            "comando_pid": 0.0,
            "comando_motor": 0.0,
        }
        self.eletrico: dict[str, Any] = calcular_estado_eletrico(
            self.telemetria, self.parametros, self.fase_firmware, self.falha_hardware
        )

        self.simulador = SimuladorRobo()
        self.historico_telemetria: deque[dict[str, Any]] = deque(maxlen=300)
        self.logs: deque[dict[str, Any]] = deque(maxlen=150)

        self._instantes_pacotes: deque[float] = deque(maxlen=40)
        self._ultimo_pacote_rx = 0.0
        self._ultimo_pacote_tx = 0.0
        self.total_pacotes_rx = 0
        self.total_pacotes_tx = 0

        self._thread = threading.Thread(target=self._laco, name="ponte-circuito", daemon=True)

    def iniciar(self) -> None:
        if self.modo == "simulador":
            self._adicionar_log("info", "Modo simulador iniciado. O circuito reage em tempo real ao modelo físico.")
        self._thread.start()

    def encerrar(self) -> None:
        self._parar.set()
        self._thread.join(timeout=2.0)
        with self._lock:
            self._fechar_porta_interno()

    # ------------------------------------------------------------------
    # Assinatura SSE
    # ------------------------------------------------------------------

    def assinar(self) -> queue.Queue[dict[str, Any]]:
        fila: queue.Queue[dict[str, Any]] = queue.Queue(maxsize=120)
        with self._lock:
            self._assinantes.add(fila)
        return fila

    def cancelar_assinatura(self, fila: queue.Queue[dict[str, Any]]) -> None:
        with self._lock:
            self._assinantes.discard(fila)

    def _publicar(self, tipo: str, payload: dict[str, Any]) -> None:
        mensagem = {"tipo": tipo, "dados": payload}
        with self._lock:
            assinantes = list(self._assinantes)
        for fila in assinantes:
            try:
                fila.put_nowait(mensagem)
            except queue.Full:
                try:
                    fila.get_nowait()
                    fila.put_nowait(mensagem)
                except queue.Empty:
                    pass

    # ------------------------------------------------------------------
    # Consultas de estado
    # ------------------------------------------------------------------

    def snapshot_completo(self) -> dict[str, Any]:
        with self._lock:
            return {
                "modo": self.modo,
                "porta_conectada": self.porta_conectada,
                "porta_desejada": self.porta_desejada,
                "portas_disponiveis": listar_portas_seriais(),
                "conexao_pausada": self.conexao_pausada,
                "ultimo_erro_conexao": self.ultimo_erro_conexao,
                "fase_firmware": self.fase_firmware,
                "falha_hardware": self.falha_hardware,
                "desvio_giroscopio_dps": self.desvio_giroscopio_dps,
                "telemetria_ligada": self.telemetria_ligada,
                "parametros": dict(self.parametros),
                "parametros_confirmados": sorted(self.parametros_confirmados),
                "definicoes_parametros": [p.para_dict() for p in PARAMETROS],
                "telemetria": dict(self.telemetria),
                "eletrico": dict(self.eletrico),
                "taxa_rx_hz": self._calcular_taxa_rx(),
                "total_pacotes_rx": self.total_pacotes_rx,
                "total_pacotes_tx": self.total_pacotes_tx,
                "historico": list(self.historico_telemetria),
                "logs": list(self.logs),
                "codigo_cpp": gerar_trecho_cpp(self.parametros),
            }

    def _calcular_taxa_rx(self) -> float:
        agora = time.monotonic()
        while self._instantes_pacotes and agora - self._instantes_pacotes[0] > 2.5:
            self._instantes_pacotes.popleft()
        if len(self._instantes_pacotes) < 2:
            return 0.0
        span = self._instantes_pacotes[-1] - self._instantes_pacotes[0]
        if span <= 0.05:
            return 0.0
        return round((len(self._instantes_pacotes) - 1) / span, 1)

    # ------------------------------------------------------------------
    # Ações vindas da interface web
    # ------------------------------------------------------------------

    def definir_modo(self, novo_modo: str) -> dict[str, Any]:
        if novo_modo not in ("hardware", "simulador"):
            return {"ok": False, "mensagem": "Modo inválido."}
        with self._lock:
            if novo_modo == self.modo:
                return {"ok": True, "modo": self.modo}
            self.modo = novo_modo
            self._instantes_pacotes.clear()
            self.historico_telemetria.clear()
            if novo_modo == "simulador":
                self._fechar_porta_interno()
                self.conexao_pausada = False
                self.simulador.parametros = dict(self.parametros)
                self.simulador.reiniciar()
                self.fase_firmware = self.simulador.fase
                self.falha_hardware = self.simulador.falha_hardware
                self.desvio_giroscopio_dps = self.simulador.desvio_giroscopio_dps
                self.parametros_confirmados = set(PARAMETRO_POR_NOME.keys())
                self._adicionar_log("info", "Alternado para o simulador físico em tempo real.")
            else:
                self.fase_firmware = "desconectado"
                self.falha_hardware = None
                self.desvio_giroscopio_dps = None
                self.parametros_confirmados.clear()
                self.conexao_pausada = False
                self._proxima_tentativa = 0.0
                self._adicionar_log("info", "Alternado para hardware real (procurando porta serial USB).")
            snap = self.snapshot_completo()
        self._publicar("estado", snap)
        return {"ok": True, "modo": novo_modo}

    def configurar_porta(self, porta: str | None = None, pausar: bool | None = None) -> dict[str, Any]:
        with self._lock:
            if porta is not None:
                self.porta_desejada = porta or None
                self.modo = "hardware"
                self.conexao_pausada = False
                self._fechar_porta_interno()
                self._proxima_tentativa = 0.0
                self.ultimo_erro_conexao = ""
                self._adicionar_log("info", f"Porta selecionada: {self.porta_desejada or 'automática'}.")
            if pausar is True:
                self.conexao_pausada = True
                self._fechar_porta_interno()
                self.fase_firmware = "desconectado"
                self._adicionar_log(
                    "aviso",
                    "Porta serial liberada: você já pode gravar o sketch pela Arduino IDE.",
                )
            elif pausar is False:
                self.modo = "hardware"
                self.conexao_pausada = False
                self._proxima_tentativa = 0.0
                self.ultimo_erro_conexao = ""
                self._adicionar_log("info", "Reativando conexão com a porta serial.")
            snap = self.snapshot_completo()
        self._publicar("estado", snap)
        return {"ok": True}

    def enviar_comando(self, comando: str) -> dict[str, Any]:
        texto = comando.strip()
        if not texto:
            return {"ok": False, "mensagem": "Comando vazio."}
        with self._lock:
            if self.modo == "simulador":
                ok, msg = self.simulador.executar_comando(texto)
                self.parametros = dict(self.simulador.parametros)
                self.telemetria_ligada = self.simulador.telemetria_ligada
                self.total_pacotes_tx += 1
                self._ultimo_pacote_tx = time.monotonic()
                snap = self.snapshot_completo()
                self._publicar("estado", snap)
                return {"ok": ok, "mensagem": msg}

            if not self._porta:
                return {"ok": False, "mensagem": "Arduino desconectado: nenhum comando foi enviado."}

            self._fila_comandos.append(texto)
            self._adicionar_log("tx", f"→ {texto}")
            return {"ok": True, "mensagem": f"Comando '{texto}' enfileirado."}

    def enviar_parametro(self, nome: str, valor: float) -> dict[str, Any]:
        if nome not in PARAMETRO_POR_NOME:
            return {"ok": False, "mensagem": f"Parâmetro desconhecido: {nome}"}
        param = PARAMETRO_POR_NOME[nome]
        limitado = param.limitar(float(valor))
        return self.enviar_comando(f"{nome} {param.formatar(limitado)}")

    def acao_simulador(self, acao: str, valor: Any = None) -> dict[str, Any]:
        with self._lock:
            if self.modo != "simulador":
                return {"ok": False, "mensagem": "Ative o modo simulador para usar esta ação."}
            if acao == "empurrar":
                self.simulador.aplicar_empurrao(float(valor or 45.0))
            elif acao == "levantar":
                self.simulador.reiniciar(0.8)
            elif acao == "angulo_manual":
                self.simulador.definir_angulo_manual(None if valor is None else float(valor))
            elif acao == "falha":
                self.simulador.simular_falha(valor)
            else:
                return {"ok": False, "mensagem": f"Ação desconhecida: {acao}"}
            snap = self.snapshot_completo()
        self._publicar("estado", snap)
        return {"ok": True}

    # ------------------------------------------------------------------
    # Laço de execução em segundo plano
    # ------------------------------------------------------------------

    def _laco(self) -> None:
        proximo_tick_sim = time.monotonic()
        while not self._parar.is_set():
            agora = time.monotonic()
            with self._lock:
                modo_atual = self.modo

            if modo_atual == "simulador":
                if agora >= proximo_tick_sim:
                    proximo_tick_sim = agora + 0.05  # 20 Hz no simulador
                    self._passo_simulador(agora)
                time.sleep(0.015)
            else:
                self._passo_hardware(agora)

    def _passo_simulador(self, agora: float) -> None:
        with self._lock:
            telemetria, eletrico, eventos = self.simulador.avancar(agora)
            self.fase_firmware = self.simulador.fase
            self.falha_hardware = self.simulador.falha_hardware
            self.desvio_giroscopio_dps = self.simulador.desvio_giroscopio_dps
            self.parametros = dict(self.simulador.parametros)
            self.telemetria = telemetria
            self.eletrico = eletrico
            for ev in eventos:
                self._adicionar_log(ev["nivel"], ev["texto"])
            if self.simulador.telemetria_ligada:
                self._registrar_ponto_telemetria(agora, telemetria, eletrico)
                payload = self._montar_pacote_telemetria(agora)
            else:
                payload = None
        if payload:
            self._publicar("telemetria", payload)

    def _passo_hardware(self, agora: float) -> None:
        with self._lock:
            self._tentar_conectar(agora)
            porta = self._porta

        if porta is None:
            time.sleep(0.1)
            return

        linhas: list[str] = []
        erro_leitura = False
        fd = porta.fileno()
        if fd >= 0:
            try:
                prontos, _, _ = select.select([fd], [], [], 0.04)
            except (OSError, ValueError):
                prontos = []
                erro_leitura = True
            if fd in prontos:
                try:
                    linhas = porta.ler_linhas()
                except OSError:
                    erro_leitura = True
        else:
            try:
                linhas = porta.ler_linhas()
            except Exception:
                erro_leitura = True
            if not linhas:
                time.sleep(0.025)

        if erro_leitura:
            with self._lock:
                self._fechar_porta_interno()
                self.fase_firmware = "desconectado"
                self._adicionar_log("erro", "Conexão USB perdida com o Arduino.")
                snap = self.snapshot_completo()
            self._publicar("estado", snap)
            return

        agora = time.monotonic()
        teve_mudanca_estado = False
        pacote_telemetria: dict[str, Any] | None = None

        with self._lock:
            for linha in linhas:
                mudou_estado, gerou_telemetria = self._tratar_linha(linha, agora)
                if mudou_estado:
                    teve_mudanca_estado = True
                if gerou_telemetria:
                    pacote_telemetria = self._montar_pacote_telemetria(agora)

            if self._sincronizacao_pendente and agora >= self._momento_pedir_valores:
                self._momento_pedir_valores = agora + INTERVALO_REPETICAO_VALORES_S
                self._fila_comandos.append("valores")

            self._despachar_comandos(agora)

            snap = self.snapshot_completo() if teve_mudanca_estado else None

        if snap:
            self._publicar("estado", snap)
        elif pacote_telemetria:
            self._publicar("telemetria", pacote_telemetria)

    def _escolher_porta(self) -> str | None:
        if self.porta_desejada:
            return self.porta_desejada if os.path.exists(self.porta_desejada) else None
        portas = listar_portas_seriais()
        return portas[0] if portas else None

    def _tentar_conectar(self, agora: float) -> None:
        if self._porta is not None or self.conexao_pausada or agora < self._proxima_tentativa:
            return
        self._proxima_tentativa = agora + INTERVALO_RECONEXAO_S
        caminho = self._escolher_porta()
        if not caminho:
            return
        try:
            self._porta = _abrir_porta(caminho)
        except PermissionError:
            msg = f"Sem permissão em {caminho}: adicione seu usuário ao grupo dialout."
            if msg != self.ultimo_erro_conexao:
                self.ultimo_erro_conexao = msg
                self._adicionar_log("erro", msg)
                self._publicar("estado", self.snapshot_completo())
            return
        except OSError as erro:
            if erro.errno == errno.EBUSY:
                msg = f"{caminho} ocupada por outro programa (feche o Monitor Serial ou o pid-robot)."
            else:
                msg = f"Não foi possível abrir {caminho}: {erro.strerror or erro}"
            if msg != self.ultimo_erro_conexao:
                self.ultimo_erro_conexao = msg
                self._adicionar_log("erro", msg)
                self._publicar("estado", self.snapshot_completo())
            return

        self.porta_conectada = caminho
        self.ultimo_erro_conexao = ""
        self.fase_firmware = "iniciando"
        self.falha_hardware = None
        self.desvio_giroscopio_dps = None
        self.parametros_confirmados.clear()
        self._fila_comandos.clear()
        self._sincronizacao_pendente = True
        self._momento_pedir_valores = agora + ATRASO_PEDIDO_VALORES_S
        self._adicionar_log("sucesso", f"Conectado em {caminho} a {VELOCIDADE_SERIAL_BAUD} baud. Aguardando placa iniciar...")
        self._publicar("estado", self.snapshot_completo())

    def _fechar_porta_interno(self) -> None:
        if self._porta is not None:
            self._porta.fechar()
            self._porta = None
        self.porta_conectada = None
        self._fila_comandos.clear()
        self._sincronizacao_pendente = False

    def _despachar_comandos(self, agora: float) -> None:
        if not self._porta or not self._fila_comandos:
            return
        if agora - self._ultimo_envio_comando < INTERVALO_ENTRE_COMANDOS_S:
            return
        comando = self._fila_comandos.popleft()
        try:
            self._porta.escrever_linha(comando)
        except OSError as erro:
            self._fechar_porta_interno()
            self.fase_firmware = "desconectado"
            self._adicionar_log("erro", f"Falha ao enviar '{comando}': {erro.strerror or erro}")
            self._publicar("estado", self.snapshot_completo())
            return
        self._ultimo_envio_comando = agora
        self._ultimo_pacote_tx = agora
        self.total_pacotes_tx += 1

    def _tratar_linha(self, linha: str, agora: float) -> tuple[bool, bool]:
        """Devolve (mudou_estado_estrutural, gerou_telemetria)."""
        analise = analisar_linha_serial(linha)
        tipo = analise["tipo"]

        if tipo == "vazia":
            return False, False

        if tipo == "telemetria":
            dados = analise["dados"]
            self.telemetria.update(dados)
            self.telemetria_ligada = True
            # Se chegar telemetria antes do anúncio de fase, infere estado coerente
            if self.fase_firmware in ("desconectado", "iniciando", "calibrando"):
                if abs(self.telemetria.get("comando_motor", 0.0)) > 0 or abs(self.telemetria.get("termo_P", 0.0)) > 0:
                    self.fase_firmware = "equilibrando"
                else:
                    self.fase_firmware = "caido"
            self.eletrico = calcular_estado_eletrico(
                self.telemetria, self.parametros, self.fase_firmware, self.falha_hardware
            )
            self._registrar_ponto_telemetria(agora, self.telemetria, self.eletrico)
            return False, True

        if tipo == "ajustes":
            for nome, valor in analise["ajustes"].items():
                self.parametros[nome] = valor
                self.parametros_confirmados.add(nome)
            if analise["telemetria_ligada"] is not None:
                self.telemetria_ligada = analise["telemetria_ligada"]
            if analise["completa"]:
                self._sincronizacao_pendente = False
                self._adicionar_log("sucesso", "Parâmetros sincronizados diretamente com o Arduino.")
            self.eletrico = calcular_estado_eletrico(
                self.telemetria, self.parametros, self.fase_firmware, self.falha_hardware
            )
            return True, False

        if tipo == "confirmacao":
            pares = []
            for nome, valor in analise["ajustes"].items():
                self.parametros[nome] = valor
                self.parametros_confirmados.add(nome)
                pares.append(f"{nome}={PARAMETRO_POR_NOME[nome].formatar(valor)}")
            if analise["telemetria_ligada"] is not None:
                self.telemetria_ligada = analise["telemetria_ligada"]
                pares.append(f"telemetria={'ligada' if self.telemetria_ligada else 'desligada'}")
            if pares:
                self._adicionar_log("sucesso", f"Confirmado pelo robô: {', '.join(pares)}")
            self.eletrico = calcular_estado_eletrico(
                self.telemetria, self.parametros, self.fase_firmware, self.falha_hardware
            )
            return True, False

        if tipo == "mensagem":
            texto = analise["texto"]
            if analise.get("limpar_falha"):
                self.falha_hardware = None
            if "fase" in analise:
                self.fase_firmware = analise["fase"]
            if "falha_hardware" in analise:
                self.falha_hardware = analise["falha_hardware"]
            if "desvio_giroscopio_dps" in analise:
                self.desvio_giroscopio_dps = analise["desvio_giroscopio_dps"]
            self.eletrico = calcular_estado_eletrico(
                self.telemetria, self.parametros, self.fase_firmware, self.falha_hardware
            )
            self._adicionar_log(analise.get("nivel", "info"), texto)
            return True, False

        self._adicionar_log("bruta", analise.get("texto", linha))
        return True, False

    def _registrar_ponto_telemetria(
        self, agora: float, telemetria: dict[str, float], eletrico: dict[str, Any]
    ) -> None:
        self._instantes_pacotes.append(agora)
        self._ultimo_pacote_rx = agora
        self.total_pacotes_rx += 1
        self.historico_telemetria.append({
            "t": round(time.time(), 3),
            "angulo": eletrico["angulo_deg"],
            "alvo": eletrico["alvo_efetivo_deg"],
            "comando_pid": eletrico["comando_pid"],
            "comando_motor": eletrico["comando_motor"],
            "termo_P": eletrico["termo_P"],
            "termo_I": eletrico["termo_I"],
            "termo_D": eletrico["termo_D"],
            "pwm_in1": eletrico["pwm_in1"],
            "pwm_in2": eletrico["pwm_in2"],
        })

    def _montar_pacote_telemetria(self, agora: float) -> dict[str, Any]:
        return {
            "t": round(time.time(), 3),
            "fase_firmware": self.fase_firmware,
            "falha_hardware": self.falha_hardware,
            "telemetria": dict(self.telemetria),
            "eletrico": dict(self.eletrico),
            "taxa_rx_hz": self._calcular_taxa_rx(),
            "total_pacotes_rx": self.total_pacotes_rx,
            "total_pacotes_tx": self.total_pacotes_tx,
            "tx_ativo": (agora - self._ultimo_pacote_tx) < 0.35,
            "rx_ativo": (agora - self._ultimo_pacote_rx) < 0.35,
        }

    def _adicionar_log(self, nivel: str, texto: str) -> None:
        self.logs.append({
            "hora": time.strftime("%H:%M:%S"),
            "nivel": nivel,
            "texto": texto,
        })
