"""Servidor HTTP local e fluxo SSE (Server-Sent Events) em Python puro."""

from __future__ import annotations

import json
import mimetypes
import queue
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from .protocolo import gerar_trecho_cpp
from .serial_bridge import GerenciadorCircuito, listar_portas_seriais


class ServidorMonitor(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(
        self,
        endereco: tuple[str, int],
        gerenciador: GerenciadorCircuito,
        pasta_web: Path,
    ) -> None:
        self.gerenciador = gerenciador
        self.pasta_web = pasta_web.resolve()
        super().__init__(endereco, _HandlerMonitor)


class _HandlerMonitor(BaseHTTPRequestHandler):
    server: ServidorMonitor  # type: ignore[assignment]

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Mantém o terminal limpo durante a transmissão contínua de telemetria
        return

    def _enviar_json(self, dados: Any, status: int = HTTPStatus.OK) -> None:
        corpo = json.dumps(dados, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def _ler_json(self) -> dict[str, Any] | None:
        try:
            tamanho = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None
        if tamanho <= 0 or tamanho > 65536:
            return {}
        bruto = self.rfile.read(tamanho)
        try:
            objeto = json.loads(bruto.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return None
        return objeto if isinstance(objeto, dict) else None

    def do_GET(self) -> None:  # noqa: N802
        caminho = urlparse(self.path).path

        if caminho == "/api/estado":
            self._enviar_json(self.server.gerenciador.snapshot_completo())
            return

        if caminho == "/api/portas":
            self._enviar_json({"portas": listar_portas_seriais()})
            return

        if caminho == "/api/exportar-cpp":
            snap = self.server.gerenciador.snapshot_completo()
            self._enviar_json({"codigo_cpp": gerar_trecho_cpp(snap["parametros"])})
            return

        if caminho == "/api/eventos":
            self._atender_sse()
            return

        self._servir_estatico(caminho)

    def do_POST(self) -> None:  # noqa: N802
        caminho = urlparse(self.path).path
        corpo = self._ler_json()
        if corpo is None:
            self._enviar_json({"ok": False, "mensagem": "JSON inválido."}, HTTPStatus.BAD_REQUEST)
            return

        ger = self.server.gerenciador

        if caminho == "/api/comando":
            res = ger.enviar_comando(str(corpo.get("comando", "")))
            self._enviar_json(res, HTTPStatus.OK if res.get("ok") else HTTPStatus.BAD_REQUEST)
            return

        if caminho == "/api/parametro":
            nome = str(corpo.get("nome", ""))
            if "valor" not in corpo:
                self._enviar_json({"ok": False, "mensagem": "Campo 'valor' ausente."}, HTTPStatus.BAD_REQUEST)
                return
            try:
                valor = float(corpo["valor"])
            except (TypeError, ValueError):
                self._enviar_json({"ok": False, "mensagem": "Valor numérico inválido."}, HTTPStatus.BAD_REQUEST)
                return
            res = ger.enviar_parametro(nome, valor)
            self._enviar_json(res, HTTPStatus.OK if res.get("ok") else HTTPStatus.BAD_REQUEST)
            return

        if caminho == "/api/modo":
            res = ger.definir_modo(str(corpo.get("modo", "")))
            self._enviar_json(res, HTTPStatus.OK if res.get("ok") else HTTPStatus.BAD_REQUEST)
            return

        if caminho == "/api/porta":
            porta = corpo.get("porta") if "porta" in corpo else None
            pausar = corpo.get("pausar") if "pausar" in corpo else None
            res = ger.configurar_porta(
                porta=None if porta is None else str(porta),
                pausar=None if pausar is None else bool(pausar),
            )
            self._enviar_json(res)
            return

        if caminho == "/api/simulador":
            acao = str(corpo.get("acao", ""))
            res = ger.acao_simulador(acao, corpo.get("valor"))
            self._enviar_json(res, HTTPStatus.OK if res.get("ok") else HTTPStatus.BAD_REQUEST)
            return

        self._enviar_json({"ok": False, "mensagem": "Endpoint não encontrado."}, HTTPStatus.NOT_FOUND)

    def _atender_sse(self) -> None:
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        ger = self.server.gerenciador
        fila = ger.assinar()
        try:
            # Envia o estado inicial imediatamente após abrir o fluxo
            self._escrever_evento_sse("estado", ger.snapshot_completo())
            while True:
                try:
                    msg = fila.get(timeout=12.0)
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                    continue
                self._escrever_evento_sse(msg["tipo"], msg["dados"])
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            ger.cancelar_assinatura(fila)

    def _escrever_evento_sse(self, evento: str, dados: Any) -> None:
        texto = json.dumps(dados, ensure_ascii=False, separators=(",", ":"))
        bloco = f"event: {evento}\ndata: {texto}\n\n".encode("utf-8")
        self.wfile.write(bloco)
        self.wfile.flush()

    def _servir_estatico(self, caminho: str) -> None:
        relativo = "index.html" if caminho in ("", "/") else caminho.lstrip("/")
        alvo = (self.server.pasta_web / relativo).resolve()
        if not str(alvo).startswith(str(self.server.pasta_web)) or not alvo.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "Arquivo não encontrado")
            return

        tipo_mime, _ = mimetypes.guess_type(str(alvo))
        if not tipo_mime:
            tipo_mime = "application/octet-stream"
        if tipo_mime.startswith(("text/", "application/javascript")):
            tipo_mime += "; charset=utf-8"

        conteudo = alvo.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", tipo_mime)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(conteudo)))
        self.end_headers()
        self.wfile.write(conteudo)
