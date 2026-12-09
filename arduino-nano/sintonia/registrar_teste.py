#!/usr/bin/env python3
"""Captura sincronizada de vídeo (YUYV 640x480) e telemetria do Monitor Visual."""

import argparse
import json
import os
import subprocess
import threading
import time
import urllib.request

BASE_API = "http://127.0.0.1:8766"
FPS_ESTIMADO = 35.0
SKIP_WARMUP = 35


def get_estado() -> dict:
    with urllib.request.urlopen(f"{BASE_API}/api/estado", timeout=3) as r:
        return json.loads(r.read())


def post_api(path: str, obj: dict) -> dict:
    req = urllib.request.Request(
        f"{BASE_API}{path}",
        data=json.dumps(obj).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=3) as r:
        return json.loads(r.read())


def aplicar_parametros(pares: list[tuple[str, float]]) -> None:
    for nome, valor in pares:
        post_api("/api/parametro", {"nome": nome, "valor": valor})
        time.sleep(0.09)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--saida", required=True, help="Prefixo dos arquivos de saída (sem extensão)")
    parser.add_argument("--duracao", type=float, default=8.0, help="Duração de gravação útil em segundos")
    parser.add_argument("--titulo", default="", help="Descrição curta do teste")
    parser.add_argument("--set", action="append", default=[], help="Par nome=valor para aplicar logo após warmup")
    parser.add_argument("--zerar-no-fim", action="store_true", help="Zera kp, ki, kd ao terminar a captura")
    args = parser.parse_args()

    os.makedirs(os.path.dirname(os.path.abspath(args.saida)), exist_ok=True)
    yuyv_tmp = f"/tmp/robo_{os.path.basename(args.saida)}.yuyv"
    if os.path.exists(yuyv_tmp):
        os.remove(yuyv_tmp)
    mp4_path = f"{args.saida}.mp4"
    json_path = f"{args.saida}.json"

    pares = []
    for item in args.set:
        nome, val = item.split("=", 1)
        pares.append((nome.strip(), float(val)))

    frames = max(10, int(round(args.duracao * FPS_ESTIMADO)))
    timeout_s = int(args.duracao + 10)
    cmd = [
        "timeout", "-k", "2", str(timeout_s),
        "v4l2-ctl", "--device=/dev/video0",
        "--set-fmt-video=width=640,height=480,pixelformat=YUYV",
        "--stream-mmap",
        f"--stream-skip={SKIP_WARMUP}",
        f"--stream-count={frames}",
        f"--stream-to={yuyv_tmp}",
    ]

    telemetria = []
    parar = threading.Event()
    gravacao_iniciada = threading.Event()
    t_inicio_gravacao = [None]

    def coletar():
        while not parar.is_set():
            try:
                d = get_estado()
                agora = time.monotonic()
                t0 = t_inicio_gravacao[0]
                telemetria.append({
                    "t_abs": round(agora, 3),
                    "t_rel": round(agora - t0, 3) if t0 is not None else None,
                    "fase": d.get("fase_firmware"),
                    "telemetria": d.get("telemetria"),
                    "parametros": {
                        k: d["parametros"].get(k)
                        for k in ("kp", "ki", "kd", "angulo_equilibrio", "pwm_minimo",
                                  "usar_filtro_d", "filtro_termo_d", "usar_laco_velocidade", "kv",
                                  "usar_curva", "curva_motor", "usar_rampa", "rampa_motor")
                    },
                })
            except Exception as e:
                telemetria.append({"t_abs": round(time.monotonic(), 3), "erro": str(e)})
            time.sleep(0.1)

    t_start = time.monotonic()
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    # Espera exatamente o arquivo .yuyv começar a receber quadros pós-warmup
    while proc.poll() is None:
        if os.path.exists(yuyv_tmp) and os.path.getsize(yuyv_tmp) > 0:
            t_inicio_gravacao[0] = time.monotonic()
            gravacao_iniciada.set()
            break
        if time.monotonic() - t_start > 5.0:
            t_inicio_gravacao[0] = time.monotonic()
            break
        time.sleep(0.02)

    if t_inicio_gravacao[0] is None:
        t_inicio_gravacao[0] = time.monotonic()

    thread_tel = threading.Thread(target=coletar, daemon=True)
    thread_tel.start()

    if pares:
        aplicar_parametros(pares)

    out, _ = proc.communicate()
    t_fim_gravacao = time.monotonic()
    parar.set()
    thread_tel.join(timeout=1.0)

    if args.zerar_no_fim:
        aplicar_parametros([("kp", 0.0), ("ki", 0.0), ("kd", 0.0)])

    estado_final = get_estado()
    if os.path.exists(yuyv_tmp) and os.path.getsize(yuyv_tmp) > 0:
        frames_reais = os.path.getsize(yuyv_tmp) // (640 * 480 * 2)
        dur_real = max(0.3, t_fim_gravacao - t_inicio_gravacao[0])
        fps_conv = max(15.0, min(60.0, frames_reais / dur_real))
        subprocess.run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "yuyv422", "-s", "640x480",
            "-framerate", f"{fps_conv:.2f}",
            "-i", yuyv_tmp,
            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            mp4_path,
        ], check=True)
        os.remove(yuyv_tmp)
    else:
        frames_reais = 0
        fps_conv = 0.0
        dur_real = 0.0

    registro = {
        "titulo": args.titulo,
        "inicio_wall": time.strftime("%Y-%m-%d %H:%M:%S"),
        "duracao_total_s": round(t_fim_gravacao - t_start, 3),
        "duracao_video_s": round(dur_real, 3),
        "frames_reais": frames_reais,
        "fps_conv": round(fps_conv, 2),
        "parametros_aplicados": pares,
        "parametros_finais": estado_final.get("parametros"),
        "desvio_giroscopio_dps": estado_final.get("desvio_giroscopio_dps"),
        "v4l2_exit": proc.returncode,
        "telemetria": telemetria,
    }
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(registro, f, ensure_ascii=False, indent=2)

    print(f"OK exit={proc.returncode} frames={frames_reais} dur={dur_real:.2f}s fps={fps_conv:.2f} mp4={mp4_path}")


if __name__ == "__main__":
    main()
