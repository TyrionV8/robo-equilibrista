# Contexto para agentes

Leitura técnica do repositório para agentes de programação (Claude Code, Codex, Gemini e
outros). O [`README.md`](README.md) é a versão para pessoas; este arquivo traz o que não cabe
lá e o que evita erros já cometidos.

## O projeto

Robô de duas rodas autoequilibrado (pêndulo invertido) com controlador PID
(proporcional-integral-derivativo). Versão 1 funcionando com Arduino Nano; versão 2 com STM32
planejada, sem código ainda. Nasceu como trabalho de uma disciplina de sistemas de controle,
feito em dupla por Davi Monteiro Alves (GitHub `TyrionV8`) e Letícia Lima dos Santos (GitHub
`Leticia-lIima`). O código e o circuito são de Davi, que mantém o repositório.

Convenções:

- Tudo em português do Brasil: código, comentários, nomes de variáveis, mensagens de commit e
  documentação. Não traduzir identificadores para o inglês.
- Sem emojis nos documentos. Definir cada sigla e símbolo na primeira vez que aparecer.
- Decimais com vírgula nos textos (0,51°) e ponto no código.

## Mapa

| Caminho | Conteúdo |
|---|---|
| `arduino-nano/firmware/robo_equilibrista/robo_equilibrista.ino` | Firmware inteiro em um arquivo, sem bibliotecas além de `Wire.h` |
| `arduino-nano/hardware/` | Pinagem em HTML e PNG (1 e 2 motores, claro e escuro) |
| `arduino-nano/estrutura-3d/` | STLs de terceiros (Mczapla, CC BY-SA 4.0); não alterar a licença |
| `arduino-nano/modelagem/bode_atualizado.py` | Modelo linear por Lagrange, Bode, polos e simulação discreta |
| `arduino-nano/sintonia/telemetria/*.json` | Telemetria real dos testes 1 a 11 (08/12/2026) |
| `arduino-nano/sintonia/metricas.json` | Estatísticas por trecho de cada teste |
| `arduino-nano/sintonia/registrar_teste.py` | Grava webcam e telemetria juntas, via API do monitor |
| `terminal-pid/pid-robot` | Interface de terminal, Python só com biblioteca padrão (`termios`) |
| `monitor-web/backend/` | Servidor HTTP local, ponte serial, simulador e protocolo (Python) |
| `monitor-web/web/` | Interface; `js/local_engine.js` roda o simulador e a Web Serial no navegador |
| `docs/gerar_figuras.py` | Gera as figuras do README a partir da telemetria |
| `.github/workflows/` | Pages do monitor e executáveis do monitor |

## Hardware

Arduino Nano (ATmega328P), MPU6050 (GY-521) no I²C a 400 kHz com INT em D2, ponte H MX1508,
dois motorredutores TT azuis 1:90 de engrenagens metálicas, duas células 18650 em série
(7,4 a 8,4 V) no topo, eletrônica numa única placa na bandeja de baixo. Motor A em D9/D10,
motor B em D3/D11 (Timers 1 e 2, 490 Hz). Massa total 0,398 kg; centro de massa do corpo a
9,81 cm do eixo; raio da roda 3,25 cm.

O README antigo e o projeto do Thingiverse citam motor TT 1:48 a 200 rpm. O robô atual usa o
1:90; os modelos e a sintonia usam o 1:90.

## Firmware

Ciclo disparado pela interrupção do MPU6050 a 200 Hz (`divisor_amostragem` 4). Em cada ciclo:

```text
θ      = γ·(θ + ω·Δt) + (1 − γ)·θ_acel          γ = peso_giroscopio (0,98)
alvo   = angulo_equilibrio − Kv·v̂                v̂: comando filtrado (τ = 0,3 s); Kv·v̂ limitado a ±10°
e      = θ − alvo                                 positivo = inclinado para a frente
termo_I += Ki·e·Δt                                limitado a ±120 (anti-windup)
u      = Kp·e + termo_I + Kd·ω_f                  ω_f: giroscópio com passa-baixas opcional
PWM    = map(|u|, 1..255 → pwm_minimo..255)       sinal escolhe IN1/IN2
```

- O erro é `atual − alvo`, ao contrário dos livros, para que todos os ganhos sejam positivos.
- O termo D usa a velocidade do giroscópio, não a derivada do erro.
- O filtro do termo D é Euler implícito: `alfa = Δt / (Δt + 1/(2π·fc))`, estável para qualquer `fc`.
- Telemetria a 10 Hz. Sentidos ajustáveis por `INVERTER_SENTIDO_DO_ANGULO`,
  `INVERTER_SENTIDO_DO_MOTOR` e `INVERTER_SENTIDO_DO_MOTOR_B`.

