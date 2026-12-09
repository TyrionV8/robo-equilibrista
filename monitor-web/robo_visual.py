#!/usr/bin/env python3
"""Monitor Visual de Circuito — Robô Equilibrista (Arduino Uno / Nano).

Inicia um servidor web local sem dependências externas, conecta-se ao Arduino
pela porta serial USB (115200 baud) e exibe o circuito elétrico funcionando em
tempo real com sinais animados, ponte H, osciloscópio e ajuste de PID ao vivo.
"""

from __future__ import annotations

import argparse
import shutil
import signal
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

from backend.serial_bridge import GerenciadorCircuito, listar_portas_seriais
from backend.servidor import ServidorMonitor


def construir_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="robo_visual.py",
        description="Interface visual em tempo real para o circuito do robô equilibrista (Arduino Uno/Nano + MPU6050 + MX1508).",
    )
    parser.add_argument(
        "--porta",
        default=None,
        help="Porta serial do Arduino (ex.: /dev/ttyUSB0). Padrão: primeira porta USB detectada.",
    )
    parser.add_argument(
        "--host",
        default="127.0.0.1",
        help="Endereço local do servidor HTTP (padrão: 127.0.0.1).",
    )
    parser.add_argument(
        "--web-port",
        type=int,
        default=8765,
        help="Porta HTTP da interface web (padrão: 8765; use 0 para escolher automaticamente).",
    )
    parser.add_argument(
        "--simular",
        action="store_true",
        help="Inicia no modo simulador físico sem abrir a porta serial.",
    )
    parser.add_argument(
        "--sem-navegador",
        action="store_true",
        help="Não abre a janela do navegador automaticamente ao iniciar.",
    )
    parser.add_argument(
        "--janela-app",
        action="store_true",
        help="Abre em janela dedicada sem abas caso Google Chrome ou Chromium esteja instalado.",
    )
    return parser


def abrir_interface(url: str, janela_app: bool) -> None:
    if janela_app:
        for binario in ("google-chrome", "chromium", "chromium-browser"):
            caminho = shutil.which(binario)
            if caminho:
                try:
                    subprocess.Popen(
                        [caminho, f"--app={url}", "--window-size=1480,920"],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                    return
                except OSError:
                    pass
    webbrowser.open(url)


def main() -> int:
    args = construir_parser().parse_args()
    raiz = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    pasta_web = raiz / "web"

    gerenciador = GerenciadorCircuito(
        porta_inicial=args.porta,
        iniciar_simulado=args.simular,
    )
    gerenciador.iniciar()

    servidor: ServidorMonitor | None = None
    porta_http = args.web_port
    for tentativa in range(10):
        try:
            servidor = ServidorMonitor((args.host, porta_http), gerenciador, pasta_web)
            break
        except OSError:
            if args.web_port == 0:
                raise
            porta_http += 1

    if servidor is None:
        print("Erro: não foi possível abrir uma porta HTTP local.", file=sys.stderr)
        gerenciador.encerrar()
        return 1

    host_real, porta_real = servidor.server_address[:2]
    url = f"http://{host_real}:{porta_real}"
    portas_detectadas = listar_portas_seriais()

    print(f"Monitor Visual do Robô Equilibrista ativo em: {url}")
    if args.simular:
        print("Modo: simulador físico (alterne para hardware real pela barra superior).")
    else:
        print(f"Portas seriais detectadas: {', '.join(portas_detectadas) if portas_detectadas else 'nenhuma no momento'}")
    print("Pressione Ctrl+C para encerrar.")

    def encerrar_sinal(_sig: int, _frame: object) -> None:
        threading.Thread(target=servidor.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, encerrar_sinal)
    signal.signal(signal.SIGTERM, encerrar_sinal)

    if not args.sem_navegador:
        threading.Timer(0.35, abrir_interface, args=(url, args.janela_app)).start()

    try:
        servidor.serve_forever(poll_interval=0.25)
    finally:
        servidor.server_close()
        gerenciador.encerrar()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