Os valores iniciais no `.ino` são os da configuração validada nos testes 9 e 11: Kp 32, Ki 70,
Kd 1,80, Kv 0,012, `pwm_minimo` 34, `filtro_termo_d` 70 Hz, `angulo_equilibrio` −0,18°, filtro D
e laço de velocidade ligados. O `terminal-pid/pid-robot` repete esses valores; os dois mudam
juntos. Nos testes, a configuração foi aplicada pela serial; o firmware com ela já gravada ainda
não foi testado no robô.

O monitor web guarda outros valores iniciais (Kp 20, Ki 0, Kd 0,8), que só servem ao simulador.
Com o robô conectado, ele lê os valores do firmware. Não copiar a configuração validada para lá:
o modelo simplificado do simulador não corresponde ao robô real e cai com ela.

## Protocolo serial (115200 baud, fim de linha `\n`)

Comandos: `<nome> <valor>` (por exemplo `kp 32`), `valores`, `marcar_equilibrio`,
`telemetria`, `ajuda`. Respostas que as ferramentas analisam:

```text
# kp=20.00  ki=0.00  kd=0.800  angulo_equilibrio=0.00  ...  telemetria=ligada
# ok kp=22.00
angulo:-1.23,angulo_equilibrio:0.00,termo_P:-24.6,termo_I:0.0,termo_D:3.1,termo_V:0.00,comando_pid:-21,comando_motor:-21
```

Três implementações leem esse formato e mudam juntas com o firmware:
`terminal-pid/pid-robot`, `monitor-web/backend/protocolo.py` (`analisar_linha_serial`) e
`monitor-web/web/js/local_engine.js` (`analisarLinhaSerial`). As listas de parâmetros (nome,
casas decimais, limites, variável no C++) também estão duplicadas nas três.

## Comandos de verificação

```bash
arduino-cli compile --fqbn arduino:avr:nano:cpu=atmega328 arduino-nano/firmware/robo_equilibrista
```

```bash
cd monitor-web && python3 -m unittest discover -s tests -v
```

```bash
python3 terminal-pid/pid-robot --help
```

```bash
python3 monitor-web/robo_visual.py --simular --sem-navegador --web-port 8799
```

```bash
python3 docs/gerar_figuras.py
```

O primeiro compila o firmware (55% da memória de programa). O segundo roda os testes do
protocolo. O quarto sobe o monitor no modo simulador, sem placa. O último regenera as figuras
SVG; com `--video <11_teste11.mp4>` refaz também `docs/teste11.gif` (o vídeo não está no
repositório). `bode_atualizado.py` precisa de NumPy, SciPy e Matplotlib; o resto usa só a
biblioteca padrão.

## Publicação

- `pages.yml` publica `monitor-web/web` em `https://tyrionv8.github.io/robo-equilibrista/` a
  cada push na `main` que mexa nessa pasta.
- `build-executables.yml` gera `monitor-robo-equilibrista.exe` e
  `monitor-robo-equilibrista-linux` com PyInstaller; uma tag `monitor-web-v*` cria a Release.
- `registrar_teste.py` espera o monitor na porta 8766 (`--web-port 8766`); o padrão do monitor
  é 8765.

## Armadilhas conhecidas

- Nos scripts de modelo, a realimentação segue o firmware: `u = +C(s)·θ` com a planta
  `P(s) = −G_V(s)`. Inverter o sinal faz a estabilidade sair errada.
- Como o termo D atua sobre o giroscópio, a perda de fase da planta não vira perda de margem
  diretamente. Não afirmar que "a montagem com o sensor em cima perde 75° de fase".
- O limite ‖S‖∞ (pico da função de sensibilidade) vale só para controle pelo ângulo estimado;
  com o D no giroscópio, é referência, não prova.
- No modelo linear, a margem de fase do teste 9 (46,1° com 10 ms de atraso) é menor que a do
  teste 8 (51,3°). A melhora prática vem da zona morta, do filtro D e da folga mecânica.
- `scipy.optimize.differential_evolution` precisa de `tol=0, atol=0` nessas buscas; com o
  padrão, para cedo. `scipy.signal.pade` não existe; o Padé foi implementado à mão.
- O laço de velocidade (Kv) é uma técnica do firmware. Nos documentos acadêmicos do autor,
  o trabalho é sobre PID e o Kv não deve aparecer nos cálculos.
- Nano com bootloader antigo grava com `cpu=atmega328old`. O perfil `arduino:avr:uno` também
  grava no Nano com bootloader novo.

## Fora do repositório

Artigo, apresentações, aulas, vídeos brutos, fotos e os registros das conversas com agentes
ficam numa pasta privada na máquina do autor, `~/Projetos/robo-equilibrista/`, com um
documento completo do histórico (`ROBO_EQUILIBRISTA_COMPLETO.md`). Nada dessa pasta entra no
repositório sem pedido explícito: ela contém dados de terceiros e material acadêmico.
